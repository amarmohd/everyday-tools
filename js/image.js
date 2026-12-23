// Decoding, encoding and shrinking pictures.
import { url, friendly } from './util.js';
import { make } from './engine.js';

export const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', ico: 'image/x-icon' };

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
function draw(src, w, h) {
  const c = canvas(w, h), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const MAX = 40e6; // Pixel cap: beyond this, browsers start to refuse canvases.
function fit(src, w, h) {
  const s = Math.min(1, Math.sqrt(MAX / (w * h)));
  return draw(src, w * s, h * s);
}
function viaImg(blob) {
  return new Promise((ok, no) => {
    const i = new Image(), u = URL.createObjectURL(blob);
    i.onload = () => {
      let w = i.naturalWidth || 1000, hh = i.naturalHeight || 1000;
      if (/svg/.test(blob.type)) { const s = Math.max(1, 1600 / Math.max(w, hh)); w *= s; hh *= s; }
      const c = fit(i, w, hh);
      URL.revokeObjectURL(u);
      ok(c);
    };
    i.onerror = () => { URL.revokeObjectURL(u); no(new Error('decode')); };
    i.src = u;
  });
}
let heic;
const loadHeic = () => (heic ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = url('vendor/heic2any.min.js');
  s.onload = () => ok(window.heic2any);
  s.onerror = no;
  document.head.append(s);
}));

/** Any picture file → canvas, upright. */
export async function decode(file, type) {
  try {
    if (type === 'svg') return await viaImg(new Blob([file], { type: 'image/svg+xml' }));
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const c = fit(b, b.width, b.height);
    b.close();
    return c;
  } catch {
    try {
      if (type === 'heic') {
        const out = await (await loadHeic())({ blob: file, toType: 'image/png' });
        return await viaImg(Array.isArray(out) ? out[0] : out);
      }
      if (type !== 'svg') {
        const png = await make({ args: ['-i', '/in/a.' + type, '-frames:v', '1', 'o.png'], inputs: [{ name: 'a.' + type, blob: file }], outputs: ['o.png'] }, 'image/png');
        return await viaImg(png);
      }
    } catch { /* fall through to the message below */ }
    throw friendly('This picture could not be opened. It may be damaged, or a kind the browser cannot read.');
  }
}

export function hasAlpha(c) {
  const s = draw(c, Math.min(c.width, 200), Math.min(c.height, 200));
  const d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
function onWhite(c) {
  const o = canvas(c.width, c.height), x = o.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, o.width, o.height);
  x.drawImage(c, 0, 0);
  return o;
}
const toBlob = (c, mime, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('memory: canvas'))), mime, q));

function bmp(c) {
  const { width: w, height: hh } = c, d = onWhite(c).getContext('2d').getImageData(0, 0, w, hh).data;
  const row = (w * 3 + 3) & ~3, buf = new Uint8Array(54 + row * hh), v = new DataView(buf.buffer);
  v.setUint16(0, 0x424d); v.setUint32(2, buf.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, w, true); v.setInt32(22, hh, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * hh, true);
  for (let y = 0; y < hh; y++) for (let x = 0, i = y * w * 4, o = 54 + (hh - 1 - y) * row; x < w; x++, i += 4, o += 3) { buf[o] = d[i + 2]; buf[o + 1] = d[i + 1]; buf[o + 2] = d[i]; }
  return new Blob([buf], { type: MIME.bmp });
}
function tiff(c) {
  const { width: w, height: hh } = c, d = onWhite(c).getContext('2d').getImageData(0, 0, w, hh).data;
  const n = w * hh * 3, tags = [[256, 4, w], [257, 4, hh], [258, 3, 0], [259, 3, 1], [262, 3, 2], [273, 4, 8], [277, 3, 3], [278, 4, hh], [279, 4, n]];
  const at = 8 + n + (n & 1), bits = at + 2 + tags.length * 12 + 4, buf = new Uint8Array(bits + 6), v = new DataView(buf.buffer);
  v.setUint32(0, 0x49492a00); v.setUint32(4, at, true);
  for (let i = 0, o = 8; i < d.length; i += 4) { buf[o++] = d[i]; buf[o++] = d[i + 1]; buf[o++] = d[i + 2]; }
  v.setUint16(at, tags.length, true);
  tags.forEach(([t, k, val], i) => {
    const o = at + 2 + i * 12, three = t === 258;
    v.setUint16(o, t, true); v.setUint16(o + 2, k, true); v.setUint32(o + 4, three ? 3 : 1, true); v.setUint32(o + 8, three ? bits : val, true);
  });
  for (let i = 0; i < 3; i++) v.setUint16(bits + i * 2, 8, true);
  return new Blob([buf], { type: MIME.tiff });
}
async function ico(c) {
  const s = Math.min(1, 256 / Math.max(c.width, c.height)), sq = canvas(256, 256), w = c.width * s, hh = c.height * s;
  sq.getContext('2d').drawImage(c, (256 - w) / 2, (256 - hh) / 2, w, hh);
  const png = await toBlob(sq, MIME.png), v = new DataView(new ArrayBuffer(22));
  v.setUint16(2, 1, true); v.setUint16(4, 1, true); v.setUint16(10, 1, true); v.setUint16(12, 32, true); v.setUint32(14, png.size, true); v.setUint32(18, 22, true);
  return new Blob([v.buffer, png], { type: MIME.ico });
}

