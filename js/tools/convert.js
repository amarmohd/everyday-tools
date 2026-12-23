// Anything to anything: groups files by kind and offers the formats that kind can become.
import { h, base, clock, explain, isAbort, kindCount, toast, plural } from '../util.js';
import { dropper, choices, working, results, fileRow, head, problem, icon } from '../ui.js';
import { decode, encode } from '../image.js';
import { openPdf, drawPage, pdfText, combine } from '../pdf.js';
import { probe, convertMedia, convertAudio, stillFrame, videoCodecs, audioCodecs, CONTAINERS } from '../media.js';
import { open } from '../main.js';

const F = (value, note, label) => ({ value, label: label || value.toUpperCase(), note });
const FORMATS = {
  image: [F('jpg', 'Opens anywhere'), F('png', 'Sharp, keeps see-through areas'), F('webp', 'Small, for websites'), F('pdf', 'One page per picture'), F('gif', 'Up to 256 colours'), F('tiff', 'For print shops'), F('bmp', 'For old software'), F('ico', 'Website or app icon')],
  pdf: [F('jpg', 'One picture per page'), F('png', 'Sharper, larger files'), F('webp', 'Small, for websites'), F('txt', 'Just the words', 'Text')],
  video: [F('mp4', 'Plays anywhere'), F('webm', 'For websites'), F('mov', 'For Apple software'), F('mkv', 'For media players'), F('avi', 'For old devices'), F('gif', 'Short, silent loop'), F('mp3', 'Just the sound'), F('wav', 'Sound, uncompressed'), F('jpg', 'The first frame', 'JPG still')],
  audio: [F('mp3', 'Plays anywhere'), F('m4a', 'Smaller at same quality'), F('wav', 'Uncompressed'), F('flac', 'Lossless, smaller than WAV'), F('ogg', 'Open format'), F('opus', 'Smallest, good for speech')],
};
const FIRST = { image: ['jpg', 'png'], pdf: ['jpg'], video: ['mp4', 'webm'], audio: ['mp3', 'wav'] };

