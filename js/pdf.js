// PDF: draw pages, pull out text, combine files, make smaller. Also shrinks the
// pictures inside Office files, which work the same way.
import { url, friendly, aborted, ext } from './util.js';
import { canvas, encode, hasAlpha } from './image.js';

let pj;
const pdfjs = () => (pj ||= (async () => {
  const m = await import('../vendor/pdfjs/pdf.min.js');
  const js = await (await fetch(url('vendor/pdfjs/pdf.worker.min.js'))).blob();
  m.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(new Blob([js], { type: 'text/javascript' })), { type: 'module' });
  return m;
})());
export const lib = () => import('../vendor/pdf-lib.esm.min.js');

// Fonts and character tables that some PDFs rely on, packed in one file and fetched only when asked for.
let pack;
async function piece(name) {
  const all = await (pack ||= fetch(url('vendor/pdfjs/data.json')).then(r => r.json()));
  if (!all[name]) throw new Error('missing ' + name);
  return Uint8Array.from(atob(all[name]), c => c.charCodeAt(0));
}
class Maps { async fetch({ name }) { return { cMapData: await piece(name + '.bcmap'), isCompressed: true }; } }
class Fonts { fetch({ filename }) { return piece(filename); } }

export async function openPdf(file) {
  const m = await pdfjs();
  return m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWorkerFetch: false, cMapUrl: 'x', standardFontDataUrl: 'x', CMapReaderFactory: Maps, StandardFontDataFactory: Fonts }).promise;
}
export async function drawPage(doc, n, dpi) {
  const page = await doc.getPage(n), at = page.getViewport({ scale: 1 });
  const s = Math.min(dpi / 72, Math.sqrt(40e6 / (at.width * at.height))), vp = page.getViewport({ scale: s });
  const c = canvas(vp.width, vp.height), x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: vp }).promise;
  page.cleanup();
  return { canvas: c, width: at.width, height: at.height };
}
export async function pdfText(file) {
  const doc = await openPdf(file), out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const t = await (await doc.getPage(i)).getTextContent();
    out.push(t.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join(''));
  }
  doc.destroy();
  if (!out.join('').trim()) throw friendly('This PDF holds pictures of pages, not text, so there is no text to save. Convert it to JPG instead.');
  return new Blob([out.join('\n\n')], { type: 'text/plain' });
}

export const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
/** items: [{file, kind, type, canvas?, turn}] → one PDF. paper: 'fit' | 'a4' | 'letter'; margin in points. */
export async function combine(items, { paper, margin }, onProgress) {
  const { PDFDocument, degrees } = await lib(), out = await PDFDocument.create();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    onProgress?.(i / items.length, i);
    if (it.kind === 'pdf') {
      let src;
      try { src = await PDFDocument.load(await it.file.arrayBuffer()); } catch (e) {
        throw friendly(/encrypt/i.test(e.message) ? `“${it.file.name}” is locked with a password. Unlock it or remove it from the list.` : `“${it.file.name}” could not be read as a PDF. Remove it from the list to continue.`);
      }
      for (const p of await out.copyPages(src, src.getPageIndices())) {
        if (it.turn) p.setRotation(degrees((p.getRotation().angle + it.turn) % 360));
        out.addPage(p);
      }
      continue;
    }
    const c = await it.open();
    const img = hasAlpha(c) ? await out.embedPng(await (await encode(c, 'png')).arrayBuffer()) : await out.embedJpg(await (await encode(c, 'jpg', 0.9)).arrayBuffer());
    // Without a paper size, the page takes the picture's shape at a normal page's scale.
    let pw, ph;
    if (paper === 'fit') { const s = 842 / Math.max(img.width, img.height); pw = img.width * s + margin * 2; ph = img.height * s + margin * 2; } else {
      [pw, ph] = PAPER[paper];
      if (img.width > img.height) [pw, ph] = [ph, pw];
    }
    const s = Math.min((pw - margin * 2) / img.width, (ph - margin * 2) / img.height), w = img.width * s, hh = img.height * s;
    out.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
  }
  onProgress?.(1);
  return new Blob([await out.save()], { type: 'application/pdf' });
}

// ---------- Making things smaller
const LEVELS = [{ q: 0.82, max: 2400 }, { q: 0.68, max: 1700 }, { q: 0.55, max: 1200 }, { q: 0.42, max: 900 }, { q: 0.32, max: 650 }];

