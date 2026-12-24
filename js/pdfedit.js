// The PDF Editor's engine: fill in forms, stamp signatures and text, reorder, split, and hide details for good.
// Places on a page are measured in points from the top left of the page as it is shown.
import { friendly } from './util.js';
import { canvas, encode } from './image.js';
import { openPdf, drawPage, lib } from './pdf.js';

const LOAD = { updateMetadata: false };
const ASCENT = 0.9465, LINE = 1.2; // Where Arial and Helvetica sit in a line of text.
export const FONT = 'Helvetica, Arial, sans-serif';

/** Opens a PDF for editing: the pages to show, and the form boxes that can be filled in. */
export async function readPdf(file) {
  const L = await lib(), src = await L.PDFDocument.load(await file.arrayBuffer(), LOAD), doc = await openPdf(file);
  const out = { doc, count: doc.numPages, fields: [], signed: false };
  if (src.getPageCount() !== doc.numPages) throw friendly('This PDF is damaged, so it cannot be edited safely.');
  try {
    if (!src.catalog.has(L.PDFName.of('AcroForm'))) return out;
    const at = new Map();
    src.getPages().forEach((p, i) => p.node.Annots()?.asArray().forEach(a => at.set(src.context.lookup(a), i)));
    for (const f of src.getForm().getFields()) {
      const kind = f instanceof L.PDFTextField ? 'text' : f instanceof L.PDFCheckBox ? 'check' : f instanceof L.PDFRadioGroup ? 'radio' : f instanceof L.PDFDropdown || f instanceof L.PDFOptionList ? 'list' : f instanceof L.PDFSignature ? 'sig' : '';
      if (kind === 'sig' && f.acroField.dict.has(L.PDFName.of('V'))) out.signed = true;
      if (!kind || kind === 'sig' || f.isReadOnly()) continue;
      try {
        const options = kind === 'radio' || kind === 'list' ? f.getOptions() : null;
        const value = kind === 'text' ? f.getText() || '' : kind === 'check' ? f.isChecked() : [f.getSelected()].flat()[0] || '';
        const widgets = f.acroField.getWidgets().map((w, i) => { const r = w.getRectangle(); return { page: at.get(w.dict), rect: [r.x, r.y, r.x + r.width, r.y + r.height], option: kind === 'radio' ? options[i] : null }; }).filter(w => w.page != null);
        if (widgets.length) out.fields.push({ name: f.getName(), kind, options, value, widgets, long: kind === 'text' && f.isMultiline(), max: kind === 'text' ? f.getMaxLength() : undefined });
      } catch { /* a box this editor cannot fill in: leave it as it is */ }
    }
  } catch (e) { console.warn(e); /* a broken form: the pages still work */ }
  return out;
}

export const view = (page, turn, scale = 1) => page.getViewport({ scale, rotation: (page.rotate + turn) % 360 });

export function textBox(t) {
  const x = canvas(1, 1).getContext('2d'), lines = t.text.split('\n');
  x.font = `100px ${FONT}`;
  return { w: Math.max(t.size * 0.5, ...lines.map(l => (x.measureText(l).width * t.size) / 100)) + 1, h: lines.length * t.size * LINE };
}
// Letters outside the built-in PDF font, such as Hindi or Arabic, go in as a sharp picture.
async function textPicture({ text, size, ink }) {
  const k = 5, b = textBox({ text, size }), c = canvas(b.w * k, b.h * k), x = c.getContext('2d');
  x.scale(k, k); x.font = `${size}px ${FONT}`; x.fillStyle = ink;
  text.split('\n').forEach((l, i) => x.fillText(l, 0, size * (ASCENT + i * LINE)));
  return (await encode(c, 'png')).arrayBuffer();
}

