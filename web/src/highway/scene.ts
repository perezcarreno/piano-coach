import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { HAND_COLORS, INK, PAPER } from '../theme';
import type { Chart, Hand, Note } from '../types';
import { KEY_LENGTH, Keyboard } from './keyboard';
import { FULL, HOME, type KeyRange, LOWEST, edges, firstAtOrAfter, isBlack, keyCenter, longestNote, rangeNear } from './layout';
import { nameTexture, sparkTexture } from './textures';

const SECONDS_AHEAD = 4.5; // how far into the song the highway shows
const REACH = 2.6; // how far back the highway runs, as a share of the keyboard's width
const BAR = { white: 0.8, black: 0.5, height: 0.24, blackHeight: 0.32, shortest: 0.35, rim: 0.085 };
const BAR_GAP_SECONDS = 0.03; // trimmed off the end of a note, so a key played twice shows as two notes
const LABEL = { white: 0.62, black: 0.44 };
const KEY_RELEASE = 14; // how fast a key comes back up once its note ends
const FLASH_SECONDS = 0.32;
const MAX_BEATS = 24;
const FIT = 2.1; // distance back per white key in view, on a square screen
const STRETCH = 0.7; // how fast the view widens or narrows to the keys in use, as a share of the way each second
const HURRY = 5; // the same, after a jump in the song or a change of setting
const SETTLED = 0.002; // white-key widths. Closer than this, the view is where it should be
const SOON = 1.1; // seconds. Every key played within this time is ringed, brighter as its note nears
const SAME_MOMENT = 0.04; // notes this close together are struck together
const RING_RISE = 10; // how fast a ring lights up or goes out
const BACKGROUND = new THREE.Color(INK);

interface BarView {
  bar: THREE.Mesh;
  core: THREE.Mesh; // the dark middle of a sharp or flat
  label: THREE.Mesh;
}

interface HandLook {
  color: THREE.Color;
  bar: THREE.MeshStandardMaterial;
  lit: THREE.MeshStandardMaterial;
  core: THREE.MeshBasicMaterial;
}

interface Flash {
  sprite: THREE.Sprite;
  age: number;
}

