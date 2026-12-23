// Shared interface pieces used by every tool.
import { h, size, save, explain, isAbort, inspect, toast, plural, zipFiles, ext } from './util.js';

export const ICON = {
  panel: 'M9 4v16M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', menu: 'M4 7h16M4 12h16M4 17h16',
  play: 'M7 4.5v15l12-7.5z',
  idea: 'M9 18h6M10 21h4M8.5 15a6.5 6.5 0 1 1 7 0c-.4.3-.5.7-.5 1.2V18H9v-1.8c0-.5-.1-.9-.5-1.2z',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM12 14.5v2',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5', moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  up: 'M12 19V5m-6 6 6-6 6 6', down: 'M12 5v14m-6-6 6 6 6-6', turn: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', x: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14',
  undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'm15 7 5 5-5 5m5-5H10a6 6 0 0 0-6 6', flip: 'M12 3v18M9 7 3 17h6zM15 7l6 10h-6z', left: 'M19 12H5m6-6-6 6 6 6', right: 'M5 12h14m-6-6 6 6-6 6',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICON[name]);
  s.append(p);
  return s;
}
export const iconBtn = (name, label, onclick, props) => h('button', { type: 'button', class: 'icon', 'aria-label': label, title: label, onclick, ...props }, icon(name));

/** A labelled place to drop or choose files. */
let n = 0;
export function dropper({ title, hint, multiple = false, accept, onfiles, extra, small }) {
  const input = h('input', { type: 'file', id: 'file-' + ++n, multiple, ...(accept ? { accept } : {}), onchange() { if (input.files.length) take(input.files); input.value = ''; } });
  const take = async files => onfiles(await inspect(multiple ? files : [files[0]]));
  const box = h('div', { class: small ? 'drop small' : 'drop' },
    h('label', { htmlFor: input.id }, h('span', { class: 'drop-title' }, title), hint && h('span', { class: 'hint' }, hint), h('span', { class: 'btn' }, small ? 'Add files' : multiple ? 'Choose files' : 'Choose a file'), input), extra);
  box.take = take;
  return box;
}

/** Radio buttons drawn as tiles. options: [{value, label, note, disabled}] */
export function choices({ name, legend, options, value, onpick, cls = '' }) {
  const id = name + '-' + ++n;
  const set = h('fieldset', { class: 'choices ' + cls }, h('legend', {}, legend),
    h('div', { class: 'tiles' }, options.map((o, i) => h('label', { class: 'tile' }, h('input', { type: 'radio', name: id, id: `${id}-${i}`, value: o.value, checked: o.value === value, disabled: o.disabled, onchange: () => onpick(o.value) }), h('span', { class: 'tile-label' }, o.label), o.note && h('span', { class: 'hint' }, o.note)))));
  return set;
}
export function select({ label, options, value, onpick, hint, id }) {
  const s = h('select', { id, onchange: () => onpick(s.value) }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t)));
  return h('div', { class: 'field' }, h('label', { htmlFor: id }, label), s, hint && h('p', { class: 'hint' }, hint));
}
export function slider({ label, min, max, step = 1, value, oninput, onchange, id, show = v => v }) {
  const out = h('output', { htmlFor: id }, String(show(value)));
  const r = h('input', { type: 'range', id, min, max, step, oninput() { out.textContent = show(+r.value); oninput?.(+r.value); }, onchange: () => onchange?.(+r.value) });
  r.value = value;
  const el = h('div', { class: 'field slider' }, h('label', { htmlFor: id }, label), out, r);
  el.set = v => { r.value = v; out.textContent = show(v); };
  return el;
}

