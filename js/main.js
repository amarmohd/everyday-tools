// Routing, the home page, the side panel, light and dark, and handing files from one tool to another.
import { h, inspect, kindCount, KIND_NAME, size } from './util.js';
import { dropper, icon, iconBtn, problem } from './ui.js';
import { ART, SCENE } from './art.js';

const ALL = ['image', 'pdf', 'video', 'audio', 'office', 'other'];
export const TOOLS = [
  { id: 'convert', name: 'File Converter', does: 'Change a file to another format', takes: ['image', 'pdf', 'video', 'audio'] },
  { id: 'combine', name: 'Image to PDF', does: 'Put pictures and PDFs in one file', takes: ['image', 'pdf'] },
  { id: 'pdf', name: 'PDF Editor', does: 'Arrange, fill in, sign, hide details', takes: ['pdf'], one: true },
  { id: 'edit', name: 'Image Editor', does: 'Crop, retouch, add text', takes: ['image'], one: true },
  { id: 'compress', name: 'File Compressor', does: 'Shrink to any size limit', takes: ALL },
  { id: 'video', name: 'Video Converter', does: 'Format, sound and trim', takes: ['video'], one: true },
  { id: 'qr', name: 'QR Code Maker', does: 'For a link, Wi-Fi or contact', takes: [] },
];
const PAGES = [...TOOLS, { id: 'how', name: 'How it works' }, { id: 'suggest', name: 'Suggest a tool' }];
const views = {};
const mark = () => h('span', { class: 'mark', 'aria-hidden': 'true' }, 'EZ');
document.querySelectorAll('.brand').forEach(b => b.prepend(mark()));
const main = document.getElementById('main'), nav = document.getElementById('nav');
const entry = (id, art, name) => h('a', { href: '#' + id, title: name }, art, h('span', { class: 'label' }, name));
export const drawing = id => { const s = h('span', { class: 'ico' }); s.innerHTML = ART[id]; return s; };
nav.append(entry('home', h('span', { class: 'ico' }, icon('plus')), 'Start with a file'), ...TOOLS.map(t => entry(t.id, drawing(t.id), t.name)), entry('how', h('span', { class: 'ico' }, icon('play')), 'How it works'), entry('suggest', h('span', { class: 'ico' }, icon('idea')), 'Suggest a tool'));

// ---------- Remembered in this browser only
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: it lasts until reload */ } };

// ---------- Light and dark. Follows the system until someone chooses.
const root = document.documentElement, dimmer = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (root.dataset.mode || root.dataset.theme || (dimmer.matches ? 'dark' : 'light')) === 'dark';
const modeButtons = [];
function modeButton() {
  const b = h('button', { type: 'button', class: 'mode', onclick() { root.dataset.mode = isDark() ? 'light' : 'dark'; remember('mode', root.dataset.mode); paintMode(); } });
  modeButtons.push(b);
  return b;
}
function paintMode() {
  const to = isDark() ? 'Light mode' : 'Dark mode';
  for (const b of modeButtons) { b.replaceChildren(h('span', { class: 'ico' }, icon(isDark() ? 'sun' : 'moon')), h('span', { class: 'label' }, to)); b.title = to; }
}
dimmer.addEventListener('change', paintMode);
new MutationObserver(paintMode).observe(root, { attributeFilter: ['data-theme'] });

// ---------- Side panel: full, or icons only; a drawer on small screens
const side = document.getElementById('side'), body = document.body, small = matchMedia('(max-width: 719px)');
const fold = iconBtn('panel', 'Collapse side panel', () => { if (small.matches) return drawer(false); setRail(!('rail' in body.dataset)); remember('rail', 'rail' in body.dataset ? '1' : '0'); });
const menu = iconBtn('menu', 'Open side panel', () => drawer(true), { 'aria-expanded': 'false', 'aria-controls': 'side' });
function setRail(on) {
  body.toggleAttribute('data-rail', on);
  const t = small.matches ? 'Close side panel' : on ? 'Expand side panel' : 'Collapse side panel';
  fold.title = t; fold.setAttribute('aria-label', t);
  if (!small.matches) fold.setAttribute('aria-expanded', String(!on));
}
function drawer(on, focus = true) {
  body.classList.toggle('drawer', on);
  side.inert = small.matches && !on;
  document.querySelector('.page').inert = on;
  menu.setAttribute('aria-expanded', String(on));
  if (focus) (on ? fold : menu).focus();
}
function fitPanel() { const r = recall('rail'); drawer(false, false); setRail(!small.matches && (r ? r === '1' : innerWidth < 1000)); }
small.addEventListener('change', fitPanel);
document.querySelector('.side-top').append(fold);
document.getElementById('bar').prepend(menu);
document.getElementById('side-foot').append(modeButton());
document.getElementById('scrim').addEventListener('click', () => drawer(false));
addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('drawer')) drawer(false); });
nav.addEventListener('click', e => { if (e.target.closest('a') && body.classList.contains('drawer')) drawer(false, false); });
fitPanel();

