// Routing, the pegboard home page, and handing files from one tool to another.
import { h, inspect, kindCount, KIND_NAME, size } from './util.js';
import { dropper, iconBtn, problem } from './ui.js';
import { ART } from './art.js';

const ALL = ['image', 'pdf', 'video', 'audio', 'office', 'other'];
export const TOOLS = [
  { id: 'convert', name: 'Convert', does: 'Change a file to another format', takes: ['image', 'pdf', 'video', 'audio'] },
  { id: 'combine', name: 'Combine to PDF', does: 'Put pictures and PDFs in one file', takes: ['image', 'pdf'] },
  { id: 'edit', name: 'Edit a picture', does: 'Crop to size, retouch, add text', takes: ['image'] },
  { id: 'compress', name: 'Make smaller', does: 'Shrink any file, or hit a size limit', takes: ALL },
  { id: 'video', name: 'Video settings', does: 'Format, sound, frame rate, trim', takes: ['video'] },
];
const views = {};
const main = document.getElementById('main'), nav = document.getElementById('nav');
nav.append(...TOOLS.map(t => h('a', { href: '#' + t.id }, t.name)));

let pending = null;
/** Opens a tool with files already in it. */
export function open(id, items) {
  pending = items;
  if (location.hash === '#' + id) show(); else location.hash = id;
}

function home() {
  let items = [];
  const board = h('ul', { class: 'board' }), tray = h('div', { class: 'tray' });
  const fits = t => items.length && items.every(i => t.takes.includes(i.kind)) && (t.id !== 'edit' && t.id !== 'video' || items.length === 1);
  function draw() {
    board.replaceChildren(...TOOLS.map(t => {
      const on = !items.length || fits(t);
      const a = h('a', { href: '#' + t.id, class: on ? 'hook' : 'hook off', ...(on ? {} : { 'aria-disabled': 'true', tabIndex: -1 }), onclick(e) { if (!on) return e.preventDefault(); if (items.length) { e.preventDefault(); const go = items; items = []; draw(); open(t.id, go); } } },
        h('span', { class: 'art', innerHTML: ART[t.id] }), h('strong', {}, t.name), h('span', {}, on ? t.does : why(t)));
      return h('li', {}, a);
    }));
    if (!items.length) return tray.replaceChildren(dropper({ title: 'Drop a file here', hint: 'Picture, PDF, video, sound or document. You will see which tools fit it.', multiple: true, onfiles: got }));
    const kinds = [...new Set(items.map(i => i.kind))];
    tray.replaceChildren(h('div', { class: 'held', role: 'status' },
      h('p', { class: 'drop-title' }, items.length === 1 ? items[0].file.name : kinds.map(k => kindCount(items.filter(i => i.kind === k).length, k)).join(' and ')),
      h('p', { class: 'hint' }, `${items.length === 1 ? (items[0].kind === 'pdf' ? 'PDF' : items[0].type.toUpperCase() + ' ' + KIND_NAME[items[0].kind][0]) + ', ' : ''}${size(items.reduce((s, i) => s + i.file.size, 0))}`),
      h('p', {}, 'Pick a tool from the board.'),
      h('button', { type: 'button', class: 'btn quiet', onclick() { items = []; draw(); } }, 'Choose something else')));
  }
  const why = t => (items.length > 1 && items.every(i => t.takes.includes(i.kind)) ? 'Takes one file at a time' : t.id === 'edit' ? 'For pictures' : t.id === 'video' ? 'For videos' : t.id === 'combine' ? 'For pictures and PDFs' : 'Not for this kind of file');
  const got = found => { items = found; draw(); };
  draw();
  return { el: h('div', { class: 'home' }, h('div', { class: 'intro' }, h('h1', {}, 'Everyday tools'), h('p', {}, 'Fix a file in a minute, without sending it anywhere.'), tray), board), receive: got };
}

async function show() {
  const id = TOOLS.some(t => t.id === location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  const files = pending;
  pending = null;
  if (!views[id]) {
    try { views[id] = id === 'home' ? home() : (await import(`./tools/${id}.js`)).default(); } catch (e) {
      console.error(e);
      return main.replaceChildren(problem('This tool did not load. Check your connection, then reload the page.'));
    }
  }
  main.querySelectorAll('video').forEach(v => v.pause());
  main.replaceChildren(views[id].el);
  document.body.dataset.view = id;
  document.title = id === 'home' ? 'Everyday tools' : `${TOOLS.find(t => t.id === id).name} | Everyday tools`;
  for (const a of nav.children) a.toggleAttribute('aria-current', a.hash === '#' + id), a.hash === '#' + id && a.setAttribute('aria-current', 'page');
  if (files) views[id].receive(files);
  scrollTo(0, 0);
}
addEventListener('hashchange', async () => { await show(); main.focus({ preventScroll: true }); });
document.getElementById('skip').addEventListener('click', e => { e.preventDefault(); main.focus(); });

// Files can be dropped anywhere on the page, or pasted.
const current = () => views[document.body.dataset.view];
let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  document.body.classList.remove('dragging');
  if (e.dataTransfer.files.length) current()?.receive(await inspect(e.dataTransfer.files));
});
addEventListener('paste', async e => { if (e.clipboardData?.files.length) current()?.receive(await inspect(e.clipboardData.files)); });
show();