/** Runs a long job with a progress bar and a Cancel button inside `host`. */
export async function working(host, label, job) {
  const ctl = new AbortController();
  const bar = h('progress', { max: 1, 'aria-label': label }), text = h('p', { class: 'work-text', role: 'status' }, label), time = h('p', { class: 'hint' });
  const box = h('div', { class: 'work' }, text, bar, time, h('button', { type: 'button', class: 'btn quiet', onclick: () => ctl.abort() }, 'Cancel'));
  host.replaceChildren(box);
  box.scrollIntoView({ block: 'nearest' });
  let from = performance.now(), last = 0;
  const cb = {
    signal: ctl.signal,
    say(t) { if (text.textContent !== t) { text.textContent = t; from = performance.now(); last = 0; bar.removeAttribute('value'); time.textContent = ''; } },
    onLoad(p) { this.say('Fetching the video and sound engine, first time only'); bar.value = p; if (p >= 1) setTimeout(() => this.say(label)); },
    onProgress(p) {
      if (/^Fetching/.test(text.textContent)) this.say(label);
      if (p < last) from = performance.now();
      last = p;
      bar.value = p;
      const s = (performance.now() - from) / 1000;
      if (p > 0.03 && s > 3) { const left = (s / p) * (1 - p); time.textContent = left > 90 ? `About ${plural(Math.round(left / 60), 'minute')} left. Keep this tab open.` : left > 5 ? `About ${Math.round(left / 5) * 5 + 5} seconds left` : 'Nearly done'; }
    },
  };
  cb.onLoad = cb.onLoad.bind(cb); cb.onProgress = cb.onProgress.bind(cb);
  try {
    const r = await job(cb);
    box.remove();
    return r;
  } catch (e) {
    host.replaceChildren(isAbort(e) || ctl.signal.aborted ? h('p', { class: 'hint', role: 'status' }, 'Cancelled. Your original file is unchanged.') : problem(explain(e)));
    return null;
  }
}
export const problem = text => h('p', { class: 'problem', role: 'alert' }, text);

/** Finished files. rows: [{name, blob, note, before, error}] */
export function results(rows, { zipName = 'eztools.zip', next } = {}) {
  const good = rows.filter(r => r.blob);
  const row = r => h('li', { class: r.blob ? 'done' : 'done failed' },
    h('div', {}, h('strong', { class: 'name' }, r.name), r.blob ? h('span', { class: 'hint' }, r.before ? `${size(r.before)} before, ${size(r.blob.size)} now` : size(r.blob.size)) : null,
      r.before && r.blob ? shrinkBar(r.before, r.blob.size) : null, r.note && h('span', { class: 'note' }, r.note), r.error && h('span', { class: 'note' }, r.error)),
    r.blob && h('button', { type: 'button', class: 'btn', onclick: () => save(r.blob, r.name) }, 'Save ' + ext(r.name).toUpperCase()));
  const all = good.length > 1 && h('button', { type: 'button', class: 'btn quiet', onclick: async () => { toast('Packing files…'); save(await zipFiles(good), zipName); } }, `Save all ${good.length} as one ZIP`);
  return h('section', { class: 'results', 'aria-label': 'Finished files' }, h('h2', {}, good.length ? (good.length === 1 ? 'Ready to save' : `${good.length} files ready to save`) : 'Nothing could be saved'), h('ul', {}, rows.map(row)), all, next);
}
function shrinkBar(a, b) {
  const pct = Math.min(99, Math.round((1 - b / a) * 100));
  return h('span', { class: 'shrink' }, h('span', { class: 'track' }, h('span', { style: `width:${Math.min(100, Math.max(1, (b / a) * 100))}%` })), h('b', {}, pct > 0 ? `${pct}% smaller` : 'No smaller'));
}
export function fileRow(it, onremove, note) {
  return h('li', { class: 'file' }, h('span', { class: 'badge ' + it.kind }, it.type.slice(0, 5).toUpperCase()), h('span', { class: 'name' }, it.file.name), h('span', { class: 'hint' }, note || size(it.file.size)), onremove && iconBtn('x', `Remove ${it.file.name}`, onremove));
}
export const head = (title, text) => h('div', { class: 'head' }, h('h1', {}, title), h('p', {}, text));