// Drops everything the document no longer uses. Without this, removed pages would stay inside the file.
function sweep(L, doc) {
  const cx = doc.context, seen = new Set(), todo = [cx.trailerInfo.Root, cx.trailerInfo.Info, cx.trailerInfo.ID];
  while (todo.length) {
    const o = todo.pop();
    if (!o) continue;
    if (o instanceof L.PDFRef) { if (!seen.has(o.toString())) { seen.add(o.toString()); todo.push(cx.lookup(o)); } }
    else if (o instanceof L.PDFDict) for (const [, v] of o.entries()) todo.push(v);
    else if (o instanceof L.PDFArray) todo.push(...o.asArray());
    else if (o instanceof L.PDFStream) todo.push(o.dict);
  }
  for (const [ref] of cx.enumerateIndirectObjects()) if (!seen.has(ref.toString())) cx.delete(ref);
}
// Takes form boxes out of the form and off their pages.
function dropBoxes(L, doc, dead, pages) {
  if (!dead.size) return;
  const cx = doc.context, N = L.PDFName.of.bind(L.PDFName);
  const prune = list => {
    for (let i = list.size() - 1; i >= 0; i--) {
      const ref = list.get(i), node = cx.lookup(ref), kids = node instanceof L.PDFDict && cx.lookup(node.get(N('Kids')));
      if (kids instanceof L.PDFArray) prune(kids);
      if (dead.has(String(ref)) || !node || (kids instanceof L.PDFArray && !kids.size())) list.remove(i);
    }
  };
  const fields = cx.lookup(cx.lookup(doc.catalog.get(N('AcroForm')))?.get(N('Fields')));
  if (fields instanceof L.PDFArray) prune(fields);
  for (const p of pages) { const a = p.node.Annots(); if (a) for (let i = a.size() - 1; i >= 0; i--) if (dead.has(String(a.get(i)))) a.remove(i); }
  for (const r of dead) { const m = /^(\d+) (\d+) R$/.exec(r); if (m) cx.delete(L.PDFRef.of(+m[1], +m[2])); }
}
const nums = (doc, a) => doc.context.lookup(a).asArray().map(n => doc.context.lookup(n).asNumber());
// Draws a form box, as it looks now, into the page itself.
function settle(L, doc, page, w, rect) {
  const cx = doc.context, N = L.PDFName.of.bind(L.PDFName), ap = cx.lookup(w.get(N('AP')));
  let ref = ap?.get(N('N')), look = cx.lookup(ref);
  if (look instanceof L.PDFDict) { ref = look.get(w.get(N('AS')) || N('Off')); look = cx.lookup(ref); }
  if (!(look instanceof L.PDFStream) || !(ref instanceof L.PDFRef) || !look.dict.has(N('BBox'))) return;
  const b = nums(doc, look.dict.get(N('BBox'))), m = look.dict.has(N('Matrix')) ? nums(doc, look.dict.get(N('Matrix'))) : [1, 0, 0, 1, 0, 0];
  const pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
  const X = Math.min(rect[0], rect[2]), Y = Math.min(rect[1], rect[3]), sx = Math.abs(rect[2] - rect[0]) / (x1 - x0 || 1), sy = Math.abs(rect[3] - rect[1]) / (y1 - y0 || 1);
  look.dict.set(N('Subtype'), N('Form'));
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(sx, 0, 0, sy, X - x0 * sx, Y - y0 * sy), L.drawObject(page.node.newXObject('Box', ref)), L.popGraphicsState());
}
/** Keeps the listed pages, in that order. list: [{n, turn}], n counting from 0. */
function arrange(L, doc, list) {
  const cx = doc.context, N = L.PDFName.of.bind(L.PDFName), all = doc.getPages(), keep = new Set(list.map(p => p.n));
  for (const p of all) for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) { const v = p.node.getInheritableAttribute(N(k)); if (v && !p.node.has(N(k))) p.node.set(N(k), v); }
  const gone = all.filter((p, i) => !keep.has(i)), dead = new Set(gone.flatMap(p => p.node.Annots()?.asArray().filter(a => a instanceof L.PDFRef).map(String) || []));
  dropBoxes(L, doc, dead, list.map(p => all[p.n]));
  const root = cx.nextRef(), kids = cx.obj([]);
  for (const { n, turn } of list) {
    const p = all[n];
    if (turn) p.node.set(N('Rotate'), L.PDFNumber.of((((p.getRotation().angle + turn) % 360) + 360) % 360));
    p.node.set(N('Parent'), root);
    kids.push(p.ref);
  }
  for (const p of gone) cx.delete(p.ref);
  cx.assign(root, cx.obj({ Type: 'Pages', Kids: kids, Count: list.length }));
  doc.catalog.set(N('Pages'), root);
}
const write = doc => doc.save({ updateFieldAppearances: false, addDefaultPage: false });

