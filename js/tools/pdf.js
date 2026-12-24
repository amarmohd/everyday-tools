// PDF Editor: pages, filling in and signing, and hiding private details.
import { h, fill, base, toast, explain, plural } from '../util.js';
import { dropper, choices, select, slider, results, iconBtn, head, problem, working, icon } from '../ui.js';
import { decode, encode, canvas } from '../image.js';
import { drawPage } from '../pdf.js';
import { readPdf, build, split, findText, textBox, view, FONT } from '../pdfedit.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TABS = [['pages', 'Pages'], ['sign', 'Fill and sign'], ['hide', 'Hide details']];
const INKS = [{ value: '#111111', label: 'Black' }, { value: '#1b3a8f', label: 'Blue' }];
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, NUMBER = /\+?\(?\d(?:[ ().\-/]{0,2}\d){5,}/g;

export default function () {
  let file, info, st, past = [], tab = 'pages', at = 0, sel = null, thumbs = {}, sizes = [], uid = 0, drawn = 0, find = '', found = '', out = { mode: 'one', parts: '' }, dragId = null;
  const pictures = new Map(), signatures = []; // Signatures last until the page is closed. They are never stored.
  const host = h('div', { class: 'panel stack' }), done = h('div', { class: 'out' }), live = h('p', { class: 'sr', 'aria-live': 'polite' });
  const paper = h('canvas', { class: 'paper', 'aria-hidden': 'true' }), layer = h('div', { class: 'layer' }), sheet = h('div', { class: 'page-view' }, paper, layer), side = h('div', { class: 'settings' }), flip = h('div', { class: 'flip' });

  async function receive(got) {
    const p = got.find(i => i.kind === 'pdf');
    if (!p) return toast('The PDF Editor takes PDFs. To put pictures in a PDF, use Image to PDF.');
    if (got.length > 1) toast('One PDF at a time here. The first one was opened.');
    fill(host, h('p', { class: 'hint', role: 'status' }, 'Opening the PDF…'));
    done.replaceChildren();
    const old = info;
    info = null;
    try { info = await readPdf(p.file); } catch (e) { draw(); return host.prepend(problem(explain(e))); }
    old?.doc.destroy();
    file = p.file; past = []; tab = 'pages'; at = 0; sel = null; thumbs = {}; find = found = ''; out = { mode: 'one', parts: '' };
    st = { pages: Array.from({ length: info.count }, (_, n) => ({ id: 'p' + n, n, turn: 0 })), marks: [], fields: Object.fromEntries(info.fields.map(f => [f.name, f.value])) };
    sizes = [];
    for (let n = 1; n <= info.count; n++) { const g = await info.doc.getPage(n), v = view(g, 0); sizes.push([v.width, v.height]); }
    draw();
    const mine = info;
    for (let n = 0; n < mine.count && info === mine; n++) {
      try { thumbs[n] = (await drawPage(mine.doc, n + 1, 34)).canvas.toDataURL('image/jpeg', 0.8); } catch { thumbs[n] = ''; }
      const img = host.querySelector(`[data-thumb="${n}"]`);
      if (img && thumbs[n]) img.src = thumbs[n];
    }
  }

  // ---------- State
  let typing = null;
  const snap = () => { const now = JSON.stringify(st); if (past.at(-1) !== now) past.push(now); if (past.length > 60) past.shift(); typing = null; done.replaceChildren(); };
  const change = fn => { snap(); fn(); draw(); };
  const undo = () => { while (past.at(-1) === JSON.stringify(st)) past.pop(); typing = null; if (!past.length) return bar(); st = JSON.parse(past.pop()); if (!st.marks.some(m => m.id === sel)) sel = null; at = clamp(at, 0, st.pages.length - 1); done.replaceChildren(); draw(); };
  const dims = p => (p.turn % 180 ? [sizes[p.n][1], sizes[p.n][0]] : sizes[p.n]);
  const mark = () => st.marks.find(m => m.id === sel);
  function turnPage(p) {
    const [, H] = dims(p);
    for (const m of st.marks) if (m.page === p.id) { [m.x, m.y, m.w, m.h] = [H - m.y - m.h, m.x, m.h, m.w]; m.rot = (m.rot + 90) % 360; }
    p.turn = (p.turn + 90) % 360;
  }
  function add(m) {
    const p = st.pages[at], [W, H] = dims(p);
    // A new mark lands in the part of the page that is on screen.
    const r = sheet.getBoundingClientRect(), mid = r.height ? clamp((innerHeight / 2 - r.top) / r.height, 0.08, 0.92) : 0.5;
    m = { id: ++uid, page: p.id, rot: 0, x: (W - m.w) / 2, y: clamp(H * mid - m.h / 2, 0, Math.max(0, H - m.h)), ...m };
    if (m.w > W * 0.9) { const k = (W * 0.9) / m.w; m.w *= k; m.h *= k; if (m.size) m.size *= k; m.x = W * 0.05; }
    for (let i = 0; i < 12; i++) { // Not on top of something already there.
      const hit = st.marks.find(o => o.page === p.id && o.x < m.x + m.w && m.x < o.x + o.w && o.y < m.y + m.h && m.y < o.y + o.h);
      if (!hit || hit.y + hit.h + 8 + m.h > H) break;
      m.y = hit.y + hit.h + 8;
    }
    snap(); st.marks.push(m); sel = m.id;
    draw();
    return m;
  }
  const remove = m => { change(() => { st.marks = st.marks.filter(x => x !== m); sel = null; }); live.textContent = 'Removed'; };

  // ---------- Pages
  function move(from, to) {
    if (to < 0 || to >= st.pages.length) return;
    change(() => st.pages.splice(to, 0, st.pages.splice(from, 1)[0]));
    live.textContent = `Page moved to place ${to + 1} of ${st.pages.length}`;
  }
  function pagesTab() {
    const last = st.pages.length === 1;
    const card = (p, i) => h('li', { class: 'sheet', draggable: true,
      ondragstart: e => { dragId = p.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }, ondragend: () => (dragId = null),
      ondragover: e => { if (dragId) { e.preventDefault(); e.currentTarget.classList.add('over'); } }, ondragleave: e => e.currentTarget.classList.remove('over'),
      ondrop: e => { if (dragId) { e.preventDefault(); const from = st.pages.findIndex(x => x.id === dragId); dragId = null; move(from, i); } } },
      h('div', { class: 'thumb' }, h('img', { 'data-thumb': p.n, ...(thumbs[p.n] ? { src: thumbs[p.n] } : {}), alt: '', draggable: false, style: `transform:rotate(${p.turn}deg)` }), h('b', {}, String(i + 1))),
      h('div', { class: 'tools' }, iconBtn('left', `Move page ${i + 1} earlier`, () => move(i, i - 1), { disabled: !i }), iconBtn('right', `Move page ${i + 1} later`, () => move(i, i + 1), { disabled: i === st.pages.length - 1 }), iconBtn('turn', `Turn page ${i + 1}`, () => change(() => turnPage(p))), iconBtn('x', `Delete page ${i + 1}`, () => { change(() => { st.pages.splice(i, 1); st.marks = st.marks.filter(m => m.page !== p.id); at = clamp(at, 0, st.pages.length - 1); }); live.textContent = 'Page deleted'; }, { disabled: last })));
    return [h('p', { class: 'tip' }, 'Drag pages to reorder them, or use the buttons to move, turn and delete.'), h('ol', { class: 'sheets' }, st.pages.map(card)),
      st.pages.length > 1 && choices({ name: 'split', legend: 'Save as', value: out.mode, options: [{ value: 'one', label: 'One PDF', note: 'All the pages above' }, { value: 'parts', label: 'Chosen pages', note: 'Pick pages, or split' }, { value: 'each', label: 'Separate pages', note: `${st.pages.length} PDFs` }], onpick: v => { out.mode = v; done.replaceChildren(); draw(); host.querySelector('input[value=' + v + ']')?.focus(); } }),
      st.pages.length > 1 && out.mode === 'parts' && h('div', { class: 'field' }, h('label', { htmlFor: 'parts' }, 'Pages to save'), h('input', { type: 'text', id: 'parts', value: out.parts, placeholder: '1-2, 3', oninput: e => { out.parts = e.target.value; } }), h('p', { class: 'hint' }, 'Each part between commas becomes its own PDF. “1-2, 3” makes two.'))];
  }

  // ---------- One page, with what has been put on it
  async function paint() {
    const p = st.pages[at], turn = ++drawn, [W, H] = dims(p);
    sheet.style.aspectRatio = `${W}/${H}`;
    const page = await info.doc.getPage(p.n + 1), vp = view(page, p.turn, clamp(((sheet.clientWidth || 700) * Math.min(2, devicePixelRatio)) / W, 0.2, 5));
    const c = canvas(vp.width, vp.height), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    // On the filling tab the form's boxes are real boxes, so the page is drawn without them.
    try { await page.render({ canvasContext: x, viewport: vp, annotationMode: tab === 'sign' && info.fields.length ? 2 : 1 }).promise; } catch (e) { console.warn(e); }
    if (turn !== drawn) return;
    paper.width = c.width; paper.height = c.height;
    paper.getContext('2d').drawImage(c, 0, 0);
  }
  const pc = (v, of) => (v / of) * 100 + '%';
  function place(el, m) { const [W, H] = dims(st.pages[at]); Object.assign(el.style, { left: pc(m.x, W), top: pc(m.y, H), width: pc(m.w, W), height: pc(m.h, H) }); }
  const nameOf = m => (m.type === 'hide' ? 'Black box' : m.type === 'text' ? `Text: ${m.text || 'empty'}` : m.type === 'tick' ? 'Tick' : 'Signature');
  function drawMark(m) {
    const [W] = dims(st.pages[at]), mineTab = (m.type === 'hide') === (tab === 'hide');
    const el = h('div', { class: `mark-box ${m.type}${m.id === sel && mineTab ? ' on' : ''}`, 'data-mark': m.id, ...(mineTab ? { tabIndex: 0, role: 'button', 'aria-label': `${nameOf(m)}. Arrow keys move it, plus and minus resize it, Delete removes it.` } : {}) });
    place(el, m);
    if (m.type !== 'hide') {
      const swap = m.rot % 180, w = swap ? m.h : m.w, hh = swap ? m.w : m.h;
      const inner = m.type === 'text' ? h('span', { class: 'words' }, m.text) : h('img', { src: pictures.get(m.pic), alt: '', draggable: false });
      Object.assign(inner.style, { width: pc(w, m.w), height: pc(hh, m.h), transform: `translate(-50%,-50%) rotate(${m.rot}deg)` });
      if (m.type === 'text') Object.assign(inner.style, { fontSize: `${(m.size / W) * 100}cqw`, color: m.ink, fontFamily: FONT });
      el.append(inner);
    }
    if (!mineTab) { el.style.pointerEvents = 'none'; return el; }
    if (m.id === sel && m.type !== 'text') el.append(h('span', { class: 'knob' }));
    el.addEventListener('focus', () => { if (sel !== m.id) { sel = m.id; marks(); layer.querySelector(`[data-mark="${m.id}"]`)?.focus(); tools(); } });
    el.addEventListener('pointerdown', e => grab(e, m, el));
    el.addEventListener('keydown', e => {
      const step = e.shiftKey ? 10 : 2, go = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      const grow = { '+': 1.08, '=': 1.08, '-': 1 / 1.08 }[e.key];
      if (!go && !grow && e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.preventDefault();
      if (!go && !grow) return remove(m);
      if (!e.repeat) snap();
      if (go) shift(m, m.x + go[0], m.y + go[1]);
      else if (m.type === 'text') resizeText(m, clamp(m.size * grow, 6, 72)); else resize(m, m.w * grow, m.h * grow);
      marks(); layer.querySelector(`[data-mark="${m.id}"]`)?.focus();
    });
    return el;
  }
  const shift = (m, x, y) => { const [W, H] = dims(st.pages.find(p => p.id === m.page)); m.x = clamp(x, 0, Math.max(0, W - m.w)); m.y = clamp(y, 0, Math.max(0, H - m.h)); };
  function resize(m, w, hh) {
    const [W, H] = dims(st.pages.find(p => p.id === m.page));
    if (m.type === 'hide') { m.w = clamp(w, 4, W - m.x); m.h = clamp(hh, 4, H - m.y); return; }
    const k = clamp(Math.max(w / m.w, hh / m.h), 10 / Math.min(m.w, m.h), Math.min((W - m.x) / m.w, (H - m.y) / m.h));
    m.w *= k; m.h *= k;
  }
  function resizeText(m, size = m.size) { m.size = size; const b = textBox(m); [m.w, m.h] = m.rot % 180 ? [b.h, b.w] : [b.w, b.h]; }
  function track(e, onmove, onend) {
    const go = ev => { ev.preventDefault(); onmove(ev); }, stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); onend?.(); };
    addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  }
  function grab(e, m, el) {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    const knob = e.target.classList.contains('knob'), k = dims(st.pages[at])[0] / sheet.clientWidth, from = { ...m }, before = JSON.stringify(st), X = e.clientX, Y = e.clientY;
    let moved = false;
    if (sel !== m.id) { sel = m.id; layer.querySelectorAll('.on').forEach(x => x.classList.remove('on')); el.classList.add('on'); }
    track(e, ev => {
      const dx = (ev.clientX - X) * k, dy = (ev.clientY - Y) * k;
      if (!moved && Math.hypot(ev.clientX - X, ev.clientY - Y) < 3) return;
      moved = true;
      if (knob) { m.w = from.w; m.h = from.h; resize(m, from.w + dx, from.h + dy); } else shift(m, from.x + dx, from.y + dy);
      place(el, m);
    }, () => { if (moved) { past.push(before); done.replaceChildren(); } marks(); layer.querySelector(`[data-mark="${m.id}"]`)?.focus({ preventScroll: true }); tools(); bar(); });
  }
  layer.addEventListener('pointerdown', e => {
    if (e.button || e.target !== layer) return;
    if (sel) { sel = null; marks(); tools(); }
    if (tab !== 'hide') return;
    e.preventDefault();
    const r = sheet.getBoundingClientRect(), p = st.pages[at], [W, H] = dims(p), k = W / r.width, pt = ev => [clamp((ev.clientX - r.left) * k, 0, W), clamp((ev.clientY - r.top) * k, 0, H)], [a, b] = pt(e);
    const m = { id: ++uid, page: p.id, type: 'hide', rot: 0, x: a, y: b, w: 0, h: 0 }, el = h('div', { class: 'mark-box hide on' });
    layer.append(el);
    track(e, ev => { const [c, d] = pt(ev); Object.assign(m, { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) }); place(el, m); },
      () => { el.remove(); if (m.w > 3 && m.h > 3) { snap(); st.marks.push(m); sel = m.id; marks(); tools(); bar(); } });
  });
  function boxes() { // The form's own boxes
    const p = st.pages[at], [W, H] = dims(p);
    info.doc.getPage(p.n + 1).then(page => {
      if (st.pages[at] !== p || tab !== 'sign') return;
      layer.querySelectorAll('.answer').forEach(x => x.remove());
      const vp = view(page, p.turn), els = [];
      const set = (f, v) => { if (typing !== f.name) { snap(); typing = f.name; } done.replaceChildren(); st.fields[f.name] = v; bar(); };
      for (const f of info.fields) for (const w of f.widgets) {
        if (w.page !== p.n) continue;
        const r = vp.convertToViewportRectangle(w.rect), x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), bw = Math.abs(r[2] - r[0]), bh = Math.abs(r[3] - r[1]);
        const v = st.fields[f.name], label = f.name.split('.').pop().replace(/\[\d+\]/g, '').replace(/[_-]+/g, ' ');
        const el = f.kind === 'text' ? h(f.long ? 'textarea' : 'input', { ...(f.long ? {} : { type: 'text' }), value: v, ...(f.max ? { maxLength: f.max } : {}), oninput: e => set(f, e.target.value) })
          : f.kind === 'check' ? h('input', { type: 'checkbox', checked: v, onchange: e => set(f, e.target.checked) })
          : f.kind === 'radio' ? h('input', { type: 'radio', name: 'form-' + f.name, checked: v === w.option, onchange: () => set(f, w.option) })
          : h('select', { onchange: e => set(f, e.target.value) }, h('option', { value: '' }, ''), f.options.map(o => h('option', { value: o, selected: o === v }, o)));
        el.classList.add('answer');
        el.setAttribute('aria-label', f.kind === 'radio' ? `${label}: ${w.option}` : label);
        Object.assign(el.style, { left: pc(x, W), top: pc(y, H), width: pc(bw, W), height: pc(bh, H), fontSize: `${(Math.min(12, f.long ? 11 : bh * 0.7) / W) * 100}cqw` });
        els.push(el);
      }
      layer.prepend(...els);
    });
  }
  function marks() {
    const p = st.pages[at];
    layer.querySelectorAll('.mark-box').forEach(x => x.remove());
    layer.append(...st.marks.filter(m => m.page === p.id).map(drawMark));
  }

  // ---------- Fill and sign
  async function addPicture(url, w, type) {
    const id = [...pictures].find(([, v]) => v === url)?.[0] || 'pic' + ++uid, i = new Image();
    i.src = url; await i.decode();
    pictures.set(id, url);
    add({ type, pic: id, w, h: (w * i.naturalHeight) / i.naturalWidth });
  }
  function tick() {
    const c = canvas(240, 200), x = c.getContext('2d');
    x.strokeStyle = '#111'; x.lineWidth = 28; x.lineCap = x.lineJoin = 'round';
    x.beginPath(); x.moveTo(24, 108); x.lineTo(88, 172); x.lineTo(214, 28); x.stroke();
    addPicture(c.toDataURL(), 16, 'tick');
  }
  function addText(text) { const m = { type: 'text', text, size: 12, ink: '#111111' }, b = textBox(m); add({ ...m, ...b }); }
  function signTab() {
    const m = mark(), here = info.fields.some(f => f.widgets.some(w => w.page === st.pages[at].n));
    const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    return [
      info.signed && h('p', { class: 'hint' }, 'This PDF already has a certificate signature. Changing the file will make that signature show as invalid.'),
      info.fields.length > 0 && h('p', { class: 'tip' }, here ? 'This is a form. Click a tinted box on the page to fill it in.' : 'This is a form, but this page has no boxes to fill in.'),
      h('div', { class: 'group' }, h('h2', { class: 'small' }, 'Signature'),
        signatures.length > 0 && h('div', { class: 'signs' }, signatures.map((s, i) => h('button', { type: 'button', class: 'sign-pick', 'aria-label': `Add signature ${i + 1}`, title: 'Add to this page', onclick: () => addPicture(s, 150, 'sign') }, h('img', { src: s, alt: '' })))),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: signatures.length ? 'btn quiet' : 'btn', id: 'new-sign', onclick: newSignature }, signatures.length ? 'New signature' : 'Add a signature'))),
      h('div', { class: 'group' }, h('h2', { class: 'small' }, 'Add to the page'), h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip', id: 'add-words', onclick: () => { addText('Your text'); const w = side.querySelector('#words'); w?.focus(); w?.select(); } }, 'Text'), h('button', { type: 'button', class: 'chip', onclick: () => addText(today) }, 'Today’s date'), h('button', { type: 'button', class: 'chip', onclick: tick }, 'Tick'))),
      m && m.type !== 'hide' && h('div', { class: 'group' }, h('h2', { class: 'small' }, m.type === 'text' ? 'Selected text' : m.type === 'tick' ? 'Selected tick' : 'Selected signature'),
        m.type === 'text' ? [h('div', { class: 'field' }, h('label', { htmlFor: 'words' }, 'Words'), h('textarea', { id: 'words', rows: 2, value: m.text, onfocus: () => snap(), oninput: e => { m.text = e.target.value; resizeText(m); shift(m, m.x, m.y); marks(); } })),
          slider({ label: 'Size', id: 'word-size', min: 6, max: 48, value: Math.round(m.size), show: v => `${v} pt`, oninput: v => { resizeText(m, v); marks(); } }),
          choices({ name: 'ink', legend: 'Colour', cls: 'row', value: m.ink, options: INKS, onpick: v => { snap(); m.ink = v; marks(); bar(); } })] : h('p', { class: 'hint' }, 'Drag it into place. Pull the corner to resize it.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn quiet', onclick: () => remove(m) }, 'Remove'))),
      h('p', { class: 'hint' }, 'This adds a picture of your signature, which many forms and agreements accept. Some need a certified e-signature service instead, so check if you are not sure.')];
  }
  function newSignature() {
    let how = 'draw', ink = '#111111', name = '', photo = null, strokes = [];
    const pad = h('canvas', { class: 'pad', width: 900, height: 360, role: 'img', 'aria-label': 'Signature area. Draw with a mouse, pen or finger. To use the keyboard, choose Type instead.' }), x = pad.getContext('2d'), err = h('div'), area = h('div', { class: 'stack' });
    function ink2() {
      x.clearRect(0, 0, 900, 360); x.strokeStyle = x.fillStyle = ink; x.lineWidth = 7; x.lineCap = x.lineJoin = 'round';
      if (how === 'type') { let s = 150; x.font = `600 ${s}px "Dancing Script"`; const w = x.measureText(name).width; if (w > 820) s *= 820 / w; x.font = `600 ${s}px "Dancing Script"`; x.textBaseline = 'middle'; x.fillText(name, 40, 185); return; }
      if (how === 'photo') { if (photo) { const k = Math.min(860 / photo.width, 330 / photo.height), t = canvas(photo.width, photo.height), y = t.getContext('2d'); y.drawImage(photo, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = ink; y.fillRect(0, 0, t.width, t.height); x.drawImage(t, (900 - photo.width * k) / 2, (360 - photo.height * k) / 2, photo.width * k, photo.height * k); } return; }
      for (const s of strokes) {
        x.beginPath(); x.moveTo(...s[0]);
        if (s.length === 1) x.lineTo(s[0][0] + 0.1, s[0][1]);
        for (let i = 1; i < s.length; i++) { const [a, b] = s[i - 1], [c, d] = s[i]; x.quadraticCurveTo(a, b, (a + c) / 2, (b + d) / 2); }
        x.stroke();
      }
    }
    const pt = e => { const r = pad.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 900, ((e.clientY - r.top) / r.height) * 360]; };
    pad.addEventListener('pointerdown', e => { if (how !== 'draw' || e.button) return; e.preventDefault(); const s = [pt(e)]; strokes.push(s); ink2(); track(e, ev => { for (const q of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) s.push(pt(q)); ink2(); }); });
    async function takePhoto(got) {
      const p = got.find(i => i.kind === 'image');
      if (!p) return fill(err, problem('Choose a picture of your signature.'));
      try {
        const c = await decode(p.file, p.type), k = Math.min(1, 1400 / Math.max(c.width, c.height)), t = canvas(c.width * k, c.height * k), y = t.getContext('2d', { willReadFrequently: true });
        y.fillStyle = '#fff'; y.fillRect(0, 0, t.width, t.height); y.drawImage(c, 0, 0, t.width, t.height);
        // The paper becomes clear: compare each spot with the brightness of the paper around it.
        const d = y.getImageData(0, 0, t.width, t.height), g = canvas(24, 24), z = g.getContext('2d', { willReadFrequently: true });
        z.imageSmoothingQuality = 'high'; z.drawImage(t, 0, 0, 24, 24);
        const small = z.getImageData(0, 0, 24, 24).data, lum = (a, i) => a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11;
        for (let j = 0; j < t.height; j++) for (let i = 0; i < t.width; i++) {
          const n = (j * t.width + i) * 4; let paperTone = 0;
          const gx = Math.min(23, Math.floor((i / t.width) * 24)), gy = Math.min(23, Math.floor((j / t.height) * 24));
          for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) paperTone = Math.max(paperTone, lum(small, (clamp(gy + b, 0, 23) * 24 + clamp(gx + a, 0, 23)) * 4));
          d.data[n + 3] = clamp(((paperTone - lum(d.data, n)) / Math.max(40, paperTone) - 0.16) * 640, 0, 255);
        }
        y.putImageData(d, 0, 0);
        photo = crop(t);
        fill(err, photo ? null : problem('No signature was found in that picture. Use dark ink on plain white paper.'));
      } catch (e) { photo = null; fill(err, problem(explain(e))); }
      ink2();
    }
    function crop(c) {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let l = c.width, t = c.height, r = -1, b = -1;
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (d[(j * c.width + i) * 4 + 3] > 40) { l = Math.min(l, i); r = Math.max(r, i); t = Math.min(t, j); b = Math.max(b, j); }
      if (r < l) return null;
      const o = canvas(r - l + 9, b - t + 9); o.getContext('2d').drawImage(c, 4 - l, 4 - t); return o;
    }
    function body() {
      fill(area, how === 'type' && h('div', { class: 'field' }, h('label', { htmlFor: 'sign-name' }, 'Your name'), h('input', { type: 'text', id: 'sign-name', value: name, autocomplete: 'off', maxLength: 60, oninput: e => { name = e.target.value; ink2(); } })),
        how === 'photo' && dropper({ title: 'Picture of your signature', small: true, accept: 'image/*,.heic,.heif', onfiles: takePhoto }),
        h('div', { class: 'pad-box' }, pad, how === 'draw' && h('button', { type: 'button', class: 'link', onclick: () => { strokes = []; ink2(); } }, 'Clear')),
        h('p', { class: 'hint' }, how === 'draw' ? 'Draw in the white box with a mouse, pen or finger.' : how === 'type' ? 'Your name is written in a handwriting style.' : 'Sign on white paper with dark ink and take a photo. The paper is made see-through.'));
      ink2();
    }
    const use = () => { ink2(); const c = crop(pad); if (!c) return fill(err, problem(how === 'draw' ? 'The box is empty. Draw your signature first.' : how === 'type' ? 'Type your name first.' : 'Choose a picture first.')); const u = c.toDataURL('image/png'); signatures.unshift(u); signatures.length = Math.min(3, signatures.length); addPicture(u, 150, 'sign'); };
    document.fonts.load('600 40px "Dancing Script"').then(ink2);
    fill(side, h('h2', { class: 'small' }, 'New signature'), choices({ name: 'sign-how', legend: 'How', cls: 'row', value: how, options: [{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }, { value: 'photo', label: 'Photo' }], onpick: v => { how = v; fill(err); body(); } }), area,
      choices({ name: 'sign-ink', legend: 'Ink', cls: 'row', value: ink, options: INKS, onpick: v => { ink = v; ink2(); } }), err,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', id: 'use-sign', onclick: use }, 'Put it on the page'), h('button', { type: 'button', class: 'btn quiet', onclick: tools }, 'Cancel')), h('p', { class: 'hint' }, 'Your signature is forgotten when you close this tab.'));
    body();
  }

  // ---------- Hide details
  async function search(pattern, what) {
    found = 'Looking…'; tools();
    let n = 0, words = false; const add = [], on = new Set();
    for (const p of st.pages) {
      const page = await info.doc.getPage(p.n + 1);
      words ||= (await page.getTextContent()).items.some(i => i.str.trim());
      for (const b of await findText(page, p.turn, pattern)) {
        if (st.marks.concat(add).some(m => m.type === 'hide' && m.page === p.id && Math.abs(m.x - b.x) < 2 && Math.abs(m.y - b.y) < 2 && Math.abs(m.w - b.w) < 4)) continue;
        add.push({ id: ++uid, page: p.id, type: 'hide', rot: 0, ...b }); on.add(p.id); n++;
      }
    }
    if (n) { snap(); st.marks.push(...add); if (!on.has(st.pages[at].id)) at = st.pages.findIndex(p => on.has(p.id)); }
    found = n ? `Added ${plural(n, 'box', 'boxes')} on ${plural(on.size, 'page')}. Check each one before saving.` : words ? `No new matches for ${what}.` : 'This PDF is a scan, so its words cannot be searched. Draw the boxes yourself.';
    draw();
  }
  function hideTab() {
    const m = mark(), all = st.marks.filter(x => x.type === 'hide'), per = st.pages.map((p, i) => [i, all.filter(x => x.page === p.id).length]).filter(x => x[1]);
    const go = () => { const t = find.trim(); if (t) search(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi'), `“${t}”`); };
    return [h('p', { class: 'tip' }, 'Drag across the page to cover something.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn quiet', id: 'add-box', onclick: () => { add({ type: 'hide', w: 140, h: 22 }); layer.querySelector(`[data-mark="${sel}"]`)?.focus(); } }, 'Add a box'), m?.type === 'hide' && h('button', { type: 'button', class: 'btn quiet', onclick: () => remove(m) }, 'Remove this box')),
      h('div', { class: 'group' }, h('div', { class: 'field' }, h('label', { htmlFor: 'find' }, 'Find and cover'), h('div', { class: 'find' }, h('input', { type: 'text', id: 'find', value: find, autocomplete: 'off', placeholder: 'A name or number', oninput: e => (find = e.target.value), onkeydown: e => { if (e.key === 'Enter') go(); } }), h('button', { type: 'button', class: 'btn quiet', onclick: go }, 'Cover all'))),
        h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip', onclick: () => search(EMAIL, 'email addresses') }, 'Email addresses'), h('button', { type: 'button', class: 'chip', onclick: () => search(NUMBER, 'long numbers') }, 'Long numbers')), h('p', { class: 'hint', role: 'status' }, found || 'Long numbers covers phone, card and account numbers.')),
      per.length > 0 && h('div', { class: 'group' }, h('h2', { class: 'small' }, `${plural(all.length, 'box', 'boxes')} so far`), h('div', { class: 'chips' }, per.map(([i, n]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(i === at), onclick: () => { at = i; sel = null; draw(); } }, `Page ${i + 1}: ${n}`)))),
      h('p', { class: 'safe' }, icon('lock'), h('span', {}, 'Covered details are removed, not just painted over. Pages with a box are saved as pictures, so their text can no longer be selected. Bookmarks and file details, such as the author, are removed too.'))];
  }

  // ---------- Frame
  const undoBtn = h('button', { type: 'button', class: 'btn quiet slim', onclick: undo }, 'Undo');
  const bar = () => { undoBtn.disabled = !past.length; };
  function tools() { fill(side, tab === 'sign' ? signTab() : hideTab()); bar(); }
  const show = i => { at = i; sel = null; draw(); sheet.scrollIntoView({ block: 'nearest' }); };
  function draw() {
    if (!info) return fill(host, dropper({ title: 'Drop a PDF to edit', hint: 'Move and delete pages, fill in a form, sign it, or hide private details', accept: 'application/pdf,.pdf', onfiles: receive }));
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'What to do' }, TABS.map(([id, name], i) => h('button', { type: 'button', role: 'tab', id: 'pdf-' + id, 'aria-selected': String(id === tab), tabIndex: id === tab ? 0 : -1, onclick: () => { tab = id; sel = null; draw(); host.querySelector('#pdf-' + id).focus(); },
      onkeydown: e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) host.querySelector('#pdf-' + TABS[(i + d + 3) % 3][0]).click(); } }, name)));
    const top = h('div', { class: 'topbar' }, h('span', { class: 'name' }, file.name), undoBtn, h('button', { type: 'button', class: 'btn quiet slim', onclick: () => { info.doc.destroy(); info = null; done.replaceChildren(); draw(); } }, 'Other PDF'));
    fill(flip, iconBtn('left', 'Previous page', () => show(at - 1), { disabled: !at }), h('span', {}, `Page ${at + 1} of ${st.pages.length}`), iconBtn('right', 'Next page', () => show(at + 1), { disabled: at === st.pages.length - 1 }));
    layer.className = 'layer ' + tab;
    layer.replaceChildren();
    fill(host, top, tabs, tab === 'pages' ? pagesTab() : h('div', { class: 'bench desk' }, h('div', { class: 'sheet-side' }, st.pages.length > 1 && flip, sheet), side),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn big', id: 'pdf-go', onclick: go }, 'Finish PDF')));
    if (tab !== 'pages') { tools(); marks(); if (tab === 'sign') boxes(); paint(); } else bar();
  }
  function groups() {
    const N = st.pages.length;
    if (out.mode === 'each') return st.pages.map((_, i) => [i]);
    if (out.mode !== 'parts') return null;
    const list = out.parts.split(',').map(s => s.trim()).filter(Boolean).map(s => { const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(s), a = +m?.[1], b = +(m?.[2] || a); return m && a >= 1 && b <= N && a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i) : null; });
    if (!list.length || list.includes(null)) throw new Error('parts');
    return list;
  }
  async function go() {
    let parts;
    try { parts = groups(); } catch { fill(done, problem(`Type the pages to save, such as 1-2, 3. This PDF has pages 1 to ${st.pages.length}.`)); if (tab !== 'pages') { tab = 'pages'; draw(); } return host.querySelector('#parts')?.focus(); }
    host.inert = true;
    const covered = st.marks.some(m => m.type === 'hide'), name = base(file.name);
    const rows = await working(done, 'Making the PDF', async cb => {
      const stop = () => { if (cb.signal.aborted) throw new DOMException('', 'AbortError'); };
      const bytes = await build(file, info, st, pictures, p => { stop(); cb.onProgress(p * (parts ? 0.5 : 1)); });
      stop();
      const pdf = b => new Blob([b], { type: 'application/pdf' });
      if (!parts) return [{ name: `${name}-${covered ? 'covered' : 'edited'}.pdf`, blob: pdf(bytes) }];
      const all = await split(bytes, parts, p => { stop(); cb.onProgress(0.5 + p / 2); });
      return all.map((b, i) => { const g = parts[i]; return { name: `${name}-${g.length > 1 ? `pages-${g[0] + 1}-${g.at(-1) + 1}` : `page-${g[0] + 1}`}.pdf`, blob: pdf(b) }; });
    });
    host.inert = false;
    if (rows) { fill(done, results(rows, { zipName: `${name}.zip`, next: covered && h('p', { class: 'tip' }, 'Open the saved PDF and check every page before you share it. Your original still shows everything, so send only this copy.') })); done.scrollIntoView({ block: 'nearest' }); }
  }
  let width = 0;
  new ResizeObserver(() => { const w = sheet.clientWidth; if (w && Math.abs(w - width) > 40) { width = w; if (info && tab !== 'pages') paint(); } }).observe(sheet);
  draw();
  return { el: h('div', { class: 'tool wide' }, head('PDF Editor', 'Arrange pages, fill in forms, sign, and hide private details. The original is never changed.'), host, live, done), receive };
}
