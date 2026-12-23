// Small shared helpers: DOM building, file detection, saving, formatting.

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && !k.startsWith('aria') && k !== 'list' && k !== 'role') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}

/** Replaces the contents of el, skipping empty values. */
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter(k => k != null && k !== false));

export const url = path => new URL('../' + path, import.meta.url).href;

export function size(n) {
  if (n < 1000) return n + ' B';
  if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' KB';
  if (n < 1e9) return (n / 1e6).toFixed(n < 1e8 ? 1 : 0) + ' MB';
  return (n / 1e9).toFixed(2) + ' GB';
}
export function clock(s) {
  s = Math.max(0, s || 0);
  const m = Math.floor(s / 60), r = s - m * 60;
  const hrs = Math.floor(m / 60);
  const sec = (r < 9.95 ? '0' : '') + r.toFixed(1);
  return hrs ? `${hrs}:${String(m % 60).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
export function wait(s) {
  if (s < 50) return `${Math.max(1, Math.round(s))} seconds`;
  const m = Math.round(s / 60);
  if (m < 60) return m <= 1 ? 'a minute' : `${m} minutes`;
  return `${(s / 3600).toFixed(1)} hours`;
}
export const base = name => name.replace(/\.[^.]+$/, '') || 'file';
export const ext = name => (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();
export const tick = () => new Promise(r => setTimeout(r));
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

// ---------- What is this file? Reads the first bytes, not only the name.
const BY_EXT = {
  image: 'jpg jpeg png gif webp bmp tif tiff heic heif avif svg ico',
  video: 'mp4 m4v mov mkv webm avi wmv flv mpg mpeg ts mts m2ts 3gp ogv vob',
  audio: 'mp3 wav m4a aac ogg oga opus flac wma aif aiff amr weba',
  pdf: 'pdf',
  office: 'docx pptx xlsx odt odp ods epub',
};
const KIND = {};
for (const [k, v] of Object.entries(BY_EXT)) v.split(' ').forEach(e => (KIND[e] = k));

export async function detect(file) {
  const b = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const s = String.fromCharCode(...b), e = ext(file.name);
  const is = (kind, type) => ({ kind, type });
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return is('image', 'jpg');
  if (s.startsWith('\x89PNG')) return is('image', 'png');
  if (s.startsWith('GIF8')) return is('image', 'gif');
  if (s.startsWith('RIFF')) {
    const t = s.slice(8, 12);
    if (t === 'WEBP') return is('image', 'webp');
    if (t === 'WAVE') return is('audio', 'wav');
    if (t === 'AVI ') return is('video', 'avi');
  }
  if (s.startsWith('%PDF')) return is('pdf', 'pdf');
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return is('image', 'tiff');
  if (s.slice(4, 8) === 'ftyp') {
    const brand = s.slice(8, 12);
    if (/^avi[fs]/.test(brand)) return is('image', 'avif');
    if (/^(hei|hev|mif|msf)/.test(brand)) return is('image', 'heic');
    if (/^M4[AB]/.test(brand)) return is('audio', 'm4a');
    if (brand === 'qt  ') return is('video', 'mov');
    return KIND[e] === 'audio' ? is('audio', 'm4a') : is('video', e === 'mov' ? 'mov' : 'mp4');
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf) return KIND[e] === 'audio' ? is('audio', 'webm') : is('video', s.includes('webm') ? 'webm' : 'mkv');
  if (s.startsWith('OggS')) return e === 'ogv' ? is('video', 'ogv') : is('audio', s.includes('Opus') ? 'opus' : 'ogg');
  if (s.startsWith('fLaC')) return is('audio', 'flac');
  if (s.startsWith('ID3')) return is('audio', 'mp3');
  if (KIND[e]) return is(KIND[e], { jpeg: 'jpg', tif: 'tiff', heif: 'heic' }[e] || e);
  if (s.startsWith('BM')) return is('image', 'bmp');
  const m = /^(image|video|audio)\//.exec(file.type);
  if (m) return is(m[1], e || m[1]);
  return is('other', e || 'file');
}
export const KIND_NAME = { image: ['picture'], pdf: ['PDF'], video: ['video'], audio: ['audio file'], office: ['document'], other: ['file'] };
export const kindCount = (n, kind) => plural(n, KIND_NAME[kind][0]);

/** Wraps dropped files as {file, kind, type, id}. */
let uid = 0;
export const inspect = files => Promise.all([...files].map(async file => ({ file, id: ++uid, ...(await detect(file)) })));

// ---------- Messages
let toastTimer;
export function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 6000);
}
export function explain(err) {
  console.warn(err);
  if (err?.friendly) return err.message;
  const m = String(err?.message || err);
  if (/memory|allocation|out of bounds|Array buffer/i.test(m)) return 'This file is too big for the browser to handle in one go. Try a shorter clip, a smaller size, or close other tabs.';
  if (/encrypt|password/i.test(m)) return 'This PDF is locked with a password. Unlock it first, then try again.';
  return 'This file could not be processed. It may be damaged or use an unusual format.';
}
export const friendly = m => Object.assign(new Error(m), { friendly: true });
export const isAbort = e => e?.name === 'AbortError';
export const aborted = () => new DOMException('Cancelled', 'AbortError');

// ---------- Saving
// Hosted inside Claude, the page hands files to the viewer's app, which only
// takes certain types; the rest travel in a .zip. Elsewhere it is a normal download.
const HOSTED_OK = new Set('gif png jpg jpeg webp mp4 webm txt json csv docx pptx xlsx epub svg pdf zip mp3 m4a tif tiff'.split(' '));
export async function save(blob, name) {
  if (window.claude?.use) {
    const dl = await window.claude.use('downloads');
    if (!dl) return toast('Saving is not available in this view. Open the page in a browser to save files.');
    try {
      if (!HOSTED_OK.has(ext(name))) {
        blob = await zipFiles([{ name, blob }], 0);
        name += '.zip';
      }
      await dl.save({ filename: name, data: blob });
      toast(`Saved ${name}`);
    } catch (e) {
      if (e?.code === 'declined') return;
      toast(e?.code === 'rate_limited' ? 'Finish the open save prompt first, then try again.' : 'The file was not saved. Try opening the page in a desktop browser.');
    }
    return;
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export async function zipFiles(items, level = 0) {
  const { zip } = await import('../vendor/fflate.js');
  const seen = new Set(), tree = {};
  for (const { name, blob } of items) {
    let n = name;
    for (let i = 2; seen.has(n); i++) n = `${base(name)} (${i}).${ext(name)}`;
    seen.add(n);
    tree[n] = [new Uint8Array(await blob.arrayBuffer()), { level }];
  }
  return new Blob([await new Promise((ok, no) => zip(tree, (e, d) => (e ? no(e) : ok(d))))], { type: 'application/zip' });
}