export default function () {
  let items = [], pick = {}, quality = { pdf: 150 };
  const list = h('div', { class: 'panel stack' }), out = h('div', { class: 'out' });
  const supported = i => i.kind in FORMATS;

  let noOpus = false;
  async function receive(found) {
    if (found.some(i => i.kind === 'audio')) noOpus = !(await audioCodecs('webm')).includes('opus');
    const bad = found.filter(i => !supported(i));
    if (bad.length) toast(bad.length === 1 ? `“${bad[0].file.name}” is not a picture, PDF, video or sound file, so it was left out.` : `${bad.length} files were left out: only pictures, PDFs, videos and sound can be converted.`);
    items = [...items, ...found.filter(supported)];
    out.replaceChildren();
    draw();
  }
  function draw() {
    if (!items.length) return list.replaceChildren(dropper({ title: 'Drop files to convert', hint: 'Pictures (also HEIC from iPhone), PDFs, videos and sound', multiple: true, onfiles: receive }));
    const groups = Object.keys(FORMATS).map(k => [k, items.filter(i => i.kind === k)]).filter(g => g[1].length);
    list.replaceChildren(...groups.map(([kind, g]) => {
      const same = g.every(i => i.type === g[0].type) ? g[0].type : null;
      const opts = FORMATS[kind].filter(f => f.value !== same && !(noOpus && f.value === 'opus'));
      if (!opts.some(o => o.value === pick[kind])) pick[kind] = FIRST[kind].find(f => f !== same);
      return h('section', { class: 'group' },
        h('ul', { class: 'files' }, g.map(i => fileRow(i, () => { items = items.filter(x => x !== i); draw(); }))),
        choices({ name: 'to-' + kind, legend: `Turn ${g.length === 1 ? 'this ' + kindCount(1, kind).slice(2) : 'these ' + kindCount(g.length, kind)} into`, options: opts, value: pick[kind], onpick: v => { pick[kind] = v; draw(); } }),
        kind === 'pdf' && pick.pdf !== 'txt' && choices({ name: 'dpi', legend: 'Sharpness', cls: 'row', value: quality.pdf, options: [{ value: 96, label: 'Screen' }, { value: 150, label: 'Standard' }, { value: 300, label: 'Print' }], onpick: v => (quality.pdf = +v) }),
        kind === 'image' && pick.image === 'pdf' && g.length > 1 && h('p', { class: 'tip' }, 'Want them all in one PDF? ', h('button', { type: 'button', class: 'link', onclick: () => open('combine', g) }, 'Open Image to PDF')),
        kind === 'video' && h('p', { class: 'tip' }, 'Need a certain codec, frame rate or a trim? ', h('button', { type: 'button', class: 'link', onclick: () => open('video', [g[0]]) }, 'Open Video Converter')));
    }), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn big', id: 'convert-go', onclick: go }, items.length === 1 ? `Convert to ${label(items[0])}` : `Convert ${items.length} files`), adder()));
  }
  const label = i => FORMATS[i.kind].find(f => f.value === pick[i.kind]).label;
  const adder = () => dropper({ title: 'Add more', multiple: true, small: true, onfiles: receive });

  async function go() {
    const todo = [...items], rows = [];
    list.inert = true;
    const ok = await working(out, 'Starting', async cb => {
      for (const [n, it] of todo.entries()) {
        const say = `Converting ${it.file.name}` + (todo.length > 1 ? ` (${n + 1} of ${todo.length})` : '');
        cb.say(say);
        const job = { ...cb, onProgress: p => { cb.say(say); cb.onProgress(p); } };
        try { rows.push(...(await one(it, pick[it.kind], job))); } catch (e) {
          if (isAbort(e) || cb.signal.aborted) throw e;
          rows.push({ name: it.file.name, error: explain(e) });
        }
      }
      return true;
    });
    list.inert = false;
    if (ok) out.replaceChildren(results(rows, { zipName: 'converted.zip' }));
  }

  async function one(it, to, cb) {
    const name = base(it.file.name) + '.' + to, stop = () => { if (cb.signal.aborted) throw new DOMException('', 'AbortError'); };
    if (it.kind === 'image') {
      if (to === 'pdf') return [{ name, blob: await combine([{ ...it, open: () => decode(it.file, it.type) }], { paper: 'fit', margin: 0 }) }];
      return [{ name, blob: await encode(await decode(it.file, it.type), to, 0.92), note: it.type === 'gif' && 'Shows the first frame if the GIF was animated.' }];
    }
    if (it.kind === 'pdf') {
      if (to === 'txt') return [{ name, blob: await pdfText(it.file) }];
      const doc = await openPdf(it.file), rows = [];
      for (let p = 1; p <= doc.numPages; p++) {
        stop();
        const { canvas } = await drawPage(doc, p, quality.pdf);
        rows.push({ name: doc.numPages === 1 ? name : `${base(it.file.name)}-page-${String(p).padStart(String(doc.numPages).length, '0')}.${to}`, blob: await encode(canvas, to, 0.9) });
        canvas.width = 0;
        cb.onProgress(p / doc.numPages);
      }
      doc.destroy();
      return rows;
    }
    const info = await probe(it.file, cb.onLoad);
    stop();
    if (to === 'jpg') return [{ name, blob: await stillFrame(it.file, 0, cb.onLoad) }];
    if (it.kind === 'audio' || to === 'mp3' || to === 'wav') return [{ name, blob: await convertAudio(it.file, info, { format: to, abitrate: to === 'opus' ? 96000 : 192000 }, cb) }];
    const c = CONTAINERS[to], gif = to === 'gif';
    const note = gif && info.duration > 15 ? 'GIF holds the first 15 seconds. Use Video Converter to pick another part.' : null;
    return [{ name, note, blob: await convertMedia(it.file, info, { format: to, vcodec: (await videoCodecs(to))[0], acodec: (await audioCodecs(to))[0], quality: gif ? 1 : 0, abitrate: 160000, ...(gif ? { short: 360, fps: 12, length: 15 } : {}) }, cb) }];
  }
  draw();
  return { el: h('div', { class: 'tool' }, head('File Converter', 'Drop files in and choose what they should become. Only formats that work for your file are shown.'), h('p', { class: 'safe' }, h('span', { class: 'ico' }, icon('lock')), h('span', {}, 'Your files are safe: they stay on your computer and are never uploaded.')), list, out), receive };
}
