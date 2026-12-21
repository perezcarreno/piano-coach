import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { HAND_COLORS, INK } from '../theme';
import type { Chart, Hand, Note } from '../types';
import { KEY_LENGTH, Keyboard } from './keyboard';
import { type KeyRange, edges, firstAtOrAfter, isBlack, keyCenter, longestNote, rangeFor } from './layout';
import { nameTexture, sparkTexture } from './textures';

const SECONDS_AHEAD = 4.5; // how far into the song the highway shows
const REACH = 2.6; // how far back the highway runs, as a share of the keyboard's width
const BAR = { white: 0.8, black: 0.5, height: 0.24, blackHeight: 0.32, shortest: 0.35 };
const BAR_GAP_SECONDS = 0.03; // trimmed off the end of a note, so a key played twice shows as two notes
const LABEL = { white: 0.62, black: 0.44 };
const KEY_RELEASE = 14; // how fast a key comes back up once its note ends
const FLASH_SECONDS = 0.32;
const MAX_BEATS = 24;
const FIT = 2.1; // distance back per white key in view, on a square screen
const BACKGROUND = new THREE.Color(INK);

interface BarView {
  bar: THREE.Mesh;
  label: THREE.Mesh;
}

interface HandLook {
  color: THREE.Color;
  white: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  lit: THREE.MeshStandardMaterial;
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
  private readonly sun = new THREE.DirectionalLight('#fff0dc', 1.7);
  private readonly looks: Record<Hand, HandLook>;
  private readonly barShape = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, -0.5); // stands on the floor, front face at 0
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly beats: THREE.Mesh[] = [];
  private readonly flashes: Flash[] = [];
  private readonly names = new Map<string, THREE.MeshBasicMaterial>();
  private readonly pool: BarView[] = [];
  private readonly observer: ResizeObserver;
  private keyboard: Keyboard | null = null;
  private range: KeyRange = { lo: 0, hi: 0 };
  private width = 1; // of the keyboard, in white-key widths
  private center = 0;
  private speed = 1; // white-key widths a note travels each second
  private levels: number[] = [];
  private hands: Hand[] = [];
  private notes: Note[] = [];
  private longest = 0;
  private last = -1; // so the first frame counts as a jump and nothing flashes

  constructor(private readonly host: HTMLElement, private readonly chart: Chart) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);

    this.scene.background = BACKGROUND;
    this.light();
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
    const range = rangeFor(notes);
    if (range.lo !== this.range.lo || range.hi !== this.range.hi) this.setRange(range);
  }

  /** Draws the highway at a moment of the song. `seconds` is the real time since the last frame. */
  frame(time: number, seconds: number): void {
    const jumped = time < this.last || time - this.last > 0.25;
    this.placeBeats(time);
    this.placeNotes(time, jumped);
    this.keyboard?.show(this.levels, this.hands);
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
    this.keyboard?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Builds the keyboard for a stretch of keys and sizes everything else to it. */
  private setRange(range: KeyRange): void {
    if (this.keyboard) {
      this.scene.remove(this.keyboard.group);
      this.keyboard.dispose();
    }
    const { left, right } = edges(range);
    this.range = range;
    this.width = right - left;
    this.center = (left + right) / 2;
    const reach = this.width * REACH;
    this.speed = reach / SECONDS_AHEAD;
    this.keyboard = new Keyboard(range, reach * 1.2);
    this.scene.add(this.keyboard.group);
    this.scene.fog = new THREE.Fog(BACKGROUND, reach * 0.5, reach * 1.13);
    this.levels = new Array(range.hi - range.lo + 1).fill(0);
    this.hands = this.levels.map(() => 'right');
    this.placeCamera();
  }

  /** Soft room light from all sides plus one warm lamp from the upper left, so shapes show their sides. */
  private light(): void {
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    room.dispose();
    this.scene.add(new THREE.HemisphereLight('#ffe6c8', '#17100b', 0.55), this.sun, this.sun.target);
  }

  private lookFor(hand: Hand): HandLook {
    const color = new THREE.Color(HAND_COLORS[hand]);
    const solid = (tint: THREE.Color, shine: number) =>
      new THREE.MeshStandardMaterial({ color: tint, emissive: color, emissiveIntensity: shine, roughness: 0.3, metalness: 0.05 });
    return {
      color,
      white: solid(color.clone().multiplyScalar(0.85), 0.3),
      black: solid(color.clone().multiplyScalar(0.45), 0.16), // a note for a black key is darker, like its key
      lit: solid(color, 0.6),
    };
  }

  private buildBeat(): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({ color: '#8a7460', transparent: true, opacity: 0.5, depthWrite: false });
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
    const bar = new THREE.Mesh(this.barShape, this.looks.right.white);
    const label = new THREE.Mesh(this.flat, this.nameFor('C'));
    this.scene.add(bar, label);
    const view = { bar, label };
    this.pool.push(view);
    return view;
  }

  /** The print on top of a note. Notes with the same name share one. */
  private nameFor(name: string): THREE.MeshBasicMaterial {
    let material = this.names.get(name);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ map: nameTexture(name), color: INK, transparent: true, depthWrite: false, toneMapped: false });
      this.names.set(name, material);
    }
    return material;
  }

  /** Looks down the floor from above the player's side of the keyboard, far enough back to see every key. */
  private placeCamera(): void {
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
      line.scale.set(this.width + 1, 1, 0.06);
      line.position.set(this.center, -0.004, -(beat - time) * this.speed);
    }
    for (let spare = used; spare < MAX_BEATS; spare++) this.beats[spare].visible = false;
  }

  private placeNotes(time: number, jumped: boolean): void {
    let used = 0;
    for (let index = firstAtOrAfter(this.notes, time - this.longest - 0.001); index < this.notes.length; index++) {
      const note = this.notes[index];
      const until = note.t - time;
      if (until >= SECONDS_AHEAD) break;
      const left = note.t + note.d - time;
      if (left <= 0) continue;
      this.placeBar(this.pool[used] ?? this.grow(), note, until, left);
      used++;
      if (until <= 0) this.press(note);
      if (!jumped && note.t > this.last && until <= 0) this.flash(note);
    }
    for (let spare = used; spare < this.pool.length; spare++) this.pool[spare].bar.visible = this.pool[spare].label.visible = false;
  }

  /** A note is a bar as long as it is held. Once it lands, its front stays at the keys while the rest runs out. */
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
    view.bar.material = sounding ? look.lit : black ? look.black : look.white;
    view.bar.position.set(x, 0, z);
    view.bar.scale.set(width, height, length);
    const size = black ? LABEL.black : LABEL.white;
    view.label.visible = length > size + 0.2;
    view.label.material = this.nameFor(note.name);
    view.label.position.set(x, height + 0.006, z - size / 2 - 0.1);
    view.label.scale.set(size, 1, size);
  }

  /** A sounding note holds its key down, in the color of its hand. */
  private press(note: Note): void {
    const key = note.pitch - this.range.lo;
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
