// Video Converter: container, codecs, size, frame rate, trim, with a real preview.
import { h, base, clock, size, wait, toast, explain } from '../util.js';
import { dropper, choices, select, slider, working, results, head, problem } from '../ui.js';
import { probe, convertMedia, stillFrame, videoCodecs, audioCodecs, CONTAINERS } from '../media.js';

const VC = { h264: 'H.264 (plays on nearly everything)', h265: 'H.265 (smaller, newer devices)', vp9: 'VP9 (smaller, for the web)', vp8: 'VP8 (older web)', mpeg4: 'MPEG-4 (old players)', copy: 'Keep original (instant, no loss)' };
const AC = { aac: 'AAC (plays on nearly everything)', mp3: 'MP3', opus: 'Opus (best at small sizes)', vorbis: 'Vorbis', flac: 'FLAC (lossless)', pcm: 'PCM (uncompressed)', copy: 'Keep original', none: 'No sound' };
const FMT = [['mp4', 'Plays anywhere'], ['webm', 'Websites'], ['mov', 'Apple software'], ['mkv', 'Media players'], ['avi', 'Old devices'], ['gif', 'Silent loop']];

export default function () {
  let it, info, src, o, token = 0, codecs = {}, sounds = {};
  const panel = h('div', { class: 'panel stack' }), out = h('div', { class: 'out' });
  const player = h('video', { controls: true, playsInline: true, preload: 'metadata' });
  const urls = [], link = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };

  async function receive(found) {
    const v = found.find(i => i.kind === 'video' || i.type === 'gif');
    if (!v) return toast('This tool takes a video. The file you dropped is something else.');
    if (found.length > 1) toast('One video at a time here. The first one was opened.');
    const mine = ++token;
    urls.splice(0).forEach(u => URL.revokeObjectURL(u));
    it = v; info = null;
    out.replaceChildren();
    panel.replaceChildren(h('p', { class: 'hint', role: 'status' }, `Reading ${v.file.name}…`));
    try {
      const i = await probe(v.file, p => { if (mine === token) panel.firstChild.textContent = `Fetching the video engine, ${Math.round(p * 100)}%`; });
      if (mine !== token) return;
      if (!i.vcodec) throw Object.assign(new Error('This file has sound but no picture. Use File Converter for sound files.'), { friendly: true });
      info = i;
      for (const f in CONTAINERS) codecs[f] ||= await videoCodecs(f), sounds[f] ||= await audioCodecs(f);
    } catch (e) { if (mine === token) { it = null; draw(); panel.prepend(problem(explain(e))); } return; }
    o = { format: 'mp4', short: 0, fps: 0, quality: 1, abitrate: 128000, start: 0, end: info.duration };
    setFormat('mp4');
    src = link(v.file);
    player.src = src;
    player.onerror = async () => { // The browser cannot play this one, so show a still instead.
      if (mine !== token || !player.isConnected) return;
      const still = h('div', { class: 'noplay' }, h('p', { class: 'hint' }, 'This browser cannot play the original. Use “Preview” to see the converted result.'));
      player.replaceWith(still);
      try { still.prepend(h('img', { src: link(await stillFrame(v.file, 0, null, 480)), alt: 'First frame of the video' })); } catch { /* the message is enough */ }
    };
    draw();
  }
  function setFormat(f) { o.format = f; const c = CONTAINERS[f]; o.vcodec = codecs[f][0]; o.acodec = info.acodec && sounds[f].length ? sounds[f][0] : 'none'; }

  const settings = () => ({ format: o.format, vcodec: o.vcodec, acodec: o.acodec === 'none' ? null : o.acodec, short: o.short, fps: o.fps, quality: o.quality, abitrate: o.abitrate });
  function draw() {
    if (!it) return panel.replaceChildren(dropper({ title: 'Drop a video', hint: 'MP4, MOV, MKV, WebM, AVI and most others', accept: 'video/*,.mkv,.avi,.flv,.wmv,.ts,.mts,.m2ts,.vob', onfiles: receive }));
    const c = CONTAINERS[o.format], gif = o.format === 'gif', copy = o.vcodec === 'copy', short = Math.min(info.width, info.height), stale = () => compare.replaceChildren();
    const set = (k, redraw) => v => { o[k] = typeof o[k] === 'number' ? +v : v; stale(); if (redraw) { const id = document.activeElement?.id; draw(); id && document.getElementById(id)?.focus(); } };
    const compare = h('div', { class: 'compare', 'aria-live': 'polite' });
    const len = h('output', {}), paint = () => (len.textContent = `Keeping ${clock(o.end - o.start)} of ${clock(info.duration)}`);
    const a = slider({ label: 'Start', id: 'trim-start', min: 0, max: info.duration, step: 0.1, value: o.start, show: clock, oninput(v) { o.start = Math.min(v, o.end - 0.2); a.set(o.start); player.currentTime = o.start; paint(); stale(); } });
    const b = slider({ label: 'End', id: 'trim-end', min: 0, max: info.duration, step: 0.1, value: o.end, show: clock, oninput(v) { o.end = Math.max(v, o.start + 0.2); b.set(o.end); player.currentTime = Math.max(0, o.end - 0.05); paint(); stale(); } });
    paint();
    const media = panel.querySelector('.noplay') || player;
    const left = h('div', { class: 'watch' }, h('p', { class: 'name' }, it.file.name),
      h('p', { class: 'hint' }, `${info.width} × ${info.height}, ${info.fps ? +info.fps.toFixed(2) + ' frames a second, ' : ''}${(info.vcodec || '').toUpperCase()}${info.acodec ? ' with ' + info.acodec.toUpperCase() + ' sound' : ', no sound'}, ${size(it.file.size)}`),
      media, h('fieldset', { class: 'trim' }, h('legend', {}, 'Trim'), a, b, len),
      h('div', { class: 'preview-bar' }, h('button', { type: 'button', class: 'btn quiet', id: 'video-preview', onclick: () => preview(compare) }, 'Preview 4 seconds'), h('p', { class: 'hint' }, 'Converts a short piece from where the video is paused, so you can judge quality, size and time.')), compare);
    const sizes = [[0, `Same as original (${short}p)`], ...[2160, 1440, 1080, 720, 480, 360, 240].filter(s => s < short).map(s => [s, s + 'p'])];
    const rates = gif ? [[0, '12 (usual for GIF)'], [8, '8'], [15, '15'], [20, '20'], [25, '25']] : [[0, `Same as original (${+(info.fps || 0).toFixed(2)})`], [24, '24, film look'], [25, '25, European TV'], [30, '30, standard'], [50, '50'], [60, '60, smooth motion'], [15, '15, small file']];
    const right = h('div', { class: 'settings' },
      choices({ name: 'format', legend: 'Format', value: o.format, options: FMT.map(([v, note]) => ({ value: v, label: v.toUpperCase(), note })), onpick: v => { setFormat(v); draw(); panel.querySelector('.settings input:checked')?.focus(); } }),
      !copy && choices({ name: 'quality', legend: 'Quality', cls: 'row', value: o.quality, options: [{ value: 0, label: 'High' }, { value: 1, label: 'Medium' }, { value: 2, label: 'Small file' }], onpick: set('quality') }),
      !gif && select({ label: 'Video codec', id: 'vcodec', value: o.vcodec, options: [...codecs[o.format], 'copy'].map(v => [v, VC[v]]), onpick: v => { if (v === 'copy' && o.acodec === 'opus') o.acodec = 'copy'; set('vcodec', true)(v); }, hint: copy && 'Picture size and frame rate stay as they are. Trims land on the nearest key frame.' }),
      !copy && h('div', { class: 'cols' }, select({ label: 'Picture size', id: 'vsize', value: o.short, options: sizes, onpick: set('short') }), select({ label: 'Frame rate', id: 'vfps', value: o.fps, options: rates, onpick: set('fps'), hint: !gif && 'A higher rate than the original repeats frames. It does not add smoothness.' })),
      !gif && (info.acodec ? h('div', { class: 'cols' }, select({ label: 'Audio codec', id: 'acodec', value: o.acodec, options: [...sounds[o.format].filter(v => !copy || v !== 'opus'), 'copy', 'none'].map(v => [v, AC[v]]), onpick: set('acodec', true) }), !['none', 'copy', 'flac', 'pcm'].includes(o.acodec) && select({ label: 'Sound quality', id: 'abitrate', value: o.abitrate, options: [[64000, '64 kbps, speech'], [96000, '96 kbps'], [128000, '128 kbps, standard'], [192000, '192 kbps, music'], [256000, '256 kbps, best']], onpick: set('abitrate') })) : h('p', { class: 'hint' }, 'This video has no sound.')),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn big', id: 'video-go', onclick: go }, `Convert to ${o.format.toUpperCase()}`), h('button', { type: 'button', class: 'btn quiet', onclick: () => { player.pause(); it = null; out.replaceChildren(); draw(); } }, 'Choose another video')));
    panel.replaceChildren(h('div', { class: 'bench' }, left, right));
  }

  async function preview(host) {
    const s = settings(), total = o.end - o.start, length = Math.min(4, total);
    player.pause();
    const at = Math.max(o.start, Math.min(player.currentTime || 0, o.end - length)), t0 = performance.now(), mine = token;
    const r = await working(host, 'Making the preview', async cb => {
      let loaded = 0;
      const from = performance.now(), job = { ...cb, onLoad: p => { cb.onLoad(p); loaded = performance.now() - from; } };
      const blob = await convertMedia(it.file, info, { ...s, start: at, length }, job);
      const secs = (performance.now() - from - loaded) / 1000;
      // Formats the browser cannot play are shown through a high-quality stand-in.
      let show = blob, stand = false;
      if (s.format !== 'gif' && !(await plays(blob))) { stand = true; const f = new File([blob], 'p.' + s.format); show = await convertMedia(f, await probe(f), { format: 'mp4', vcodec: 'h264', acodec: 'aac', quality: 0 }, cb); }
      return { blob, show, stand, secs };
    });
    if (!r || mine !== token) return;
    const est = (r.blob.size / length) * total, view = s.format === 'gif' ? h('img', { src: link(r.show), alt: 'Preview of the GIF' }) : h('video', { src: link(r.show), controls: true, playsInline: true, autoplay: true, muted: true, loop: true });
    host.replaceChildren(h('figure', {}, view, h('figcaption', {}, h('strong', {}, total <= length ? size(r.blob.size) : `Full video: about ${size(est)}`), h('span', { class: 'hint' }, `Original is ${size(it.file.size)}. Converting it all takes about ${wait((r.secs / length) * total)}.`), r.stand && h('span', { class: 'hint' }, `Browsers cannot play this ${s.format.toUpperCase()}, so you are seeing a copy of it.`))));
    host.scrollIntoView({ block: 'nearest' });
  }
  const plays = blob => new Promise(ok => { const v = document.createElement('video'), u = URL.createObjectURL(blob), end = r => { URL.revokeObjectURL(u); ok(r); }; v.muted = true; v.preload = 'auto'; v.onloadeddata = () => end(v.videoWidth > 0); v.onerror = () => end(false); setTimeout(() => ok(false), 4000); v.src = u; });

  async function go() {
    player.pause();
    const s = settings(), file = it.file;
    panel.inert = true;
    const blob = await working(out, `Converting to ${s.format.toUpperCase()}`, cb => convertMedia(file, info, { ...s, start: o.start, length: o.end - o.start }, cb));
    panel.inert = false;
    if (blob) { out.replaceChildren(results([{ name: `${base(file.name)}${s.format === it.type ? '-new' : ''}.${s.format}`, blob, note: `The original is ${size(file.size)}.` }])); out.scrollIntoView({ block: 'nearest' }); }
  }
  draw();
  return { el: h('div', { class: 'tool wide' }, head('Video Converter', 'Choose the format, codecs and frame rate yourself. Check a short preview before converting the whole thing.'), panel, out), receive };
}