async function shrinkBitmap(src, w, hh, { q, max }, format = 'jpg') {
  const s = Math.min(1, max / Math.max(w, hh)), c = canvas(w * s, hh * s), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return { bytes: new Uint8Array(await (await encode(c, format, q)).arrayBuffer()), w: c.width, h: c.height };
}

function unAscii85(d) {
  const o = [], g = [];
  const flush = () => { const n = g.length; while (g.length < 5) g.push(84); let v = 0; for (const x of g) v = v * 85 + x; for (let i = 0; i < n - 1; i++) o.push(Math.floor(v / 256 ** (3 - i)) & 255); g.length = 0; };
  for (const c of d) {
    if (c === 126) break;
    if (c === 122 && !g.length) o.push(0, 0, 0, 0); else if (c > 32 && c < 118) { g.push(c - 33); if (g.length === 5) flush(); }
  }
  if (g.length) flush();
  return Uint8Array.from(o);
}
function unpredict(d, w, n) { // Undo PNG row filters used inside PDF image streams.
  const row = w * n, hh = Math.floor(d.length / (row + 1)), o = new Uint8Array(row * hh);
  for (let y = 0; y < hh; y++) {
    const f = d[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const a = i >= n ? o[y * row + i - n] : 0, b = y ? o[(y - 1) * row + i] : 0, c = y && i >= n ? o[(y - 1) * row + i - n] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const t = a + b - c, pa = Math.abs(t - a), pb = Math.abs(t - b), pc = Math.abs(t - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      o[y * row + i] = d[y * (row + 1) + 1 + i] + p;
    }
  }
  return o;
}

async function repack(bytes, level, check) {
  const L = await lib(), { PDFName: N, PDFNumber, PDFRawStream, PDFArray, PDFDict } = L;
  const { unzlibSync } = await import('../vendor/fflate.js');
  const doc = await L.PDFDocument.load(bytes), cx = doc.context, get = (d, k) => cx.lookup(d.get(N.of(k)));
  // Transparency masks must stay grey-scale, so they are left alone.
  const masks = new Set();
  for (const [, o] of cx.enumerateIndirectObjects()) if (o instanceof PDFRawStream) { const m = o.dict.get(N.of('SMask')); if (m) masks.add(String(m)); }
  for (const [ref, o] of cx.enumerateIndirectObjects()) {
    check?.();
    if (masks.has(String(ref))) continue;
    if (!(o instanceof PDFRawStream) || String(get(o.dict, 'Subtype')) !== '/Image' || o.contents.length < 12000) continue;
    const D = o.dict;
    if (D.has(N.of('Decode')) || D.has(N.of('Mask')) || String(get(D, 'ImageMask')) === 'true') continue;
    let f = get(D, 'Filter'), raw = o.contents;
    if (f instanceof PDFArray) { // Peel off outer wrappers such as ASCII85 until the picture data itself.
      const chain = f.asArray().map(x => String(cx.lookup(x)));
      try {
        while (chain.length > 1) { const w = chain.shift(); if (w === '/ASCII85Decode') raw = unAscii85(raw); else if (w === '/FlateDecode') raw = unzlibSync(raw); else break; }
      } catch { continue; }
      if (chain.length !== 1) continue;
      f = chain[0];
    }
    let cs = get(D, 'ColorSpace'), n = { '/DeviceRGB': 3, '/CalRGB': 3, '/DeviceGray': 1 }[String(cs)];
    if (cs instanceof PDFArray && String(cs.get(0)) === '/ICCBased') n = Number(String(get(cx.lookup(cs.get(1)).dict, 'N')));
    if (n !== 3 && n !== 1) continue; // Print colours and palettes stay untouched.
    const w = Number(String(get(D, 'Width'))), hh = Number(String(get(D, 'Height')));
    try {
      let r;
      if (String(f) === '/DCTDecode') {
        const b = await createImageBitmap(new Blob([raw], { type: 'image/jpeg' }), { imageOrientation: 'none' });
        r = await shrinkBitmap(b, b.width, b.height, level);
        b.close();
      } else if (String(f) === '/FlateDecode' && String(get(D, 'BitsPerComponent')) === '8') {
        let d = unzlibSync(raw);
        let p = get(D, 'DecodeParms');
        if (p instanceof PDFArray) p = cx.lookup(p.get(p.size() - 1));
        const pred = p instanceof PDFDict ? Number(String(get(p, 'Predictor') || 1)) : 1;
        if (pred >= 10) d = unpredict(d, w, n); else if (pred !== 1) continue;
        if (d.length < w * hh * n) continue;
        const c = canvas(w, hh), x = c.getContext('2d'), im = x.createImageData(w, hh);
        for (let i = 0, j = 0; j < im.data.length; j += 4, i += n) { im.data[j] = d[i]; im.data[j + 1] = d[i + (n > 1 ? 1 : 0)]; im.data[j + 2] = d[i + (n > 1 ? 2 : 0)]; im.data[j + 3] = 255; }
        x.putImageData(im, 0, 0);
        r = await shrinkBitmap(c, w, hh, level);
      } else continue;
      if (r.bytes.length > o.contents.length * 0.92) continue;
      const nd = D.clone(cx);
      nd.set(N.of('Filter'), N.of('DCTDecode')); nd.delete(N.of('DecodeParms'));
      nd.set(N.of('ColorSpace'), N.of('DeviceRGB')); nd.set(N.of('BitsPerComponent'), PDFNumber.of(8));
      nd.set(N.of('Width'), PDFNumber.of(r.w)); nd.set(N.of('Height'), PDFNumber.of(r.h)); nd.set(N.of('Length'), PDFNumber.of(r.bytes.length));
      cx.assign(ref, PDFRawStream.of(nd, r.bytes));
    } catch (e) { if (e?.name === 'AbortError') throw e; /* leave this picture as it was */ }
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

async function flatten(file, { dpi, q }, check, onProgress) {
  const { PDFDocument } = await lib(), src = await openPdf(file), out = await PDFDocument.create();
  for (let i = 1; i <= src.numPages; i++) {
    check?.();
    const p = await drawPage(src, i, dpi);
    const img = await out.embedJpg(await (await encode(p.canvas, 'jpg', q)).arrayBuffer());
    out.addPage([p.width, p.height]).drawImage(img, { x: 0, y: 0, width: p.width, height: p.height });
    onProgress?.(i / src.numPages);
  }
  src.destroy();
  return new Blob([await out.save()], { type: 'application/pdf' });
}

const smallest = (a, b) => (!a || b.size < a.size ? b : a);
const stopper = signal => () => { if (signal?.aborted) throw aborted(); };

export async function shrinkPdf(file, { level, target, flat }, { onProgress, signal } = {}) {
  const bytes = await file.arrayBuffer(), check = stopper(signal);
  let best;
  for (const i of target ? [0, 1, 2, 3, 4] : [level]) {
    best = smallest(best, await repack(bytes, LEVELS[i], check));
    onProgress?.((i + 1) / (flat ? 10 : 5));
    if (target && best.size <= target) return { blob: best };
  }
  if (!target) return { blob: best };
  if (flat) for (const s of [{ dpi: 150, q: 0.6 }, { dpi: 110, q: 0.5 }, { dpi: 85, q: 0.42 }, { dpi: 65, q: 0.35 }]) {
    const b = await flatten(file, s, check, onProgress);
    if (b.size <= target) return { blob: b, flattened: true };
    if (b.size < best.size) best = b;
  }
  return { blob: best, missed: true, canFlatten: !flat };
}

/** Word, PowerPoint, Excel, OpenDocument, EPUB: zip files whose bulk is pictures. */
export async function shrinkOffice(file, { level, target }, { onProgress, signal } = {}) {
  const { unzip, zip } = await import('../vendor/fflate.js'), check = stopper(signal);
  const src = await new Promise(async (ok, no) => unzip(new Uint8Array(await file.arrayBuffer()), (e, d) => (e ? no(e) : ok(d))));
  let best;
  for (const i of target ? [0, 1, 2, 3, 4] : [level]) {
    const out = {};
    for (const [name, data] of Object.entries(src)) {
      check();
      const e = ext(name);
      let d = data;
      if (/^(jpe?g|png)$/.test(e) && data.length > 12000) {
        try {
          const b = await createImageBitmap(new Blob([data]));
          const r = await shrinkBitmap(b, b.width, b.height, LEVELS[i], e === 'png' ? 'png' : 'jpg');
          if (r.bytes.length < data.length) d = r.bytes;
        } catch { /* keep the picture */ }
      }
      out[name] = [d, { level: name === 'mimetype' ? 0 : 9 }];
    }
    const z = await new Promise((ok, no) => zip(out, (e, d) => (e ? no(e) : ok(d))));
    best = smallest(best, new Blob([z], { type: file.type }));
    onProgress?.((i + 1) / 5);
    if (target && best.size <= target) return { blob: best };
  }
  return { blob: best, missed: !!target };
}