/** Canvas → file of the given format. */
export async function encode(c, format, q = 0.9) {
  if (format === 'bmp') return bmp(c);
  if (format === 'tiff') return tiff(c);
  if (format === 'ico') return ico(c);
  if (format === 'jpg') return toBlob(onWhite(c), MIME.jpg, q);
  if (format === 'png') return toBlob(c, MIME.png);
  if (format === 'webp') {
    const b = await toBlob(c, MIME.webp, q);
    if (b.type === MIME.webp) return b; // Safari cannot write WebP and hands back a PNG.
  }
  const png = await toBlob(c, MIME.png);
  const args = format === 'gif' ? ['-filter_complex', 'split[a][b];[a]palettegen[p];[b][p]paletteuse'] : ['-quality', String(Math.round(q * 100))];
  return make({ args: ['-i', '/in/a.png', ...args, 'o.' + format], inputs: [{ name: 'a.png', blob: png }], outputs: ['o.' + format] }, MIME[format]);
}

export const resize = (c, scale) => {
  let s = c;
  while (scale < 0.5) { s = draw(s, s.width / 2, s.height / 2); scale *= 2; } // Halving steps keep fine detail clean.
  return scale === 1 ? s : draw(s, s.width * scale, s.height * scale);
};

/** Best quality that fits `target` bytes; shrinks dimensions only when quality alone is not enough. */
export async function encodeUnder(c, format, target) {
  let scale = 1, best = null;
  for (let round = 0; round < 12; round++) {
    const s = resize(c, scale);
    const floor = await encode(s, format, 0.45);
    if (floor.size <= target) {
      best = { blob: floor, w: s.width, h: s.height };
      let lo = 0.45, hi = 0.95;
      for (let i = 0; i < 6; i++) {
        const q = (lo + hi) / 2, b = await encode(s, format, q);
        if (b.size <= target) { best.blob = b; lo = q; } else hi = q;
      }
      return best;
    }
    best = { blob: floor, w: s.width, h: s.height };
    if (Math.max(s.width, s.height) < 40) break;
    scale *= Math.max(0.3, Math.min(0.88, Math.sqrt(target / floor.size) * 0.97));
  }
  return { ...best, missed: true };
}

/** A drawn sample photo, so that someone can try a tool without a file. */
export function samplePicture() {
  const c = canvas(1600, 1200), x = c.getContext('2d');
  const grad = (y0, y1, a, b) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
  x.fillStyle = grad(0, 760, '#5f9fd0', '#f6d9ae'); x.fillRect(0, 0, 1600, 1200);
  x.fillStyle = '#fff3cf'; x.beginPath(); x.arc(1130, 420, 80, 0, 7); x.fill();
  const hill = (base, amp, f, p, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(0, 1200); for (let i = 0; i <= 1600; i += 8) x.lineTo(i, base + Math.sin(i / f + p) * amp + Math.sin(i / f * 2.7 + p) * amp * 0.3); x.lineTo(1600, 1200); x.fill(); };
  hill(620, 70, 260, 1, '#8aa9bd'); hill(710, 60, 200, 3, '#5d8696');
  x.fillStyle = grad(780, 1200, '#4b8fa8', '#1f5468'); x.fillRect(0, 790, 1600, 410);
  x.fillStyle = 'rgba(255,240,205,.45)'; for (let i = 0; i < 16; i++) x.fillRect(1130 - 70 + ((i * 37) % 40) - i * 3, 805 + i * 22, 90 + i * 7, 5);
  x.fillStyle = '#d4452f'; x.beginPath(); x.moveTo(430, 930); x.lineTo(800, 930); x.quadraticCurveTo(770, 1010, 710, 1010); x.lineTo(500, 1010); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.moveTo(610, 560); x.lineTo(610, 905); x.lineTo(800, 905); x.fill();
  x.fillStyle = '#ffd34d'; x.beginPath(); x.moveTo(595, 610); x.lineTo(595, 905); x.lineTo(460, 905); x.fill();
  x.fillStyle = '#3a2a20'; x.fillRect(599, 540, 9, 390);
  return new Promise(ok => c.toBlob(b => ok(new File([b], 'sample-boat.jpg', { type: MIME.jpg })), MIME.jpg, 0.95));
}