let pending = null;
/** Opens a tool with files already in it. */
export function open(id, items) {
  pending = items;
  if (location.hash === '#' + id) show(); else location.hash = id;
}

function home() {
  let items = [];
  const list = h('ul', { class: 'picks' }), tray = h('div', { class: 'tray' });
  const fits = t => items.length && items.every(i => t.takes.includes(i.kind)) && (!t.one || items.length === 1);
  function draw() {
    list.replaceChildren(...TOOLS.map(t => {
      const on = !items.length || fits(t), scene = h('div', { class: 'scene' }), inner = [scene, drawing(t.id), h('strong', {}, t.name), h('span', { class: 'does' }, on ? t.does : why(t))];
      scene.innerHTML = SCENE[t.id];
      return h('li', {}, on ? h('a', { href: '#' + t.id, class: 'pick', onclick(e) { if (items.length) { e.preventDefault(); const go = items; items = []; draw(); open(t.id, go); } } }, inner) : h('div', { class: 'pick off' }, inner));
    }));
    if (!items.length) return tray.replaceChildren(dropper({ title: 'Drop a file here', hint: 'Picture, PDF, video, sound or document', multiple: true, onfiles: got }));
    const kinds = [...new Set(items.map(i => i.kind))];
    tray.replaceChildren(h('div', { class: 'held', role: 'status' }, h('div', {},
      h('p', { class: 'drop-title' }, items.length === 1 ? items[0].file.name : kinds.map(k => kindCount(items.filter(i => i.kind === k).length, k)).join(' and ')),
      h('p', { class: 'hint' }, `${items.length === 1 ? (items[0].kind === 'pdf' ? 'PDF' : items[0].type.toUpperCase() + ' ' + KIND_NAME[items[0].kind][0]) + ', ' : ''}${size(items.reduce((s, i) => s + i.file.size, 0))}. Choose what to do with ${items.length === 1 ? 'it' : 'them'}.`)),
      iconBtn('x', 'Remove', () => { items = []; draw(); })));
  }
  const why = t => (t.id === 'qr' ? 'Does not need a file' : items.length > 1 && items.every(i => t.takes.includes(i.kind)) ? 'Takes one file at a time' : t.id === 'edit' ? 'For pictures' : t.id === 'pdf' ? 'For PDFs' : t.id === 'video' ? 'For videos' : t.id === 'combine' ? 'For pictures and PDFs' : 'Not for this kind of file');
  const got = found => { items = found; draw(); };
  draw();
  const mode = modeButton();
  paintMode();
  return { el: h('div', { class: 'home' },
    h('div', { class: 'home-top' }, h('span', { class: 'brand' }, mark(), 'EZTools'), h('div', {}, h('a', { href: '#how', class: 'top-link' }, 'How it works'), h('a', { href: '#suggest', class: 'top-link' }, 'Suggest a tool'), mode)),
    h('div', { class: 'start' }, h('h1', {}, 'Any file, fixed', h('br'), 'in a few clicks'),
      h('p', { class: 'lead' }, 'Convert, combine, edit or shrink it right here.', h('br'), 'Your files never leave this computer.'), tray, list,
      h('p', { class: 'private' }, h('span', {}, 'Nothing is uploaded, and there is no account to make.'), h('a', { href: '#how', class: 'low' }, 'How it works'), h('a', { href: '#suggest', class: 'low' }, 'Suggest a tool'), h('a', { href: 'licences.html' }, 'Licences')))), receive: got };
}

async function show() {
  const id = PAGES.some(t => t.id === location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  const files = pending;
  pending = null;
  if (!views[id]) {
    try { views[id] = id === 'home' ? home() : await (await import(`./tools/${id}.js`)).default(); } catch (e) {
      console.error(e);
      return main.replaceChildren(problem('This page did not load. Check your connection, then reload the page.'));
    }
  }
  main.querySelectorAll('video').forEach(v => v.pause());
  main.replaceChildren(views[id].el);
  document.body.dataset.view = id;
  document.title = id === 'home' ? 'EZTools' : `${PAGES.find(t => t.id === id).name} | EZTools`;
  for (const a of nav.children) a.hash === '#' + id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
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
paintMode();
show();