/** The 3D view: notes travel down the floor toward the keyboard and press the keys they land on. */
export class Highway {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly sun = new THREE.DirectionalLight('#dfe4ff', 1.6);
  private readonly fog = new THREE.Fog(BACKGROUND, 1, 2);
  private readonly looks: Record<Hand, HandLook>;
  private readonly barShape = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, -0.5); // stands on the floor, front face at 0
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly beats: THREE.Mesh[] = [];
  private readonly flashes: Flash[] = [];
  private readonly names = new Map<string, THREE.MeshBasicMaterial>();
  private readonly pool: BarView[] = [];
  private readonly observer: ResizeObserver;
  private readonly keyboard: Keyboard;
  private readonly span = edges(FULL); // the whole keyboard
  private view = edges(HOME); // the stretch of it on screen
  private goal = this.view; // where the view is heading
  private fixed: KeyRange | null = null;
  private hurry = true;
  private width = 1; // of the view, in white-key widths
  private center = 0;
  private speed = 1; // white-key widths a note travels each second
  private readonly levels: number[]; // how far down each key is
  private readonly hands: Hand[];
  private readonly coming: number[]; // how soon each key will be played
  private readonly comingHands: Hand[];
  private readonly rings: number[]; // how bright each key's ring is drawn
  private notes: Note[] = [];
  private longest = 0;
  private last = -1; // so the first frame counts as a jump and nothing flashes

  constructor(private readonly host: HTMLElement, private readonly chart: Chart) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);

    this.scene.background = BACKGROUND;
    this.scene.fog = this.fog;
    this.light();
    this.keyboard = new Keyboard(FULL, (this.span.right - this.span.left) * REACH * 1.2);
    this.scene.add(this.keyboard.group);
    const keys = FULL.hi - FULL.lo + 1;
    this.levels = new Array<number>(keys).fill(0);
    this.coming = new Array<number>(keys).fill(0);
    this.rings = new Array<number>(keys).fill(0);
    this.hands = new Array<Hand>(keys).fill('right');
    this.comingHands = new Array<Hand>(keys).fill('right');
    this.looks = { left: this.lookFor('left'), right: this.lookFor('right') };
    for (let i = 0; i < MAX_BEATS; i++) this.beats.push(this.buildBeat());
    for (let i = 0; i < 16; i++) this.flashes.push(this.buildFlash());

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.5, 0.85);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.setNotes(chart.notes);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  setNotes(notes: Note[]): void {
    this.notes = notes;
    this.longest = longestNote(notes);
  }

  /** Which keys to show: one stretch of keyboard that stays put, or none to follow the keys in use. */
  setKeys(range: KeyRange | null): void {
    this.fixed = range;
    this.hurry = true;
  }

  /** Draws the highway at a moment of the song. `seconds` is the real time since the last frame. */
  frame(time: number, seconds: number): void {
    const jumped = time < this.last || time - this.last > 0.25;
    this.follow(time, seconds, jumped);
    this.placeBeats(time);
    this.placeNotes(time, jumped);
    const rise = 1 - Math.exp(-seconds * RING_RISE);
    for (let key = 0; key < this.rings.length; key++) this.rings[key] += (this.coming[key] - this.rings[key]) * rise;
    this.keyboard.show(this.levels, this.hands, this.rings, this.comingHands);
    const fade = Math.exp(-seconds * KEY_RELEASE);
    for (let key = 0; key < this.levels.length; key++) this.levels[key] *= fade;
    this.ageFlashes(seconds);
    this.last = time;
    this.composer.render();
  }

  resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width, height);
    this.camera.aspect = width / height;
    this.placeCamera();
  }

  dispose(): void {
    this.observer.disconnect();
    for (const name of this.names.values()) name.map?.dispose();
    this.keyboard.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /**
   * Moves the view toward the keys to show. The elastic keyboard widens slowly, well before wider music
   * arrives, and narrows again once that music is behind.
   */
  private follow(time: number, seconds: number, jumped: boolean): void {
    const range = this.fixed ?? rangeNear(this.notes, time, this.longest);
    if (range) this.goal = edges(range);
    if (jumped) this.hurry = true;
    const first = this.last < 0;
    const gap = Math.max(Math.abs(this.goal.left - this.view.left), Math.abs(this.goal.right - this.view.right));
    if (gap === 0 && !first) return;
    const pull = first || gap < SETTLED ? 1 : 1 - Math.exp(-seconds * (this.hurry ? HURRY : STRETCH));
    this.view = {
      left: this.view.left + (this.goal.left - this.view.left) * pull,
      right: this.view.right + (this.goal.right - this.view.right) * pull,
    };
    if (pull === 1) this.hurry = false;
    this.placeCamera();
  }

  /** Soft room light from all sides plus one warm lamp from the upper left, so shapes show their sides. */
  private light(): void {
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    room.dispose();
    this.scene.add(new THREE.HemisphereLight('#c9d0ff', '#0b0820', 0.55), this.sun, this.sun.target);
  }

  private lookFor(hand: Hand): HandLook {
    const color = new THREE.Color(HAND_COLORS[hand]);
    const solid = (tint: THREE.Color, shine: number) =>
      new THREE.MeshStandardMaterial({ color: tint, emissive: color, emissiveIntensity: shine, roughness: 0.3, metalness: 0.05 });
    return {
      color,
      bar: solid(color.clone().multiplyScalar(0.85), 0.3),
      lit: solid(color, 0.6),
      core: new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.1) }),
    };
  }

  private buildBeat(): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({ color: '#6f66d8', transparent: true, opacity: 0.5, depthWrite: false });
    const beat = new THREE.Mesh(this.flat, material);
    this.scene.add(beat);
    return beat;
  }

  private buildFlash(): Flash {
    const material = new THREE.SpriteMaterial({
      map: sparkTexture(),
      transparent: true,
      opacity: 0,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 6;
    this.scene.add(sprite);
    return { sprite, age: FLASH_SECONDS };
  }

  /** One more bar to draw a note with. Bars are reused, so a long song needs no more of them than a short one. */
  private grow(): BarView {
    const bar = new THREE.Mesh(this.barShape, this.looks.right.bar);
    const core = new THREE.Mesh(this.flat, this.looks.right.core);
    const label = new THREE.Mesh(this.flat, this.nameFor('C'));
    this.scene.add(bar, core, label);
    const view = { bar, core, label };
    this.pool.push(view);
    return view;
  }

  /** The print on top of a note: dark on a natural, light on the dark middle of a sharp. Notes with the same name share one. */
  private nameFor(name: string): THREE.MeshBasicMaterial {
    let material = this.names.get(name);
    if (!material) {
      const color = name.length > 1 ? PAPER : INK;
      material = new THREE.MeshBasicMaterial({ map: nameTexture(name), color, transparent: true, depthWrite: false, toneMapped: false });
      this.names.set(name, material);
    }
    return material;
  }

  /** Looks down the floor from above the player's side of the keyboard, far enough back to see every key. */
  private placeCamera(): void {
    this.width = this.view.right - this.view.left;
    this.center = (this.view.left + this.view.right) / 2;
    // The highway is as long on screen whatever the width, so a note takes the same time to arrive.
    const reach = this.width * REACH;
    this.speed = reach / SECONDS_AHEAD;
    this.fog.near = reach * 0.5;
    this.fog.far = reach * 1.13;
    // The front of the keys is the widest thing on screen, so it decides how far back to stand.
    const back = Math.max(this.width * 0.9, (FIT * (this.width + 2)) / this.camera.aspect);
    const near = KEY_LENGTH + 1.4; // where the view should begin, just past the front of the keys
    this.camera.position.set(this.center, back * 0.42, near + back * 0.38);
    this.camera.lookAt(this.center, -back * 0.03, near - back * 0.69);
    this.camera.far = back * 6;
    this.camera.updateProjectionMatrix();
    this.sun.position.set(this.center - this.width * 0.55, this.width * 0.9, this.width * 0.66);
    this.sun.target.position.set(this.center, 0, -this.width / 3);
  }

  private placeBeats(time: number): void {
    let used = 0;
    for (const beat of this.chart.beats) {
      if (beat < time) continue;
      if (beat > time + SECONDS_AHEAD || used === MAX_BEATS) break;
      const line = this.beats[used++];
      line.visible = true;
      line.scale.set(this.span.right - this.span.left + 1, 1, 0.06);
      line.position.set((this.span.left + this.span.right) / 2, -0.004, -(beat - time) * this.speed);
    }
    for (let spare = used; spare < MAX_BEATS; spare++) this.beats[spare].visible = false;
  }

  private placeNotes(time: number, jumped: boolean): void {
    let used = 0;
    const next: Record<Hand, number> = { left: Infinity, right: Infinity }; // when each hand plays next
    this.coming.fill(0);
    for (let index = firstAtOrAfter(this.notes, time - this.longest - 0.001); index < this.notes.length; index++) {
      const note = this.notes[index];
      const until = note.t - time;
      if (until >= SECONDS_AHEAD) break;
      const left = note.t + note.d - time;
      if (left <= 0) continue;
      this.placeBar(this.pool[used] ?? this.grow(), note, until, left);
      used++;
      if (until <= 0) this.press(note);
      else this.expect(note, until, next);
      if (!jumped && note.t > this.last && until <= 0) this.flash(note);
    }
    for (let spare = used; spare < this.pool.length; spare++) this.pool[spare].bar.visible = this.pool[spare].core.visible = this.pool[spare].label.visible = false;
  }

  /**
   * A note is a bar as long as it is held. Once it lands, its front stays at the keys while the rest runs out.
   * A natural is a solid bar. A sharp or flat is narrower and hollow: a bright rim around a dark middle.
   */
  private placeBar(view: BarView, note: Note, until: number, left: number): void {
    const black = isBlack(note.pitch);
    const look = this.looks[note.hand];
    const sounding = until <= 0;
    const x = keyCenter(note.pitch);
    const z = sounding ? 0 : -until * this.speed;
    const width = black ? BAR.black : BAR.white;
    const height = black ? BAR.blackHeight : BAR.height;
    const ends = Math.min(left - BAR_GAP_SECONDS, SECONDS_AHEAD);
    const length = Math.max(BAR.shortest, (ends - Math.max(until, 0)) * this.speed);
    view.bar.visible = true;
    view.bar.material = sounding ? look.lit : look.bar;
    view.bar.position.set(x, 0, z);
    view.bar.scale.set(width, height, length);
    view.core.visible = black;
    view.core.material = look.core;
    view.core.position.set(x, height + 0.003, z - length / 2);
    view.core.scale.set(width - BAR.rim * 2, 1, Math.max(0.02, length - BAR.rim * 2));
    const size = black ? LABEL.black : LABEL.white;
    view.label.visible = length > size + 0.2;
    view.label.material = this.nameFor(note.name);
    view.label.position.set(x, height + 0.006, z - size / 2 - 0.1);
    view.label.scale.set(size, 1, size);
  }

  /**
   * Rings the key of a note on its way, so the hand can get there first. The next notes of each hand are
   * ringed as soon as they are on the highway, and every note is ringed shortly before it lands.
   */
  private expect(note: Note, until: number, next: Record<Hand, number>): void {
    next[note.hand] = Math.min(next[note.hand], note.t);
    const isNext = note.t - next[note.hand] <= SAME_MOMENT;
    const nearing = until < SOON ? 0.3 + 0.7 * (1 - until / SOON) ** 2 : 0;
    const glow = Math.max(nearing, isNext ? 0.55 + 0.45 * (1 - until / SECONDS_AHEAD) : 0);
    const key = note.pitch - LOWEST;
    if (glow <= this.coming[key]) return;
    this.coming[key] = glow;
    this.comingHands[key] = note.hand;
  }

  /** A sounding note holds its key down, in the color of its hand. */
  private press(note: Note): void {
    const key = note.pitch - LOWEST;
    this.levels[key] = 1;
    this.hands[key] = note.hand;
  }

  private flash(note: Note): void {
    const flash = this.flashes.reduce((oldest, each) => (each.age > oldest.age ? each : oldest));
    flash.age = 0;
    flash.sprite.position.set(keyCenter(note.pitch), 0.3, 0.1);
    flash.sprite.material.color.copy(this.looks[note.hand].color);
  }

  private ageFlashes(seconds: number): void {
    for (const flash of this.flashes) {
      flash.age = Math.min(FLASH_SECONDS, flash.age + seconds);
      const life = flash.age / FLASH_SECONDS;
      const size = 2.2 * (0.7 + 1.1 * life);
      flash.sprite.scale.set(size, size, 1);
      flash.sprite.material.opacity = 0.55 * (1 - life) ** 2;
    }
  }
}
