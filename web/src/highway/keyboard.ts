import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HAND_COLORS, INK, VOLT, keyName } from '../theme';
import type { Hand } from '../types';
import { type KeyRange, edges, isBlack, keyCenter } from './layout';
import { floorTexture, keyLabelTexture } from './textures';

/** Sizes in white-key widths. The tops of the white keys and the floor the notes travel on are at height 0. */
const WHITE = { width: 0.94, height: 0.7, length: 5.2 };
const BLACK = { width: 0.56, height: 0.5, rise: 0.4, length: 3.3 };
const MARGIN = 0.5; // floor beyond the first and last key
const PRESS = 0.035; // how far a key tips when it is down, in radians
const OUTLINE = { white: 0.14, black: 0.1, inset: 0.01, lift: 0.008 }; // the ring of light around a key that is coming up
const OUTLINE_SHINE = 2.2; // how far past full brightness the ring goes, so it glows
const HINT = 0.42; // how much of the hand's color a key takes while its note is on the way
const PALE = new THREE.Color('#8e94bd');
const DARK = new THREE.Color('#0b0a16');

export const KEY_LENGTH = WHITE.length;

interface Key {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  idle: THREE.Color;
  outline: THREE.Mesh;
  light: THREE.MeshBasicMaterial;
}

/** The part of the scene that stays in place: the floor with a lane for every key, and the keyboard the notes land on. */
export class Keyboard {
  readonly group = new THREE.Group();

  private readonly keys: Key[] = [];
  private readonly colors: Record<Hand, THREE.Color> = { left: new THREE.Color(HAND_COLORS.left), right: new THREE.Color(HAND_COLORS.right) };
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly labels: THREE.Texture[] = [];

  constructor(private readonly range: KeyRange, private readonly length: number) {
    const whiteShape = new RoundedBoxGeometry(WHITE.width, WHITE.height, WHITE.length, 3, 0.05).translate(0, -WHITE.height / 2, WHITE.length / 2);
    const blackShape = new RoundedBoxGeometry(BLACK.width, BLACK.height, BLACK.length, 3, 0.06).translate(0, BLACK.rise - BLACK.height / 2, BLACK.length / 2);
    const whiteRing = ringShape(WHITE.width, WHITE.length, OUTLINE.white).translate(0, OUTLINE.lift, 0);
    const blackRing = ringShape(BLACK.width, BLACK.length, OUTLINE.black).translate(0, BLACK.rise + OUTLINE.lift, 0);
    for (let pitch = range.lo; pitch <= range.hi; pitch++) {
      const black = isBlack(pitch);
      const idle = black ? DARK : PALE;
      const material = new THREE.MeshStandardMaterial({ color: idle, roughness: black ? 0.22 : 0.34, metalness: 0, emissive: '#000000' });
      const mesh = new THREE.Mesh(black ? blackShape : whiteShape, material);
      mesh.position.x = keyCenter(pitch);
      if (pitch % 12 === 0) mesh.add(this.buildLabel(pitch));
      const light = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const outline = new THREE.Mesh(black ? blackRing : whiteRing, light);
      outline.visible = false;
      outline.renderOrder = 4;
      mesh.add(outline); // so the ring tips with its key
      this.keys.push({ mesh, material, idle, outline, light });
    }
    this.group.add(this.buildFloor(), this.buildLanes(), this.buildOctaveLines(), this.buildStrikeLine(), ...this.buildCheeks(), ...this.keys.map((key) => key.mesh));
  }

  /**
   * Shows what each key is doing. `levels` is how far down a key is, from 0 to 1, in the color of the hand
   * playing it. `glows` is how soon a key will be played, from 0 to 1, which rings it in the color of the hand to use.
   */
  show(levels: number[], hands: Hand[], glows: number[], glowHands: Hand[]): void {
    this.keys.forEach((key, index) => {
      const level = levels[index];
      const glow = glows[index];
      const color = this.colors[hands[index]];
      const coming = this.colors[glowHands[index]];
      key.mesh.rotation.x = PRESS * level;
      key.material.color.lerpColors(key.idle, coming, HINT * glow).lerp(color, 0.9 * level);
      key.material.emissive.copy(level > 0.01 ? color : coming);
      key.material.emissiveIntensity = Math.max(0.45 * level, 0.1 * glow);
      key.outline.visible = glow > 0.01;
      key.light.color.copy(coming).multiplyScalar(1 + OUTLINE_SHINE * glow);
      key.light.opacity = Math.min(1, glow * 1.4);
    });
  }