/** state: {pages: [{id, n, turn}], marks: [{page, type, x, y, w, h, rot, ...}], fields: {name: value}}. Returns the bytes of the new PDF. */
export async function build(file, info, state, pictures, step = () => {}) {
  const L = await lib(), doc = await L.PDFDocument.load(await file.arrayBuffer(), LOAD), all = doc.getPages();
  const plain = await doc.embedFont(L.StandardFonts.Helvetica), images = new Map(), dead = new Set();
  const place = async (p, m, png) => { // Draws a mark upright as the reader sees it, whichever way the page is turned.
    const page = await info.doc.getPage(p.n + 1), vp = view(page, p.turn), side = m.rot % 180, w = side ? m.h : m.w, hh = side ? m.w : m.h;
    const a = (m.rot * Math.PI) / 180, cx = m.x + m.w / 2, cy = m.y + m.h / 2, rotate = L.degrees(vp.rotation - m.rot);
    const at = (x, y) => { x -= w / 2; y -= hh / 2; const [X, Y] = vp.convertToPdfPoint(cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)); return { x: X, y: Y }; };
    if (png) return all[p.n].drawImage(png, { ...at(0, hh), width: w, height: hh, rotate });
    const c = [1, 3, 5].map(i => parseInt(m.ink.slice(i, i + 2), 16) / 255);
    m.text.split('\n').forEach((l, i) => all[p.n].drawText(l, { ...at(0, m.size * (ASCENT + i * LINE)), size: m.size, font: plain, color: L.rgb(...c), rotate }));
  };
  const canWrite = t => { try { plain.encodeText(t.replace(/\n/g, '')); return true; } catch { return false; } };

  const changed = info.fields.filter(f => f.name in state.fields && state.fields[f.name] !== f.value);
  if (changed.length) {
    const form = doc.getForm();
    for (const f of changed) {
      const v = state.fields[f.name], field = form.getField(f.name);
      if (f.kind === 'check') v ? field.check() : field.uncheck();
      else if (f.kind !== 'text') v ? field.select(v) : field.clear();
      else if (canWrite(v)) field.setText(v);
      else {
        for (const w of f.widgets) {
          const p = state.pages.find(p => p.n === w.page);
          if (!p) continue;
          const r = view(await info.doc.getPage(p.n + 1), p.turn).convertToViewportRectangle(w.rect), x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), bw = Math.abs(r[2] - r[0]), bh = Math.abs(r[3] - r[1]);
          let size = f.long ? 11 : Math.min(12, bh * 0.75), b = textBox({ text: v, size });
          if (b.w > bw - 4) { size *= (bw - 4) / b.w; b = textBox({ text: v, size }); }
          await place(p, { x: x + 2, y: f.long ? y + 2 : y + (bh - b.h) / 2, w: b.w, h: b.h, rot: 0 }, await doc.embedPng(await textPicture({ text: v, size, ink: '#000000' })));
        }
        const refs = new Map(all.flatMap(p => p.node.Annots()?.asArray().map(a => [doc.context.lookup(a), String(a)]) || []));
        for (const w of field.acroField.getWidgets()) if (refs.has(w.dict)) dead.add(refs.get(w.dict));
        continue;
      }
      f.kind === 'check' || f.kind === 'radio' ? field.defaultUpdateAppearances() : field.defaultUpdateAppearances(plain);
    }
  }
  // A form box would sit in front of a signature placed over it, so such a box becomes part of the page first.
  for (const p of state.pages) {
    const over = state.marks.filter(m => m.page === p.id && m.type !== 'hide'), list = over.length && all[p.n].node.Annots()?.asArray();
    if (!list) continue;
    const vp = view(await info.doc.getPage(p.n + 1), p.turn);
    for (const a of list) {
      const w = doc.context.lookup(a);
      if (!(w instanceof L.PDFDict) || String(w.get(L.PDFName.of('Subtype'))) !== '/Widget' || dead.has(String(a))) continue;
      const rect = nums(doc, w.get(L.PDFName.of('Rect'))), v = vp.convertToViewportRectangle(rect), [l, r] = [Math.min(v[0], v[2]), Math.max(v[0], v[2])], [t, b] = [Math.min(v[1], v[3]), Math.max(v[1], v[3])];
      if (over.some(m => m.x < r && l < m.x + m.w && m.y < b && t < m.y + m.h)) { settle(L, doc, all[p.n], w, rect); dead.add(String(a)); }
    }
  }
  dropBoxes(L, doc, dead, all);

  for (const m of state.marks) {
    const p = state.pages.find(p => p.id === m.page);
    if (!p || m.type === 'hide' || (m.type === 'text' && !m.text.trim())) continue;
    if (m.type === 'text' && canWrite(m.text)) { await place(p, m); continue; }
    const key = m.type === 'text' ? m.text + m.size + m.ink : m.pic;
    if (!images.has(key)) images.set(key, await doc.embedPng(m.type === 'text' ? await textPicture(m) : pictures.get(m.pic)));
    await place(p, m, images.get(key));
  }
  await doc.flush();
  arrange(L, doc, state.pages);
  sweep(L, doc);
  const bytes = await write(doc), boxes = state.pages.map(p => state.marks.filter(m => m.type === 'hide' && m.page === p.id));
  return boxes.some(b => b.length) ? hide(L, bytes, boxes, step) : bytes;
}

