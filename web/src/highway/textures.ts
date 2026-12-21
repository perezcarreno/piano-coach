import * as THREE from 'three';

const NUMBER_FONT = '"DM Mono", ui-monospace, monospace';
const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

function textured(element: HTMLCanvasElement): THREE.Texture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A note name for the top of a falling note. Drawn white so its material can tint it. */
export function nameTexture(name: string): THREE.Texture {
  const [element, pen] = canvas(128, 128);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = `600 ${name.length > 1 ? 68 : 88}px ${NAME_FONT}`;
  pen.fillText(name, 64, 70);
  return textured(element);
}

/** The name of a key, such as C4, for the front of the keyboard. Drawn white so its material can tint it. */
export function keyLabelTexture(name: string): THREE.Texture {
  const [element, pen] = canvas(128, 80);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = `500 60px ${NUMBER_FONT}`;
  pen.fillText(name, 64, 44);
  return textured(element);
}

let spark: THREE.Texture | null = null;

/** A soft round glow for the moment a note lands. */
export function sparkTexture(): THREE.Texture {
  if (spark) return spark;
  const [element, pen] = canvas(128, 128);
  const glow = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, 128, 128);
  return (spark = textured(element));
}

/** A small repeatable pseudo-random number, so the wood looks the same on every visit. */
function scatter(seed: number): number {
  const wave = Math.sin(seed * 127.1) * 43758.5453;
  return wave - Math.floor(wave);
}

/** Dark wood with grain running down the highway. */
export function woodTexture(): THREE.Texture {
  const [element, pen] = canvas(256, 1024);
  pen.fillStyle = '#2b1e15';
  pen.fillRect(0, 0, 256, 1024);
  for (let streak = 0; streak < 420; streak++) {
    const x = scatter(streak) * 256;
    const light = scatter(streak + 0.5) > 0.6;
    pen.strokeStyle = light ? `rgba(120,84,54,${0.03 + scatter(streak + 0.2) * 0.06})` : `rgba(14,8,5,${0.08 + scatter(streak + 0.3) * 0.2})`;
    pen.lineWidth = 0.6 + scatter(streak + 0.7) * 2.4;
    pen.beginPath();
    pen.moveTo(x, 0);
    pen.bezierCurveTo(x + scatter(streak + 0.1) * 10 - 5, 340, x + scatter(streak + 0.9) * 10 - 5, 680, x, 1024);
    pen.stroke();
  }
  const texture = textured(element);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