  dispose(): void {
    for (const label of this.labels) label.dispose();
  }

  private buildFloor(): THREE.Mesh {
    const { left, right } = edges(this.range);
    const width = right - left + MARGIN * 2;
    const panel = floorTexture();
    panel.repeat.set(width / 3.2, this.length / 9);
    const floor = new THREE.Mesh(this.flat, new THREE.MeshStandardMaterial({ map: panel, roughness: 0.42, metalness: 0.25 }));
    floor.scale.set(width, 1, this.length);
    floor.position.set((left + right) / 2, -0.02, -this.length / 2);
    return floor;
  }

  /** A dark lane behind every black key, so the floor shows the same pattern as the keyboard. */
  private buildLanes(): THREE.InstancedMesh {
    const pitches = this.pitches().filter(isBlack);
    const material = new THREE.MeshBasicMaterial({ color: '#020108', transparent: true, opacity: 0.55, depthWrite: false });
    const lanes = new THREE.InstancedMesh(this.flat, material, pitches.length);
    const spot = new THREE.Matrix4();
    pitches.forEach((pitch, index) => {
      spot.makeScale(BLACK.width, 1, this.length).setPosition(keyCenter(pitch), -0.012, -this.length / 2);
      lanes.setMatrixAt(index, spot);
    });
    return lanes;
  }

  /** A line down the floor at the left edge of every C. */
  private buildOctaveLines(): THREE.InstancedMesh {
    const pitches = this.pitches().filter((pitch) => pitch % 12 === 0 && pitch > this.range.lo);
    const material = new THREE.MeshBasicMaterial({ color: '#7a6cff', transparent: true, opacity: 0.5, depthWrite: false });
    const lines = new THREE.InstancedMesh(this.flat, material, pitches.length);
    const spot = new THREE.Matrix4();
    pitches.forEach((pitch, index) => {
      spot.makeScale(0.05, 1, this.length).setPosition(keyCenter(pitch) - 0.5, -0.008, -this.length / 2);
      lines.setMatrixAt(index, spot);
    });
    return lines;
  }

  /** The bright line where a note meets its key. */
  private buildStrikeLine(): THREE.Mesh {
    const { left, right } = edges(this.range);
    const material = new THREE.MeshStandardMaterial({ color: VOLT, emissive: VOLT, emissiveIntensity: 0.8, roughness: 0.4 });
    const line = new THREE.Mesh(new THREE.BoxGeometry(right - left + MARGIN * 2, 0.05, 0.1), material);
    line.position.set((left + right) / 2, 0.01, -0.05);
    return line;
  }

  /** The dark blocks at both ends of the keyboard. */
  private buildCheeks(): THREE.Mesh[] {
    const { left, right } = edges(this.range);
    const height = WHITE.height + BLACK.rise;
    const material = new THREE.MeshStandardMaterial({ color: '#14112a', roughness: 0.35, metalness: 0.2 });
    return [left - MARGIN / 2, right + MARGIN / 2].map((x) => {
      const cheek = new THREE.Mesh(new RoundedBoxGeometry(MARGIN, height, WHITE.length, 2, 0.05), material);
      cheek.position.set(x, BLACK.rise - height / 2, WHITE.length / 2);
      return cheek;
    });
  }

  private buildLabel(pitch: number): THREE.Mesh {
    const map = keyLabelTexture(keyName(pitch));
    this.labels.push(map);
    const material = new THREE.MeshBasicMaterial({ map, color: INK, transparent: true, opacity: 0.7, depthWrite: false });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.54).rotateX(-Math.PI / 2), material);
    label.position.set(0, 0.006, WHITE.length - 0.5);
    return label;
  }

  private pitches(): number[] {
    return Array.from({ length: this.range.hi - this.range.lo + 1 }, (_, index) => this.range.lo + index);
  }
}

/** A flat ring that runs around the top of a key, just inside its edge. It lies from the strike line toward the player. */
function ringShape(width: number, length: number, line: number): THREE.BufferGeometry {
  const box = (half: number, near: number, far: number) => [new THREE.Vector2(-half, -far), new THREE.Vector2(half, -far), new THREE.Vector2(half, -near), new THREE.Vector2(-half, -near)];
  const half = width / 2 - OUTLINE.inset;
  const ring = new THREE.Shape(box(half, OUTLINE.inset, length - OUTLINE.inset));
  ring.holes.push(new THREE.Path(box(half - line, OUTLINE.inset + line, length - OUTLINE.inset - line)));
  return new THREE.ShapeGeometry(ring).rotateX(-Math.PI / 2);
}