// Hiding: a page with a box on it becomes a picture with the box painted in, so nothing is left underneath.
// Whatever else in the file could still hold the hidden words is removed too.
async function hide(L, bytes, boxes, step) {
  const N = L.PDFName.of.bind(L.PDFName), doc = await L.PDFDocument.load(bytes, LOAD), cx = doc.context, pages = doc.getPages();
  const shown = await openPdf(new Blob([bytes])), flat = new Set(boxes.flatMap((b, i) => (b.length ? [i] : [])));
  const used = o => { // The names of the pictures a page or drawing really uses.
    const list = o instanceof L.PDFStream ? [o] : [cx.lookup(o.get(N('Contents')))].flatMap(c => (c instanceof L.PDFArray ? c.asArray().map(x => cx.lookup(x)) : c ? [c] : []));
    const text = list.map(s => { let t = ''; for (const b of L.decodePDFRawStream(s).decode()) t += String.fromCharCode(b); return t; }).join('\n');
    return [...text.matchAll(/\/([^\s/[\]()<>{}%]+)\s+Do\b/g)].map(m => N(m[1]).toString());
  };
  const trim = (dict, names) => {
    const res = cx.lookup(dict.get(N('Resources'))), pics = res && cx.lookup(res.get(N('XObject')));
    if (!pics) return;
    const mine = res.clone(cx), left = cx.obj({});
    for (const [k, v] of pics.entries()) if (names.has(k.toString())) left.set(k, v);
    mine.set(N('XObject'), left);
    dict.set(N('Resources'), mine);
  };
  // Pages often share one list of pictures, so a kept page can still carry a hidden page's picture.
  const loose = new Set();
  for (const [, o] of cx.enumerateIndirectObjects()) {
    if (!(o instanceof L.PDFRawStream) || !['/Form', undefined].includes(o.dict.get(N('Subtype'))?.toString())) continue;
    const own = o.dict.has(N('Resources'));
    if (!own && !o.dict.has(N('BBox'))) continue;
    try { const u = used(o); if (own) trim(o.dict, new Set(u)); else u.forEach(x => loose.add(x)); } catch { if (own) trim(o.dict, new Set()); }
  }
  pages.forEach((p, i) => { if (!flat.has(i)) try { trim(p.node, new Set([...used(p.node), ...loose])); } catch { flat.add(i); } });

  let n = 0;
  for (const i of flat) {
    const { canvas: c, width, height } = await drawPage(shown, i + 1, 200), x = c.getContext('2d'), kx = c.width / width, ky = c.height / height;
    x.fillStyle = '#000';
    for (const b of boxes[i]) { const l = Math.floor(b.x * kx), t = Math.floor(b.y * ky); x.fillRect(l, t, Math.ceil((b.x + b.w) * kx) - l, Math.ceil((b.y + b.h) * ky) - t); }
    const img = await doc.embedJpg(await (await encode(c, 'jpg', 0.88)).arrayBuffer()), node = pages[i].node;
    await img.embed();
    for (const k of node.keys()) if (!['/Type', '/Parent'].includes(k.toString())) node.delete(k);
    node.set(N('MediaBox'), cx.obj([0, 0, width, height]));
    node.set(N('Resources'), cx.obj({ XObject: { P: img.ref } }));
    node.set(N('Contents'), cx.register(cx.stream(`q ${width} 0 0 ${height} 0 0 cm /P Do Q`)));
    step(++n / flat.size);
  }
  shown.destroy();
  pages.forEach((p, i) => {
    if (flat.has(i)) return;
    for (const k of ['Metadata', 'PieceInfo', 'StructParents', 'Thumb', 'B', 'AA']) p.node.delete(N(k));
    // Filled-in boxes stay visible but leave the form, which lists the answers from every page.
    for (const a of p.node.Annots()?.asArray() || []) {
      const d = cx.lookup(a);
      if (!(d instanceof L.PDFDict)) continue;
      if (String(d.get(N('Subtype'))) === '/Widget') { d.set(N('Subtype'), N('Stamp')); for (const k of ['Parent', 'V', 'DV', 'T', 'TU', 'A', 'AA', 'MK', 'FT', 'Opt', 'Kids', 'StructParent']) d.delete(N(k)); }
    }
  });
  for (const k of doc.catalog.keys()) if (!['/Type', '/Pages', '/OCProperties', '/Lang', '/Version'].includes(k.toString())) doc.catalog.delete(k);
  cx.trailerInfo.Info = undefined;
  cx.trailerInfo.ID = undefined;
  sweep(L, doc);
  return write(doc);
}

