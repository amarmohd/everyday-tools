// Several pictures (and PDFs) into one PDF, in the order you choose.
import { h, fill, toast, kindCount } from '../util.js';
import { dropper, choices, working, results, iconBtn, head } from '../ui.js';
import { decode, canvas } from '../image.js';
import { combine, openPdf, drawPage } from '../pdf.js';
import { open } from '../main.js';

export default function () {
  let items = [], opt = { paper: 'a4', margin: 28 }, dragId = null, name = 'combined';
  const panel = h('div', { class: 'panel stack' }), out = h('div', { class: 'out' }), live = h('p', { class: 'sr', 'aria-live': 'polite' });

  async function receive(found) {
    const good = found.filter(i => i.kind === 'image' || i.kind === 'pdf');
    if (good.length < found.length) toast('Only pictures and PDFs can go in. The other files were left out.');
    items.push(...good.map(i => ({ ...i, turn: 0, open: () => load(i.id) })));
    out.replaceChildren();
    draw();
    for (const g of good) { await thumb(items.find(i => i.id === g.id)); draw(); }
  }
  async function load(id) {
    const it = items.find(i => i.id === id), c = await decode(it.file, it.type);
    if (!it.turn) return c;
    const side = it.turn % 180, r = canvas(side ? c.height : c.width, side ? c.width : c.height), x = r.getContext('2d');
    x.translate(r.width / 2, r.height / 2); x.rotate((it.turn * Math.PI) / 180); x.drawImage(c, -c.width / 2, -c.height / 2);
    return r;
  }
  async function thumb(it) {
    if (!it) return;
    try {
      let c;
      if (it.kind === 'pdf') { const d = await openPdf(it.file); it.pages = d.numPages; c = (await drawPage(d, 1, 40)).canvas; d.destroy(); } else c = await decode(it.file, it.type);
      const s = Math.min(1, 320 / Math.max(c.width, c.height)), t = canvas(c.width * s, c.height * s);
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      it.thumb = t.toDataURL('image/jpeg', 0.8);
    } catch { it.bad = true; }
  }
  function move(from, to) {
    if (to < 0 || to >= items.length) return;
    const [it] = items.splice(from, 1);
    items.splice(to, 0, it);
    draw();
    live.textContent = `${it.file.name} is now number ${to + 1} of ${items.length}`;
  }
  function draw() {
    if (!items.length) return panel.replaceChildren(dropper({ title: 'Drop pictures to combine', hint: 'Add as many as you like. PDFs can be mixed in too.', multiple: true, accept: 'image/*,.heic,.heif,application/pdf', onfiles: receive }));
    const bad = items.some(i => i.bad);
    const card = (it, i) => h('li', { class: it.bad ? 'sheet bad' : 'sheet', draggable: true, 'data-id': it.id,
      ondragstart: e => { dragId = it.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }, ondragend: () => (dragId = null),
      ondragover: e => { if (dragId) { e.preventDefault(); e.currentTarget.classList.add('over'); } }, ondragleave: e => e.currentTarget.classList.remove('over'),
      ondrop: e => { if (dragId) { e.preventDefault(); const from = items.findIndex(x => x.id === dragId); dragId = null; move(from, i); } } },
      h('div', { class: 'thumb' }, it.thumb ? h('img', { src: it.thumb, alt: '', draggable: false, style: `transform:rotate(${it.turn}deg)` }) : h('span', { class: 'hint' }, it.bad ? 'Cannot be read. Remove it.' : 'Loading…'), h('b', {}, String(i + 1))),
      h('span', { class: 'name' }, it.file.name), it.pages > 1 && h('span', { class: 'hint' }, `${it.pages} pages`),
      h('div', { class: 'tools' }, iconBtn('left', `Move ${it.file.name} earlier`, () => move(i, i - 1), { disabled: !i }), iconBtn('right', `Move ${it.file.name} later`, () => move(i, i + 1), { disabled: i === items.length - 1 }), iconBtn('turn', `Turn ${it.file.name}`, () => { it.turn = (it.turn + 90) % 360; draw(); }), iconBtn('x', `Remove ${it.file.name}`, () => { items.splice(i, 1); draw(); })));
    const pics = items.some(i => i.kind === 'image');
    fill(panel,
      h('p', { class: 'tip' }, 'Drag to reorder, or use the arrows.'), h('ol', { class: 'sheets' }, items.map(card)),
      dropper({ title: 'Add more pictures or PDFs', multiple: true, small: true, accept: 'image/*,.heic,.heif,application/pdf', onfiles: receive }),
      pics && h('div', { class: 'cols' },
        choices({ name: 'paper', legend: 'Page size', cls: 'row', value: opt.paper, options: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'fit', label: 'Same shape as picture' }], onpick: v => (opt.paper = v) }),
        choices({ name: 'margin', legend: 'White border', cls: 'row', value: opt.margin, options: [{ value: 0, label: 'None' }, { value: 28, label: 'Narrow' }, { value: 56, label: 'Wide' }], onpick: v => (opt.margin = +v) })),
      h('div', { class: 'field' }, h('label', { htmlFor: 'pdf-name' }, 'File name'), h('input', { type: 'text', id: 'pdf-name', value: name, oninput: e => (name = e.target.value) })),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn big', id: 'combine-go', disabled: bad, onclick: go }, items.length === 1 ? 'Make PDF' : `Combine ${items.length} files into one PDF`)));
  }
  async function go() {
    panel.inert = true;
    const blob = await working(out, 'Making the PDF', cb => combine(items, opt, p => { if (cb.signal.aborted) throw new DOMException('', 'AbortError'); cb.onProgress(p); }));
    panel.inert = false;
    if (!blob) return;
    const file = (name.trim().replace(/[\\/:*?"<>|]/g, '-') || 'combined') + '.pdf';
    out.replaceChildren(results([{ name: file, blob }], { next: blob.size > 5e6 && h('p', { class: 'tip' }, 'Too big to send? ', h('button', { type: 'button', class: 'link', onclick: () => open('compress', [{ id: Date.now(), kind: 'pdf', type: 'pdf', file: new File([blob], file) }]) }, 'Make it smaller')) }));
  }
  draw();
  return { el: h('div', { class: 'tool' }, head('Combine to PDF', 'Turn several pictures into one PDF, in the order you want.'), panel, live, out), receive };
}
