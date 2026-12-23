// Make any file smaller, by feel or to a size limit.
import { h, fill, size, base, explain, isAbort, zipFiles } from '../util.js';
import { dropper, choices, working, results, fileRow, head } from '../ui.js';
import { decode, encode, encodeUnder, resize, hasAlpha } from '../image.js';
import { shrinkPdf, shrinkOffice } from '../pdf.js';
import { probe, shrinkVideo, shrinkAudio, convertMedia } from '../media.js';

const HOW = {
  image: 'Pictures are saved again as JPG or WebP. Hidden details such as location are removed.',
  pdf: 'Pictures inside the PDF are made smaller. Text stays sharp and selectable.',
  video: 'Videos are saved again as MP4. Long ones can take a while.',
  audio: 'Sound is saved again as MP3.',
  office: 'Pictures inside the document are made smaller. The text and layout do not change.',
  other: 'Other files are packed into a ZIP. Nothing inside changes, so the saving depends on the file.',
};
export default function () {
  let items = [], mode = 'level', level = 1, amount = 2, unit = 1e6, flat = false;
  const panel = h('div', { class: 'panel stack' }), out = h('div', { class: 'out' });
  const target = () => (mode === 'target' ? amount * unit : 0);

  const receive = found => { items.push(...found); out.replaceChildren(); draw(); };
  function draw() {
    if (!items.length) return panel.replaceChildren(dropper({ title: 'Drop files to make smaller', hint: 'Pictures, PDFs, videos, sound, Word, PowerPoint, or anything else', multiple: true, onfiles: receive }));
    const kinds = [...new Set(items.map(i => i.kind))];
    const go = h('button', { type: 'button', class: 'btn big', id: 'compress-go', onclick: run });
    const check = () => { const t = target(); go.disabled = mode === 'target' && !(t >= 1000); go.textContent = mode === 'target' && t >= 1000 ? `Get ${items.length > 1 ? 'each file' : 'it'} under ${size(t)}` : `Make ${items.length > 1 ? `${items.length} files` : 'it'} smaller`; };
    const num = h('input', { type: 'number', id: 'target-size', min: 1, step: 'any', inputMode: 'decimal', value: amount, oninput() { amount = +num.value; check(); } });
    const u = h('select', { id: 'target-unit', 'aria-label': 'Unit', onchange() { unit = +u.value; check(); } }, h('option', { value: 1e3, selected: unit === 1e3 }, 'KB'), h('option', { value: 1e6, selected: unit === 1e6 }, 'MB'));
    const quick = (label, a, b) => h('button', { type: 'button', class: 'chip', onclick() { amount = a; unit = b; num.value = a; u.value = b; check(); } }, label);
    fill(panel,
      h('ul', { class: 'files' }, items.map(i => fileRow(i, () => { items = items.filter(x => x !== i); draw(); }))),
      dropper({ title: 'Add more', multiple: true, small: true, onfiles: receive }),
      choices({ name: 'how', legend: 'How small?', value: mode === 'target' ? 'target' : level, options: [{ value: 0, label: 'A little', note: 'Looks the same' }, { value: 1, label: 'Balanced', note: 'Good for sharing' }, { value: 2, label: 'Smallest', note: 'Some quality is lost' }, { value: 'target', label: 'Under a size limit', note: 'For forms and email' }], onpick: v => { if (v === 'target') mode = 'target'; else { mode = 'level'; level = +v; } draw(); (mode === 'target' ? panel.querySelector('#target-size') : panel.querySelector('.choices input:checked'))?.focus(); } }),
      mode === 'target' && h('div', { class: 'limit' }, h('div', { class: 'field' }, h('label', { htmlFor: 'target-size' }, items.length > 1 ? 'Largest size for each file' : 'Largest size allowed'), h('div', { class: 'pair' }, num, u)), h('div', { class: 'chips', role: 'group', 'aria-label': 'Common limits' }, quick('200 KB', 200, 1e3), quick('500 KB', 500, 1e3), quick('2 MB', 2, 1e6), quick('10 MB', 10, 1e6), quick('20 MB, most email', 20, 1e6))),
      mode === 'target' && kinds.includes('pdf') && h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'flat', checked: flat, onchange: e => (flat = e.target.checked) }), h('span', {}, 'If needed, turn PDF pages into pictures', h('span', { class: 'hint' }, 'Reaches much smaller sizes, but text can no longer be selected or searched.'))),
      h('ul', { class: 'how' }, kinds.map(k => h('li', {}, HOW[k]))),
      h('div', { class: 'actions' }, go));
    check();
  }

  async function run() {
    const todo = [...items], t = target(), rows = [];
    panel.inert = true;
    const ok = await working(out, 'Starting', async cb => {
      for (const [n, it] of todo.entries()) {
        const say = `Shrinking ${it.file.name}` + (todo.length > 1 ? ` (${n + 1} of ${todo.length})` : '');
        cb.say(say);
        const job = { ...cb, onProgress(p, round) { cb.say(say + (round ? `, try ${round + 1} to fit the limit` : '')); cb.onProgress(p); } };
        try {
          if (t && it.file.size <= t) { rows.push({ name: it.file.name, blob: it.file, note: `Already under ${size(t)}, so it was left as it is.` }); continue; }
          const r = await one(it, t, job);
          const row = { before: it.file.size, ...r };
          if (r.blob.size >= it.file.size) Object.assign(row, { name: it.file.name, blob: it.file, before: 0, note: 'This file is already as small as this setting can make it. The original is kept.' });
          else if (t && r.missed) row.note = `${size(r.blob.size)} is the smallest this file can go here, which is over your ${size(t)} limit.` + (r.canFlatten ? ' Tick “turn PDF pages into pictures” to go further.' : it.kind === 'other' ? ' Packing cannot shrink it further.' : it.kind === 'video' ? ' Trim it in Video Converter, or allow a larger size.' : '');
          rows.push(row);
        } catch (e) {
          if (isAbort(e) || cb.signal.aborted) throw e;
          rows.push({ name: it.file.name, error: explain(e) });
        }
      }
      return true;
    });
    panel.inert = false;
    if (ok) out.replaceChildren(results(rows, { zipName: 'smaller-files.zip' }));
  }

  async function one(it, t, cb) {
    const b = base(it.file.name) + '-small';
    if (it.kind === 'image' && it.type === 'gif') return gif(it, t, cb, b);
    if (it.kind === 'image') {
      const c = await decode(it.file, it.type), format = it.type === 'webp' || hasAlpha(c) ? 'webp' : 'jpg', name = `${b}.${format}`;
      const note = format !== it.type ? `Saved as ${format.toUpperCase()}, which takes far less space than ${it.type.toUpperCase()}.` : null;
      if (t) { const r = await encodeUnder(c, format, t); return { name, ...r, note: r.w < c.width ? `Resized from ${c.width} × ${c.height} to ${r.w} × ${r.h} to fit.` : note }; }
      const max = [Infinity, 2560, 1600][level], s = Math.min(1, max / Math.max(c.width, c.height));
      return { name, note, blob: await encode(resize(c, s), format, [0.85, 0.75, 0.6][level]) };
    }
    if (it.kind === 'pdf') {
      const r = await shrinkPdf(it.file, { level, target: t, flat }, cb);
      return { name: b + '.pdf', ...r, note: r.flattened ? 'Pages were turned into pictures to reach this size.' : null };
    }
    if (it.kind === 'office') return { name: `${b}.${it.type}`, ...(await shrinkOffice(it.file, { level, target: t }, cb)) };
    if (it.kind === 'other') { const blob = await zipFiles([{ name: it.file.name, blob: it.file }], 9); return { name: it.file.name + '.zip', blob, missed: t && blob.size > t }; }
    const info = await probe(it.file, cb.onLoad);
    if (it.kind === 'audio' || !info.vcodec) return { name: b + '.mp3', ...(await shrinkAudio(it.file, info, { level, target: t }, cb)) };
    const r = await shrinkVideo(it.file, info, { level, target: t }, cb);
    return { name: b + '.mp4', ...r, note: r.short && r.short < Math.min(info.width, info.height) ? `Picture reduced to ${r.short}p to stay clear at this size.` : null };
  }
  async function gif(it, t, cb, b) {
    const info = await probe(it.file, cb.onLoad), short = Math.min(info.width, info.height);
    let blob;
    for (const s of t ? [1, 0.8, 0.6, 0.45, 0.3, 0.2] : [[1, 0.8, 0.6][level]]) {
      blob = await convertMedia(it.file, info, { format: 'gif', vcodec: 'gif', short: Math.round(short * s), fps: Math.min(info.fps || 10, s > 0.7 ? 15 : 10), quality: t ? (s > 0.7 ? 1 : 2) : level }, cb);
      if (!t || blob.size <= t) return { name: b + '.gif', blob };
    }
    return { name: b + '.gif', blob, missed: true };
  }
  draw();
  return { el: h('div', { class: 'tool' }, head('File Compressor', 'Shrink a file for email or an upload form. Your original is never changed.'), panel, out), receive };
}