/** Splits finished bytes. groups: lists of page numbers counting from 0. */
export async function split(bytes, groups, step = () => {}) {
  const L = await lib(), out = [];
  for (const g of groups) {
    const doc = await L.PDFDocument.load(bytes, LOAD);
    doc.catalog.delete(L.PDFName.of('Outlines'));
    arrange(L, doc, g.map(n => ({ n, turn: 0 })));
    sweep(L, doc);
    out.push(await write(doc));
    step(out.length / groups.length);
  }
  return out;
}

/** Where a pattern appears on a page, as boxes. */
export async function findText(page, turn, pattern) {
  const { items, styles } = await page.getTextContent(), vp = view(page, turn), x = canvas(1, 1).getContext('2d'), out = [];
  let all = '';
  const parts = items.map(it => { const from = all.length; all += it.str + (it.hasEOL ? '\n' : ''); return { it, from }; });
  for (const m of all.matchAll(pattern)) {
    for (const { it, from } of parts) {
      const a = Math.max(0, m.index - from), b = Math.min(it.str.length, m.index + m[0].length - from);
      if (a >= b || !it.str.slice(a, b).trim()) continue;
      const [ta, tb, tc, td, e, f] = it.transform, wide = Math.hypot(ta, tb) || 1, tall = Math.hypot(tc, td) || it.height || 1;
      x.font = `100px ${styles[it.fontName]?.fontFamily || 'sans-serif'}`;
      const total = x.measureText(it.str).width || 1, at = n => (x.measureText(it.str.slice(0, n)).width / total) * it.width, pad = tall * 0.14;
      const pts = [[at(a) - pad, -0.28], [at(b) + pad, -0.28], [at(a) - pad, 0.98], [at(b) + pad, 0.98]].map(([u, v]) => vp.convertToViewportPoint(e + (ta / wide) * u + (tc / tall) * v * tall, f + (tb / wide) * u + (td / tall) * v * tall));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), l = Math.max(0, Math.min(...xs)), t = Math.max(0, Math.min(...ys));
      out.push({ x: l, y: t, w: Math.min(vp.width, Math.max(...xs)) - l, h: Math.min(vp.height, Math.max(...ys)) - t });
    }
  }
  return out;
}
