import { CanvasTexture, Color, SRGBColorSpace } from 'three';

// Artwork in the two physical displays. Both are drawn in their own texture coordinates.
function display(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return { ctx, texture };
}

const ink = new Color(0x15191c).getStyle();
const white = new Color(0xfffcf3).getStyle();
const red = new Color(0xe84926).getStyle();
const muted = new Color(0x91958e).getStyle();

function dot(c: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, Math.PI * 2);
  c.fill();
}

export function codeDisplay() {
  const { ctx: c, texture } = display(800, 568);
  const orange = new Color(0xff845e).getStyle();
  const green = new Color(0xbfd69d).getStyle();
  const blue = new Color(0x98d2da).getStyle();
  const lines = [
    [[orange, 'function '], [white, 'Run() {']],
    [[orange, '  return '], [white, '(']],
    [[blue, '    <Route']],
    [[white, '      km='], [green, '"3.2"']],
    [[white, '      time='], [green, '"24:18"']],
    [[blue, '    />']],
    [[white, '  )']],
    [[white, '}']],
  ] as const;
  let last = -1;
  function draw(progress: number) {
    const n = Math.round(progress * lines.length);
    if (last === n) return;
    last = n;
    c.fillStyle = ink;
    c.fillRect(0, 0, 800, 568);
    [orange, white, green].forEach((color, i) => dot(c, 56 + 34 * i, 48, 10, color));
    c.fillStyle = muted;
    c.font = '500 32px "IBM Plex Mono", monospace';
    c.fillText('App.tsx', 324, 60);
    c.fillStyle = new Color(0x363b3c).getStyle();
    c.fillRect(28, 88, 744, 2);
    c.font = '500 41px "IBM Plex Mono", monospace';
    let x = 102;
    for (let i = 0; i < n; i++) {
      const y = 152 + i * 53;
      c.fillStyle = muted;
      c.fillText(String(i + 1), 40, y);
      x = 102;
      for (const [color, text] of lines[i]!) {
        c.fillStyle = color;
        c.fillText(text, x, y);
        x += c.measureText(text).width;
      }
    }
    c.fillStyle = orange;
    c.fillRect(x + 6, 118 + Math.max(0, n - 1) * 53, 19, 40);
    texture.needsUpdate = true;
  }
  return { texture, draw };
}

export function runDisplay() {
  const { ctx: c, texture } = display(480, 960);
  const map = new Path2D('M84 529 L74 407 Q72 395 85 390 L203 353 L230 277 L309 261 L329 351 L410 388 L364 491 L258 457 L207 542 L140 507 L127 546');
  const parks = new Color(0xbdceaf).getStyle();
  let last = -1;
  function draw(progress: number) {
    const n = Math.round(progress * 48);
    if (last === n) return;
    last = n;
    c.fillStyle = white;
    c.fillRect(0, 0, 480, 960);
    c.fillStyle = ink;
    c.font = '600 22px "IBM Plex Sans", sans-serif';
    c.fillText('9:41', 44, 47);
    c.fillRect(388, 31, 36, 15);
    c.fillRect(426, 35, 4, 7);
    c.font = '60px "Instrument Serif", serif';
    c.fillText('Morning run', 29, 148);
    c.save();
    c.beginPath();
    c.roundRect(24, 190, 432, 426, 28);
    c.clip();
    c.fillStyle = new Color(0xe1dfd4).getStyle();
    c.fillRect(0, 190, 480, 426);
    c.fillStyle = parks;
    c.fill(new Path2D('M0 190 H194 L158 290 L0 377 Z M160 414 L232 382 L268 447 L211 506 L173 485 Z M333 235 L480 200 V387 L382 348 Z'));
    c.strokeStyle = white;
    c.lineWidth = 9;
    c.stroke(new Path2D('M0 407 L480 268 M194 185 L40 615 M271 150 L224 358 L480 501 M0 511 L480 366 M320 128 L408 615 M91 298 L448 571 M30 223 L480 590 M285 329 L80 650 M422 228 L256 650'));
    c.strokeStyle = new Color(0x9fc6d2).getStyle();
    c.lineWidth = 42;
    c.stroke(new Path2D('M-30 550 C106 466 232 692 340 549 S450 562 530 462'));
    if (n > 0) {
      c.lineJoin = c.lineCap = 'round';
      c.strokeStyle = red;
      c.lineWidth = 15;
      c.setLineDash([n / 48 * 1220, 1500]);
      c.stroke(map);
      dot(c, 84, 529, 19, ink);
      dot(c, 84, 529, 9, white);
      if (n === 48) dot(c, 127, 546, 16, red);
    }
    c.restore();
    c.fillStyle = ink;
    c.font = '600 88px "IBM Plex Sans", sans-serif';
    c.fillText('3.2', 28, 727);
    c.font = '500 38px "IBM Plex Sans", sans-serif';
    c.fillText('km', 166, 724);
    c.fillText('24:18', 31, 859);
    c.fillText('7:36 /km', 238, 859);
    c.font = '500 24px "IBM Plex Mono", monospace';
    c.fillText('TIME', 32, 806);
    c.fillText('PACE', 238, 806);
    dot(c, 397, 693, 48, red);
    c.lineWidth = 9;
    c.strokeStyle = white;
    c.stroke(new Path2D('M374 693 L391 709 L421 678'));
    c.fillRect(168, 928, 144, 9);
    texture.needsUpdate = true;
  }
  return { texture, draw };
}
