// Picture editor: crop to real sizes, retouch, add text. Edits are kept as a
// recipe and applied to the untouched original each time, so undo loses nothing.
import { h, base, size, toast, explain } from '../util.js';
import { dropper, choices, select, slider, results, iconBtn, head, problem, working } from '../ui.js';
import { decode, encode, canvas, samplePicture } from '../image.js';

// Sizes in millimetres where they are printed; plain ratios for screens.
const SIZES = [
  ['Any shape', [{ id: 'original', name: 'Whole picture' }, { id: 'free', name: 'Free crop' }]],
  ['ID photos', [{ id: 'passport', name: 'Passport', note: '35 × 45 mm. UK, EU, India, Australia', w: 35, h: 45, mm: 1, face: 0.71 }, { id: 'us', name: 'US passport or visa', note: '2 × 2 in', w: 50.8, h: 50.8, mm: 1, face: 0.6 }]],
  ['Prints', [{ id: 'postcard', name: 'Postcard', note: '6 × 4 in', w: 152.4, h: 101.6, mm: 1 }, { id: 'a6', name: 'A6 postcard', note: '148 × 105 mm', w: 148, h: 105, mm: 1 }, { id: '7x5', name: '7 × 5 in', w: 177.8, h: 127, mm: 1 }, { id: '10x8', name: '10 × 8 in', w: 254, h: 203.2, mm: 1 }, { id: 'a4', name: 'A4', note: '297 × 210 mm', w: 297, h: 210, mm: 1 }]],
  ['Instant photos', [{ id: 'polaroid', name: 'Polaroid', note: 'White frame, 88 × 107 mm', w: 79, h: 79, mm: 1, card: [88, 107, 4.5, 6] }, { id: 'instax', name: 'Mini instant', note: 'White frame, 54 × 86 mm', w: 46, h: 62, mm: 1, card: [54, 86, 4, 7] }]],
  ['Screens', [{ id: 'square', name: 'Square post', note: '1:1', w: 1, h: 1 }, { id: 'portrait', name: 'Portrait post', note: '4:5', w: 4, h: 5 }, { id: 'story', name: 'Story', note: '9:16', w: 9, h: 16 }, { id: 'wide', name: 'Widescreen', note: '16:9', w: 16, h: 9 }]],
];
const PRESET = Object.fromEntries(SIZES.flatMap(g => g[1]).map(p => [p.id, p]));
const FONTS = { 'Plain': '"Atkinson Hyperlegible Next Variable", Arial, sans-serif', 'Rounded': '"Gabarito Variable", "Arial Rounded MT Bold", sans-serif', 'Classic': 'Georgia, "Times New Roman", serif', 'Handwritten': '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive', 'Poster': 'Impact, "Arial Narrow Bold", sans-serif' };
const PX = 300 / 25.4;
const FRESH = { turn: 0, flip: false, tilt: 0, preset: 'original', swap: false, crop: { x: 0, y: 0, w: 1, h: 1 }, auto: false, bright: 0, contrast: 0, sat: 0, warm: 0, sharp: 0, texts: [] };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export default function () {
  let it, src, st, past = [], future = [], tab = 'crop', sel = null, out = { format: 'jpg', sheet: false }, cache = {}, raf = 0, comparing = false;
  const host = h('div', { class: 'panel stack' }), done = h('div', { class: 'out' });
  const view = h('canvas', { class: 'pic', tabIndex: 0 }), box = h('div', { class: 'cropbox', tabIndex: 0, role: 'group', 'aria-label': 'Crop area. Arrow keys move it, plus and minus resize it.' }), stage = h('div', { class: 'stage' }, h('div', { class: 'fit' }, view, box));
  const side = h('div', { class: 'settings' });

  async function receive(found) {
    const p = found.find(i => i.kind === 'image');
    if (!p) return toast('The editor takes pictures. The file you dropped is something else.');
    if (found.length > 1) toast('One picture at a time here. The first one was opened.');
    host.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Opening the picture…'));
    done.replaceChildren();
    try { src = await decode(p.file, p.type); } catch (e) { it = null; draw(); return host.prepend(problem(explain(e))); }
    it = p; st = structuredClone(FRESH); past = []; future = []; cache = {}; sel = null; tab = 'crop';
    out.format = p.type === 'png' ? 'png' : 'jpg';
    draw();
  }

  // ---------- History
  const snap = () => { past.push(JSON.stringify(st)); if (past.length > 80) past.shift(); future = []; };
  const change = (fn, redraw = true) => { snap(); fn(); done.replaceChildren(); redraw ? controls() : null; paint(); };
  const step = (a, b) => { if (!a.length) return; b.push(JSON.stringify(st)); st = JSON.parse(a.pop()); if (!st.texts.some(t => t.id === sel)) sel = null; done.replaceChildren(); controls(); paint(); };
  // Sliders save one history step per drag, not one per pixel.
  let held = null;
  const drag = fn => ({ oninput(v) { held ||= JSON.stringify(st); fn(v); paint(); }, onchange() { if (held) { past.push(held); future = []; held = null; done.replaceChildren(); bar(); } } });

  // ---------- Picture maths
  const odims = () => (st.turn % 180 ? [src.height, src.width] : [src.width, src.height]);
  function oriented(max) {
    const [w, hh] = odims(), s = Math.min(1, max / Math.max(w, hh)), key = [st.turn, st.flip, st.tilt, s].join();
    if (cache.key === key) return cache.c;
    const c = canvas(w * s, hh * s), x = c.getContext('2d'), a = (st.tilt * Math.PI) / 180, ab = Math.abs(a);
    const cover = Math.max(Math.cos(ab) + (hh / w) * Math.sin(ab), Math.cos(ab) + (w / hh) * Math.sin(ab)) * s;
    x.imageSmoothingQuality = 'high';
    x.translate(c.width / 2, c.height / 2);
    x.rotate(a);
    x.scale(cover, cover);
    x.rotate((st.turn * Math.PI) / 180);
    if (st.flip) x.scale(st.turn % 180 ? 1 : -1, st.turn % 180 ? -1 : 1);
    x.drawImage(src, -src.width / 2, -src.height / 2);
    return (cache = { key, c }).c;
  }
  const spec = () => { const p = PRESET[st.preset]; return p.w ? (st.swap ? { ...p, w: p.h, h: p.w, note: p.note } : p) : p; };
  function levels(c) { // Measures the crop, so that Auto suits the part you keep.
    const s = canvas(160, 160), x = s.getContext('2d'), r = st.crop;
    x.drawImage(c, r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height, 0, 0, 160, 160);
    const d = x.getImageData(0, 0, 160, 160).data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) hist[(d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8]++;
    const at = q => { let n = 0; for (let i = 0; i < 256; i++) if ((n += hist[i]) >= q * 25600) return i; return 255; };
    // Two thirds of a full stretch: enough to lift a flat photo without crushing it.
    const lo = Math.min(at(0.005), 70) * 0.66, hi = 255 - (255 - Math.max(at(0.995), 170)) * 0.66;
    const mid = clamp((at(0.5) - lo) / (hi - lo), 0.1, 0.9);
    return { lo, hi, g: clamp(Math.log(0.47) / Math.log(mid), 0.75, 1.1) };
  }
  function retouch(c, full) {
    const { auto, bright, contrast, sat, warm, sharp } = st;
    if (!auto && !bright && !contrast && !sat && !warm && !sharp) return c;
    const L = auto ? levels(full) : { lo: 0, hi: 255, g: 1 }, k = contrast >= 0 ? 1 + contrast / 80 : 1 + contrast / 140, g = 2 ** (-bright / 70);
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) { let v = clamp((i - L.lo) / (L.hi - L.lo), 0, 1) ** L.g; v = v ** g; lut[i] = ((v - 0.5) * k + 0.5) * 255; }
    const o = canvas(c.width, c.height), x = o.getContext('2d', { willReadFrequently: true });
    x.drawImage(c, 0, 0);
    const im = x.getImageData(0, 0, o.width, o.height), d = im.data, s = 1 + sat / 100 + (auto ? 0.08 : 0), wr = 1 + warm / 500, wb = 1 - warm / 400;
    for (let i = 0; i < d.length; i += 4) {
      const r = lut[d[i]] * wr, gr = lut[d[i + 1]], b = lut[d[i + 2]] * wb, y = r * 0.21 + gr * 0.72 + b * 0.07;
      d[i] = y + (r - y) * s; d[i + 1] = y + (gr - y) * s; d[i + 2] = y + (b - y) * s;
    }
    if (sharp) {
      const a = sharp / 100, w = o.width, p = new Uint8ClampedArray(d), row = w * 4;
      for (let y = 1; y < o.height - 1; y++) for (let q = y * row + 4; q < (y + 1) * row - 4; q += 4) for (let j = q; j < q + 3; j++) d[j] = p[j] + a * (4 * p[j] - p[j - 4] - p[j + 4] - p[j - row] - p[j + row]) * 0.5;
    }
    x.putImageData(im, 0, 0);
    return o;
  }
  /** The finished picture. scale 1 = full output size. */
  function outSize() {
    const [w, hh] = odims(), p = spec();
    if (p.card) return [p.card[0] * PX, p.card[1] * PX];
    if (p.mm) return [p.w * PX, p.h * PX];
    return [st.crop.w * w, st.crop.h * hh];
  }
  function compose(max) {
    const [W, H] = outSize(), s = max ? Math.min(1, max / Math.max(W, H)) : 1, o = canvas(W * s, H * s), x = o.getContext('2d'), p = spec(), full = oriented(max ? 1400 : Infinity), r = st.crop;
    let ix = 0, iy = 0, iw = o.width, ih = o.height;
    if (p.card) {
      const m = o.width / p.card[0];
      x.fillStyle = '#fdfdfb'; x.fillRect(0, 0, o.width, o.height);
      [ix, iy, iw, ih] = [p.card[2] * m, p.card[3] * m, p.w * m, p.h * m];
    }
    const cut = canvas(iw, ih), cx = cut.getContext('2d');
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(full, r.x * full.width, r.y * full.height, r.w * full.width, r.h * full.height, 0, 0, cut.width, cut.height);
    x.drawImage(comparing ? cut : retouch(cut, full), ix, iy, iw, ih);
    if (!comparing) for (const t of st.texts) drawText(x, t, o.width, o.height);
    return o;
  }
  function lay(x, t, W, H) {
    const px = (t.size / 100) * Math.min(W, H);
    x.font = `${t.bold ? 700 : 400} ${px}px ${FONTS[t.font]}`;
    const lines = (t.text || ' ').split('\n'), w = Math.max(...lines.map(l => x.measureText(l).width)), lh = px * 1.15;
    return { px, lines, w, lh, h: lh * lines.length };
  }
  function drawText(x, t, W, H) {
    const m = lay(x, t, W, H), cx = t.x * W, cy = t.y * H, pad = m.px * 0.3;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (t.back === 'box') { x.fillStyle = lum(t.color) > 0.5 ? 'rgba(0,0,0,.72)' : 'rgba(255,255,255,.86)'; x.fillRect(cx - m.w / 2 - pad, cy - m.h / 2 - pad * 0.5, m.w + pad * 2, m.h + pad); }
    m.lines.forEach((l, i) => {
      const y = cy - m.h / 2 + m.lh * (i + 0.52);
      if (t.back === 'outline') { x.strokeStyle = lum(t.color) > 0.5 ? '#000' : '#fff'; x.lineWidth = m.px * 0.13; x.lineJoin = 'round'; x.strokeText(l, cx, y); }
      x.fillStyle = t.color; x.fillText(l, cx, y);
    });
  }
  const lum = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; };

  // ---------- Crop
  function fitCrop() { // Largest centred area of the right shape.
    const p = spec(), [w, hh] = odims();
    if (!p.w) { if (st.preset === 'original') st.crop = { x: 0, y: 0, w: 1, h: 1 }; else if (st.crop.w === 1 && st.crop.h === 1) st.crop = { x: 0.08, y: 0.08, w: 0.84, h: 0.84 }; return; }
    const r = p.w / p.h / (w / hh), cw = r > 1 ? 1 : r, ch = r > 1 ? 1 / r : 1;
    st.crop = { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
  }
  function moveCrop(dx, dy) { const c = st.crop; c.x = clamp(c.x + dx, 0, 1 - c.w); c.y = clamp(c.y + dy, 0, 1 - c.h); }
  function sizeCrop(corner, px, py) { // px,py: pointer as fractions of the picture; the opposite corner stays put.
    const c = st.crop, E = corner.includes('e'), S = corner.includes('s'), ax = E ? c.x : c.x + c.w, ay = S ? c.y : c.y + c.h, p = spec(), [W, H] = odims();
    let w = clamp(E ? px - ax : ax - px, 0.04, E ? 1 - ax : ax), hh = clamp(S ? py - ay : ay - py, 0.04, S ? 1 - ay : ay);
    if (p.w) { const r = p.w / p.h / (W / H), mw = Math.min(E ? 1 - ax : ax, (S ? 1 - ay : ay) * r); w = Math.min(Math.max(w, hh * r), mw); hh = w / r; }
    st.crop = { x: E ? ax : ax - w, y: S ? ay : ay - hh, w, h: hh };
  }
  let grab = null;
  box.append(...['nw', 'ne', 'sw', 'se'].map(c => h('i', { class: 'grip ' + c, 'data-c': c })), h('div', { class: 'face' }, h('span', {}, 'Top of head to chin fills the oval')));
  box.onpointerdown = e => { e.preventDefault(); box.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); grab = { x: e.clientX, y: e.clientY, c: e.target.dataset.c, was: JSON.stringify(st) }; };
  box.onpointermove = e => {
    if (!grab) return;
    const r = view.getBoundingClientRect();
    if (grab.c) { if (st.preset === 'original') { st.preset = 'free'; controls(); } sizeCrop(grab.c, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); } else { moveCrop((e.clientX - grab.x) / r.width, (e.clientY - grab.y) / r.height); grab.x = e.clientX; grab.y = e.clientY; }
    grab.moved = true;
    place();
  };
  box.onpointerup = box.onpointercancel = () => { if (grab?.moved) { past.push(grab.was); future = []; done.replaceChildren(); bar(); quality(); } grab = null; };
  box.onkeydown = e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], z = { '+': 1.04, '=': 1.04, '-': 0.96 }[e.key];
    if (!d && !z) return;
    e.preventDefault();
    snap();
    if (d) moveCrop(d[0] * (e.shiftKey ? 0.05 : 0.01), d[1] * (e.shiftKey ? 0.05 : 0.01)); else {
      if (st.preset === 'original') st.preset = 'free';
      const c = st.crop, k = Math.min(z, 1 / c.w, 1 / c.h), w = c.w * k, hh = c.h * k;
      st.crop = { x: clamp(c.x + (c.w - w) / 2, 0, 1 - w), y: clamp(c.y + (c.h - hh) / 2, 0, 1 - hh), w, h: hh };
    }
    place(); bar(); quality(); done.replaceChildren();
  };
  function place() {
    const c = st.crop, f = spec().face;
    Object.assign(box.style, { left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' });
    box.classList.toggle('has-face', !!f);
    if (f) box.style.setProperty('--face', f * 100 + '%');
  }

  // ---------- Text on the picture
  view.onpointerdown = e => {
    if (tab !== 'text') return;
    const r = view.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, cx = view.getContext('2d');
    const hit = [...st.texts].reverse().find(t => { const m = lay(cx, t, view.width, view.height); return Math.abs(x - t.x) * view.width < m.w / 2 + 14 && Math.abs(y - t.y) * view.height < m.h / 2 + 14; });
    if (!hit) return;
    e.preventDefault();
    if (sel !== hit.id) { sel = hit.id; controls(); }
    view.focus({ preventScroll: true });
    view.setPointerCapture(e.pointerId);
    grab = { dx: hit.x - x, dy: hit.y - y, was: JSON.stringify(st), text: hit };
    paint();
  };
  view.onpointermove = e => { if (!grab?.text) return; const r = view.getBoundingClientRect(); grab.text.x = clamp((e.clientX - r.left) / r.width + grab.dx, 0, 1); grab.text.y = clamp((e.clientY - r.top) / r.height + grab.dy, 0, 1); grab.moved = true; paint(); };
  view.onpointerup = view.onpointercancel = () => { if (grab?.moved) { past.push(grab.was); future = []; done.replaceChildren(); bar(); } grab = null; };
  view.onkeydown = e => {
    const t = tab === 'text' && st.texts.find(t => t.id === sel), d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!t) return;
    if (d) { e.preventDefault(); snap(); t.x = clamp(t.x + d[0] * 0.01, 0, 1); t.y = clamp(t.y + d[1] * 0.01, 0, 1); done.replaceChildren(); bar(); paint(); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); change(() => { st.texts = st.texts.filter(x => x !== t); sel = null; }); }
  };
  addEventListener('keydown', e => {
    if (!it || !host.isConnected || !(e.ctrlKey || e.metaKey) || /^(TEXTAREA|INPUT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'radio') return;
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'y') { e.preventDefault(); k === 'y' || e.shiftKey ? step(future, past) : step(past, future); }
  });

  // ---------- Painting
  const paint = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(now); };
  function now() {
    if (!it) return;
    const crop = tab === 'crop';
    let c;
    if (crop) { const f = oriented(1400), s = Math.min(1, 1100 / Math.max(f.width, f.height)), t = canvas(f.width * s, f.height * s); t.getContext('2d').drawImage(f, 0, 0, t.width, t.height); c = comparing ? t : retouch(t, f); } else c = compose(1100);
    view.width = c.width; view.height = c.height;
    const x = view.getContext('2d');
    x.drawImage(c, 0, 0);
    if (tab === 'text' && !comparing) { const t = st.texts.find(t => t.id === sel); if (t) { const m = lay(x, t, c.width, c.height), p = m.px * 0.3 + 4; x.strokeStyle = '#1f45d8'; x.lineWidth = 2; x.setLineDash([7, 5]); x.strokeRect(t.x * c.width - m.w / 2 - p, t.y * c.height - m.h / 2 - p, m.w + p * 2, m.h + p * 2); } }
    view.setAttribute('role', 'img');
    view.setAttribute('aria-label', tab === 'text' ? 'Your picture. Arrow keys move the selected text, Delete removes it.' : 'Your picture');
    stage.style.setProperty('--ratio', c.width / c.height);
    box.hidden = !crop || comparing;
    place();
  }

  const topbar = h('div', { class: 'topbar' }), soft = h('p', { class: 'note', role: 'status' });
  function bar() {
    const hold = v => () => { if (comparing !== v) { comparing = v; paint(); } };
    topbar.replaceChildren(iconBtn('undo', 'Undo', () => step(past, future), { disabled: !past.length }), iconBtn('redo', 'Redo', () => step(future, past), { disabled: !future.length }),
      h('button', { type: 'button', class: 'btn quiet slim', onpointerdown: hold(true), onpointerup: hold(false), onpointerleave: hold(false), onkeydown: e => (e.key === ' ' || e.key === 'Enter') && hold(true)(), onkeyup: hold(false), onblur: hold(false) }, 'Hold to see before'),
      h('button', { type: 'button', class: 'btn quiet slim', disabled: !past.length, onclick: () => change(() => { st = structuredClone(FRESH); sel = null; }) }, 'Start over'),
      h('button', { type: 'button', class: 'btn quiet slim', onclick: () => { it = null; done.replaceChildren(); draw(); } }, 'Other picture'));
  }
  function quality() {
    const p = spec(), [w] = odims(), [W, H] = outSize(), need = p.mm ? p.w * PX : 0, have = st.crop.w * w;
    soft.textContent = need && have < need * 0.6 ? 'This part of the picture is small for print, so it may look soft. Try a larger crop or a bigger original.' : '';
    const dims = side.querySelector('.dims');
    if (dims) dims.textContent = `${Math.round(W)} × ${Math.round(H)} pixels${p.mm ? ' (300 dpi print quality)' : ''}`;
  }

  function draw() {
    if (!it) return host.replaceChildren(dropper({ title: 'Drop a picture', hint: 'JPG, PNG, HEIC from iPhone, WebP and others', accept: 'image/*,.heic,.heif', onfiles: receive, extra: h('p', { class: 'extra' }, 'Just looking? ', h('button', { type: 'button', class: 'link', id: 'edit-sample', onclick: async () => receive([{ kind: 'image', type: 'jpg', file: await samplePicture() }]) }, 'Use a sample picture')) }));
    host.replaceChildren(h('div', { class: 'bench' }, h('div', { class: 'watch' }, topbar, stage, soft), side));
    controls();
    paint();
  }

  function controls() {
    const tabs = [['crop', 'Crop'], ['enhance', 'Enhance'], ['text', 'Text']];
    const go = id => { tab = id; if (id === 'text' && !st.texts.some(t => t.id === sel)) sel = st.texts.at(-1)?.id ?? null; controls(); paint(); side.querySelector('[aria-selected=true]').focus(); };
    const keep = side.contains(document.activeElement) ? document.activeElement.id : null, scroll = side.querySelector('.sizes')?.scrollTop;
    side.replaceChildren(
      h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Editing' }, tabs.map(([id, n], i) => h('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-selected': String(tab === id), 'aria-controls': 'tabpanel', tabIndex: tab === id ? 0 : -1, onclick: () => go(id), onkeydown: e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) go(tabs[(i + d + 3) % 3][0]); } }, n))),
      h('div', { class: 'stack', role: 'tabpanel', id: 'tabpanel', 'aria-labelledby': 'tab-' + tab }, { crop: cropTab, enhance: enhanceTab, text: textTab }[tab]()), saveBox());
    if (keep) document.getElementById(keep)?.focus();
    if (scroll) side.querySelector('.sizes') && (side.querySelector('.sizes').scrollTop = scroll);
    bar(); quality();
  }
  function cropTab() {
    const p = spec();
    return [
      h('div', { class: 'sizes' }, SIZES.map(([g, list]) => h('fieldset', {}, h('legend', {}, g), list.map(o => h('label', { class: 'size' }, h('input', { type: 'radio', name: 'crop-size', id: 'size-' + o.id, value: o.id, checked: st.preset === o.id, onchange: () => change(() => { st.preset = o.id; const [w, hh] = odims(); st.swap = !!o.mm && !o.face && !o.card && o.w !== o.h && (w < hh) === (o.w > o.h); fitCrop(); }) }), shape(o), h('span', {}, o.name, o.note && h('span', { class: 'hint' }, o.note))))))),
      p.face && h('p', { class: 'tip' }, 'Rules differ by country and change. Check the official photo guidance before you print.'),
      h('div', { class: 'tools' }, p.w && p.w !== p.h && !p.card && !p.face && h('button', { type: 'button', class: 'btn quiet slim', id: 'swap', onclick: () => change(() => { st.swap = !st.swap; fitCrop(); }) }, p.w > p.h ? 'Make it upright' : 'Make it sideways'),
        iconBtn('turn', 'Turn a quarter', () => change(() => { st.turn = (st.turn + 90) % 360; fitCrop(); if (st.preset === 'free') st.crop = { x: 0, y: 0, w: 1, h: 1 }; }), { id: 'turn' }), iconBtn('flip', 'Mirror', () => change(() => { st.flip = !st.flip; }), { id: 'flip' })),
      slider({ label: 'Straighten', id: 'tilt', min: -15, max: 15, step: 0.5, value: st.tilt, show: v => v + '°', ...drag(v => (st.tilt = v)) }),
    ];
  }
  const shape = o => { const w = o.card?.[0] || o.w || 4, hh = o.card?.[1] || o.h || 3, k = 24 / Math.max(w, hh); return h('span', { class: 'shape' + (o.card ? ' card' : '') + (o.id === 'free' ? ' dash' : ''), 'aria-hidden': 'true' }, h('i', { style: `width:${w * k}px;height:${hh * k}px` })); };
  function enhanceTab() {
    const S = (k, label) => slider({ label, id: 'e-' + k, min: k === 'sharp' ? 0 : -100, max: 100, value: st[k], show: v => (v > 0 && k !== 'sharp' ? '+' : '') + v, ...drag(v => (st[k] = v)) });
    const look = (n, v) => h('button', { type: 'button', class: 'chip', id: 'look-' + n.replace(/\W/g, ''), onclick: () => change(() => Object.assign(st, { bright: 0, contrast: 0, sat: 0, warm: 0, sharp: 0 }, v)) }, n);
    return [
      h('button', { type: 'button', class: 'btn', id: 'auto', 'aria-pressed': String(st.auto), onclick: () => change(() => (st.auto = !st.auto)) }, st.auto ? 'Auto enhance is on' : 'Auto enhance'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Looks' }, look('Plain', { auto: false }), look('Vivid', { contrast: 14, sat: 30, sharp: 15 }), look('Warm', { warm: 45, sat: 8 }), look('Cool', { warm: -40 }), look('Black and white', { sat: -100, contrast: 12 }), look('Faded', { contrast: -35, sat: -25, bright: 10 })),
      S('bright', 'Brightness'), S('contrast', 'Contrast'), S('sat', 'Colour'), S('warm', 'Warmth'), S('sharp', 'Sharpness'),
    ];
  }
  function textTab() {
    const t = st.texts.find(t => t.id === sel), card = spec().card;
    const add = h('button', { type: 'button', class: 'btn', id: 'add-text', onclick: () => { change(() => { const n = { id: Date.now(), text: 'Your text', x: 0.5, y: card ? 0.89 : 0.85, size: card ? 8 : 9, font: card ? 'Handwritten' : 'Plain', color: card ? '#1d1a14' : '#ffffff', back: card ? 'none' : 'outline', bold: !card }; st.texts.push(n); sel = n.id; }); const a = document.getElementById('text-value'); a.focus(); a.select(); } }, st.texts.length ? 'Add another text' : 'Add text');
    if (!t) return [add, h('p', { class: 'tip' }, st.texts.length ? 'Tap a text on the picture to change it.' : 'Text appears on the picture. Drag it where you want it.')];
    const upd = k => v => change(() => (t[k] = v), false), typing = drag(v => (t.text = v));
    return [add,
      h('div', { class: 'field' }, h('label', { htmlFor: 'text-value' }, 'Words'), h('textarea', { id: 'text-value', rows: 2, value: t.text, oninput: e => typing.oninput(e.target.value), onchange: () => typing.onchange() })),
      slider({ label: 'Size', id: 'text-size', min: 2, max: 40, step: 0.5, value: t.size, ...drag(v => (t.size = v)) }),
      h('div', { class: 'cols' }, select({ label: 'Style', id: 'text-font', value: t.font, options: Object.keys(FONTS).map(f => [f, f]), onpick: upd('font') }),
        h('div', { class: 'field' }, h('label', { htmlFor: 'text-color' }, 'Colour'), h('input', { type: 'color', id: 'text-color', value: t.color, ...(() => { const d = drag(v => (t.color = v)); return { oninput: e => d.oninput(e.target.value), onchange: () => d.onchange() }; })() }))),
      choices({ name: 'back', legend: 'Make it stand out', cls: 'row', value: t.back, options: [{ value: 'none', label: 'Plain' }, { value: 'outline', label: 'Outline' }, { value: 'box', label: 'Box' }], onpick: upd('back') }),
      h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn quiet slim', id: 'bold', 'aria-pressed': String(t.bold), onclick: () => change(() => (t.bold = !t.bold)) }, 'Bold'), h('button', { type: 'button', class: 'btn quiet slim', onclick: () => change(() => { st.texts = st.texts.filter(x => x !== t); sel = null; }) }, 'Remove text')),
    ];
  }

  // ---------- Saving
  function saveBox() {
    const p = spec(), small = p.mm && Math.max(p.w, p.h) < 60 && !p.card;
    return h('div', { class: 'savebox' }, h('p', { class: 'hint dims' }),
      choices({ name: 'save-as', legend: 'Save as', cls: 'row', value: out.format, options: [{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }], onpick: v => { out.format = v; } }),
      small && h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'sheet', checked: out.sheet, onchange: e => (out.sheet = e.target.checked) }), h('span', {}, 'Repeat on a 6 × 4 in print', h('span', { class: 'hint' }, 'Several copies on one photo, with cutting lines'))),
      h('button', { type: 'button', class: 'btn big', id: 'edit-go', onclick: () => finish(small && out.sheet) }, 'Finish picture'));
  }
  function sheet(one, p) {
    const W = Math.round(152.4 * PX), H = Math.round(101.6 * PX), c = canvas(W, H), x = c.getContext('2d'), gap = Math.round(2 * PX), n = (a, b) => Math.floor((a + gap) / (b + gap));
    const cols = n(W, one.width), rows = n(H, one.height), x0 = (W - cols * (one.width + gap) + gap) / 2, y0 = (H - rows * (one.height + gap) + gap) / 2;
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.strokeStyle = '#bbb'; x.lineWidth = 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const px = Math.round(x0 + i * (one.width + gap)), py = Math.round(y0 + j * (one.height + gap)); x.drawImage(one, px, py); x.strokeRect(px - 1, py - 1, one.width + 2, one.height + 2); }
    return { c, count: cols * rows };
  }
  async function finish(repeat) {
    const p = spec(), row = await working(done, 'Finishing your picture', async () => {
      await document.fonts.ready;
      let c = compose(0), note = p.mm ? `Prints at ${(p.note || p.name).replace(/^White frame, |\. .*$/g, '')} when set to 100% or “actual size”.` : null;
      cache = {};
      if (repeat) { const s = sheet(c, p); c = s.c; note = `${s.count} copies. Print on 6 × 4 in photo paper at 100%.`; }
      let blob = await encode(c, out.format, 0.94);
      if (p.mm && out.format === 'jpg') { // Tell printers the real size: 300 dots per inch.
        const b = new Uint8Array(await blob.arrayBuffer());
        if (b[2] === 0xff && b[3] === 0xe0) { b[13] = 1; b[14] = 1; b[15] = 0x2c; b[16] = 1; b[17] = 0x2c; blob = new Blob([b], { type: 'image/jpeg' }); }
      }
      return { name: `${base(it.file.name)}-${repeat ? 'print-sheet' : st.preset === 'original' || st.preset === 'free' ? 'edited' : st.preset}.${out.format}`, blob, note: `${c.width} × ${c.height} pixels. ${note || ''}` };
    });
    if (row) { done.replaceChildren(results([row], { next: h('img', { class: 'final', src: URL.createObjectURL(row.blob), alt: 'The finished picture' }) })); done.scrollIntoView({ block: 'nearest' }); }
  }
  draw();
  return { el: h('div', { class: 'tool wide' }, head('Edit a picture', 'Crop to a standard size, retouch and add text. The original is never changed.'), host, done), receive };
}
