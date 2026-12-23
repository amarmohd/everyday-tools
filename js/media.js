// Video and audio. Two routes to the same result:
//   fast: the browser's own encoder (often the graphics chip), through mediabunny
//   slow: ffmpeg in WebAssembly, which handles nearly everything
// convertMedia() tries the fast route when it can do the job, else falls back.
import { ffmpeg, make } from './engine.js';
import { decode, encode } from './image.js';
import { ext, friendly, aborted, isAbort } from './util.js';

const TYPE = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', gif: 'image/gif', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };

// What each video container can hold. First entry is the default.
export const CONTAINERS = {
  mp4: { video: ['h264', 'h265'], audio: ['aac', 'mp3'] },
  webm: { video: ['vp9', 'vp8'], audio: ['opus', 'vorbis'] },
  mov: { video: ['h264', 'h265'], audio: ['aac', 'mp3', 'pcm'] },
  mkv: { video: ['h264', 'h265', 'vp9'], audio: ['aac', 'opus', 'mp3', 'vorbis', 'flac'] },
  avi: { video: ['mpeg4', 'h264'], audio: ['mp3', 'pcm'] },
  gif: { video: ['gif'], audio: [] },
};
// No H.265, VP9 or Opus here: in this ffmpeg build x265 hangs and the other two crash
// the tab, so they are only offered when the browser itself can write them.
const VENC = { h264: 'libx264', vp8: 'libvpx', mpeg4: 'mpeg4' };
const AENC = { aac: 'aac', mp3: 'libmp3lame', vorbis: 'libvorbis', flac: 'flac', pcm: 'pcm_s16le' };
const FAST_V = { h264: 'avc', h265: 'hevc', vp9: 'vp9', vp8: 'vp8' };
const FAST_C = new Set(['mp4', 'mov', 'webm', 'mkv']);
const NAMES = { avc: 'h264', hevc: 'h265', 'pcm-s16': 'pcm', mp4a: 'aac' };

let mb;
const bunny = () => (mb ||= import('../vendor/mediabunny.min.js'));
const inName = file => 'a.' + (ext(file.name).replace(/\W/g, '') || 'bin');

/** {duration, width, height, fps, vcodec, acodec} for any media file. */
export async function probe(file, onLoad) {
  try {
    const m = await bunny(), input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    if (!v && !a) throw 0;
    const o = { duration: await input.computeDuration() };
    if (v) {
      o.width = await v.getDisplayWidth(); o.height = await v.getDisplayHeight();
      o.vcodec = await v.getCodec(); o.vcodec = NAMES[o.vcodec] || o.vcodec;
      o.fps = Math.round((await v.computePacketStats(120)).averagePacketRate * 100) / 100;
    }
    if (a) { o.acodec = await a.getCodec(); o.acodec = NAMES[o.acodec] || o.acodec; }
    if (o.duration > 0 && (!v || o.width)) return o;
  } catch { /* ask ffmpeg instead */ }
  const n = inName(file), { log } = await ffmpeg({ args: ['-i', '/in/' + n], inputs: [{ name: n, blob: file }], onLoad });
  const t = log.join('\n'), d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  const v = /Stream #.*Video: (\w+).*?, (\d{2,5})x(\d{2,5})/.exec(t), a = /Stream #.*Audio: (\w+)/.exec(t);
  if (!v && !a) throw friendly('No picture or sound was found in this file. It may be damaged.');
  const o = { duration: d ? d[1] * 3600 + d[2] * 60 + +d[3] : 0 };
  if (v) {
    const turned = /rotation of -?90/.test(t);
    o.vcodec = v[1] === 'hevc' ? 'h265' : v[1]; o.width = +v[turned ? 3 : 2]; o.height = +v[turned ? 2 : 3];
    o.fps = +(/([\d.]+) fps/.exec(t)?.[1] || 30);
  }
  if (a) o.acodec = a[1];
  return o;
}

const NATIVE_ONLY = ['h265', 'vp9'];
const native = async c => typeof VideoEncoder !== 'undefined' && (await bunny()).canEncodeVideo(FAST_V[c], { width: 1280, height: 720, bitrate: 2e6 }).catch(() => false);
const canOpus = async () => typeof AudioEncoder !== 'undefined' && (await bunny()).canEncodeAudio('opus', { numberOfChannels: 2, sampleRate: 48000, bitrate: 96000 }).catch(() => false);
export const audioCodecs = async format => { const ok = await canOpus(); return CONTAINERS[format].audio.filter(c => c !== 'opus' || ok); };
/** Video codecs this browser can really produce for a container. */
export async function videoCodecs(format) {
  const out = [];
  for (const c of CONTAINERS[format].video) if (!NATIVE_ONLY.includes(c) || (await native(c))) out.push(c);
  return out;
}

const CRF = { h264: [19, 23, 29], vp8: [8, 14, 26] };
/** Sensible bits per second for a picture size; quality 0 best … 2 smallest. */
export function pickBitrate({ width, height, fps, vcodec, quality }) {
  const b = [9e6, 5e6, 2.2e6][quality] * ((width * height) / 2073600) ** 0.75 * (Math.min(fps, 60) / 30) ** 0.5;
  return Math.round(b * (vcodec === 'h265' || vcodec === 'vp9' ? 0.65 : 1));
}

/** Works out the final picture size and frame rate from what was asked. */
function plan(info, o) {
  let { width: w, height: hh } = info;
  const short = Math.min(w, hh);
  if (o.short && o.short < short) { w *= o.short / short; hh *= o.short / short; }
  return { w: Math.max(2, Math.round(w / 2) * 2), h: Math.max(2, Math.round(hh / 2) * 2), fps: o.fps || info.fps || 30 };
}

async function fast(file, info, o, cb) {
  if (typeof VideoEncoder === 'undefined' || !FAST_C.has(o.format) || !FAST_V[o.vcodec]) return null;
  const m = await bunny(), { w, h: hh, fps } = plan(info, o), codec = FAST_V[o.vcodec];
  let bitrate = o.vbitrate || pickBitrate({ width: w, height: hh, fps, vcodec: o.vcodec, quality: o.quality });
  // Never spend more than the original did: it cannot add quality.
  if (!o.vbitrate) bitrate = Math.min(bitrate, Math.max(150e3, (file.size * 8) / info.duration));
  if (!(await m.canEncodeVideo(codec, { width: w, height: hh, bitrate }))) return null;
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  if (!(await input.canRead())) return null;
  const vt = await input.getPrimaryVideoTrack();
  if (!vt || !(await vt.canDecode())) return null;
  const wantSound = o.acodec && info.acodec;
  const own = wantSound && ['aac', 'opus', 'mp3', 'vorbis', 'flac'].includes(o.acodec) && (await m.canEncodeAudio(o.acodec, { numberOfChannels: 2, sampleRate: 48000, bitrate: o.abitrate }).catch(() => false));
  if (o.acodec === 'opus' && wantSound && !own) return null;
  const F = { mp4: m.Mp4OutputFormat, mov: m.MovOutputFormat, webm: m.WebMOutputFormat, mkv: m.MkvOutputFormat }[o.format];
  const target = new m.BufferTarget(), output = new m.Output({ format: new F(o.format === 'mp4' || o.format === 'mov' ? { fastStart: 'in-memory' } : {}), target });
  const conv = await m.Conversion.init({
    input, output, tracks: 'primary', showWarnings: false,
    video: { codec, bitrate, width: w, height: hh, fit: 'fill', forceTranscode: true, allowRotationMetadata: false, ...(o.fps ? { frameRate: o.fps } : {}) },
    audio: own ? { codec: o.acodec, bitrate: o.abitrate, forceTranscode: true, numberOfChannels: 2, sampleRate: 48000 } : { discard: true },
    trim: { start: o.start || 0, end: (o.start || 0) + o.length },
  });
  if (!conv.isValid || !conv.utilizedTracks.includes(vt) || (own && conv.utilizedTracks.length < 2)) return null;
  const stop = () => conv.cancel();
  cb.signal?.addEventListener('abort', stop);
  conv.onProgress = p => cb.onProgress?.(p * (wantSound && !own ? 0.9 : 1));
  try { await conv.execute(); } finally { cb.signal?.removeEventListener('abort', stop); }
  if (cb.signal?.aborted) throw aborted();
  let blob = new Blob([target.buffer], { type: TYPE[o.format] });
  // A result that lost footage is worse than a slow one.
  const got = await new m.Input({ source: new m.BlobSource(blob), formats: m.ALL_FORMATS }).computeDuration();
  if (Math.abs(got - o.length) > Math.max(0.6, o.length * 0.03)) return null;
  if (wantSound && !own) {
    // This browser cannot write the sound format, so ffmpeg does the sound and leaves the picture alone.
    const n = 'src_' + inName(file), v = 'v.' + o.format, out = 'o.' + o.format;
    blob = await make({
      args: ['-i', '/in/' + v, '-ss', String(o.start || 0), '-t', String(o.length), '-i', '/in/' + n, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', ...sound(o), ...tail(o), out],
      inputs: [{ name: v, blob }, { name: n, blob: file }], outputs: [out], onLoad: cb.onLoad, signal: cb.signal,
    }, TYPE[o.format]);
  }
  return blob;
}

const sound = o => ['-c:a', AENC[o.acodec], ...(['flac', 'pcm'].includes(o.acodec) ? [] : ['-b:a', String(o.abitrate || 128000)]), '-ac', '2'];
const tail = o => (o.format === 'mp4' || o.format === 'mov' ? ['-movflags', '+faststart', ...(o.vcodec === 'h265' ? ['-tag:v', 'hvc1'] : [])] : []);

function slowArgs(info, o, n, out) {
  const cut = ['-ss', String(o.start || 0), '-t', String(o.length)];
  if (o.format === 'gif') {
    const p = plan(info, o);
    return [...cut, '-i', '/in/' + n, '-filter_complex', `[0:v:0]fps=${o.fps || 12},scale=${p.w}:${p.h}:flags=lanczos,split[a][b];[a]palettegen=max_colors=${[256, 128, 64][o.quality ?? 1]}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0', out];
  }
  const a = !o.acodec || !info.acodec ? ['-an'] : o.acodec === 'copy' ? ['-c:a', 'copy'] : sound(o);
  if (o.vcodec === 'copy') return [...cut, '-i', '/in/' + n, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', ...a, '-avoid_negative_ts', 'make_zero', ...tail({ ...o, vcodec: info.vcodec }), out];
  const p = plan(info, o), c = o.vcodec, crf = CRF[c]?.[o.quality ?? 1];
  let bits = o.vbitrate;
  if (!bits && c === 'mpeg4') bits = pickBitrate({ width: p.w, height: p.h, fps: p.fps, vcodec: c, quality: o.quality }) * 1.3;
  const rate = bits ? ['-b:v', String(Math.round(bits)), ...(o.vbitrate && c !== 'mpeg4' ? ['-maxrate', String(Math.round(bits * 1.4)), '-bufsize', String(Math.round(bits * 2))] : [])] : c === 'vp8' ? ['-crf', String(crf), '-b:v', String(pickBitrate({ width: p.w, height: p.h, fps: p.fps, vcodec: c, quality: o.quality }) * 1.5)] : ['-crf', String(crf)];
  const speed = c === 'h264' ? ['-preset', 'veryfast'] : c === 'vp8' ? ['-deadline', 'realtime', '-cpu-used', '5'] : [];
  return [...cut, '-i', '/in/' + n, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `scale=${p.w}:${p.h},setsar=1${o.fps ? `,fps=${o.fps}` : ''}`, '-c:v', VENC[c], ...speed, ...rate, '-pix_fmt', 'yuv420p', ...a, ...tail(o), out];
}

/**
 * o: {format, vcodec|'copy', acodec|'copy'|null, short, fps, quality 0-2, vbitrate, abitrate, start, length}
 * cb: {onProgress(0..1), onLoad(0..1), onRoute('fast'|'slow'), signal}
 */
export async function convertMedia(file, info, o, cb = {}) {
  o = { quality: 1, abitrate: 128000, start: 0, ...o };
  o.length = Math.min(o.length || Infinity, Math.max(0.1, info.duration - o.start)) || 1;
  if (o.vcodec !== 'copy' && o.acodec !== 'copy') {
    try {
      cb.onRoute?.('fast');
      const b = await fast(file, info, o, cb);
      if (b) return b;
    } catch (e) {
      if (cb.signal?.aborted || isAbort(e)) throw aborted();
      console.warn('Fast route failed, using ffmpeg', e);
    }
  }
  cb.onRoute?.('slow');
  if (NATIVE_ONLY.includes(o.vcodec) || (o.acodec === 'opus' && info.acodec && o.vcodec !== 'copy')) {
    // The browser can write these codecs but not read this file: pass through H.264 first.
    const mid = await convertMedia(file, info, { ...o, format: 'mp4', vcodec: 'h264', acodec: 'aac', quality: 0, vbitrate: 0, abitrate: 256000 }, { ...cb, onProgress: p => cb.onProgress?.(p * 0.7) });
    const f = new File([mid], 'mid.mp4');
    const b = await fast(f, await probe(f), { ...o, start: 0 }, { ...cb, onProgress: p => cb.onProgress?.(0.7 + p * 0.3) }).catch(e => { if (cb.signal?.aborted || isAbort(e)) throw aborted(); });
    if (b) return b;
    throw friendly('This browser cannot write that codec for this file. Choose a different video or audio codec.');
  }
  const n = inName(file), out = 'o.' + o.format;
  try {
    return await make({ args: slowArgs(info, o, n, out), inputs: [{ name: n, blob: file }], outputs: [out], onLoad: cb.onLoad, signal: cb.signal, onTime: t => cb.onProgress?.(Math.min(1, t / o.length)) }, TYPE[o.format]);
  } catch (e) {
    if (o.vcodec === 'copy' && !isAbort(e)) throw friendly(`The original picture or sound cannot be placed in ${o.format.toUpperCase()} as it is. Choose a codec instead of “Keep original”.`);
    throw e;
  }
}

async function toOpus(file, info, o, cb) {
  const m = await bunny();
  const run = async src => {
    const input = new m.Input({ source: new m.BlobSource(src), formats: m.ALL_FORMATS }), target = new m.BufferTarget();
    const conv = await m.Conversion.init({ input, output: new m.Output({ format: new m.OggOutputFormat(), target }), tracks: 'primary', showWarnings: false, video: { discard: true }, audio: { codec: 'opus', bitrate: o.abitrate || 96000, forceTranscode: true, numberOfChannels: 2, sampleRate: 48000 } });
    if (!conv.isValid || !conv.utilizedTracks.length) throw new Error('cannot read');
    const stop = () => conv.cancel();
    cb.signal?.addEventListener('abort', stop);
    conv.onProgress = p => cb.onProgress?.(p);
    await conv.execute();
    return new Blob([target.buffer], { type: TYPE.opus });
  };
  try { return await run(file); } catch {
    if (cb.signal?.aborted) throw aborted();
    return run(new File([await convertAudio(file, info, { format: 'wav' }, cb)], 'a.wav'));
  }
}

/** Sound only: from audio files, or out of a video. */
export async function convertAudio(file, info, o, cb = {}) {
  if (!info.acodec) throw friendly('This video has no sound to save.');
  if (o.format === 'opus') return toOpus(file, info, o, cb);
  const n = inName(file), out = 'o.' + o.format, c = { mp3: 'mp3', wav: 'pcm', m4a: 'aac', ogg: 'vorbis', flac: 'flac' }[o.format];
  const chans = o.mono ? ['-ac', '1'] : [];
  // Low bitrates need a lower sample rate, or MP3 refuses them.
  const rate = c === 'mp3' && o.abitrate < 56000 ? ['-ar', '22050'] : [];
  return make({
    args: ['-i', '/in/' + n, '-vn', '-map', '0:a:0', '-c:a', AENC[c], ...(c === 'pcm' || c === 'flac' ? [] : ['-b:a', String(o.abitrate || 192000)]), ...chans, ...rate, out],
    inputs: [{ name: n, blob: file }], outputs: [out], onLoad: cb.onLoad, signal: cb.signal, onTime: t => cb.onProgress?.(Math.min(1, t / info.duration)),
  }, TYPE[o.format]);
}

/** One frame as a JPG. Goes through PNG because this ffmpeg build crashes in its own JPG encoder. */
export async function stillFrame(file, at = 0, onLoad, short) {
  const n = inName(file);
  const png = await make({ args: ['-ss', String(at), '-i', '/in/' + n, '-frames:v', '1', ...(short ? ['-vf', `scale=-2:${short}`] : []), 'o.png'], inputs: [{ name: n, blob: file }], outputs: ['o.png'], onLoad }, 'image/png');
  return encode(await decode(png, 'png'), 'jpg', 0.92);
}

/** Smaller video. level 0-2, or target bytes. Re-tries until it is under the target. */
export async function shrinkVideo(file, info, { level, target }, cb = {}) {
  const format = 'mp4', short = Math.min(info.width, info.height), vcodec = 'h264';
  if (!target) {
    const cap = Math.min(short, [1080, 1080, 720][level]), k = cap / short;
    // Always aim below what the original spends, so that the result really is smaller.
    const spent = (file.size * 8) / info.duration, usual = pickBitrate({ width: info.width * k, height: info.height * k, fps: info.fps || 30, vcodec, quality: level });
    const vbitrate = Math.round(Math.max(60e3, Math.min(usual, spent * [0.7, 0.45, 0.28][level])));
    return { blob: await convertMedia(file, info, { format, vcodec, acodec: 'aac', vbitrate, short: cap, abitrate: [160e3, 128e3, 96e3][level] }, cb) };
  }
  let total = ((target * 8) / info.duration) * 0.95, last;
  for (let i = 0; i < 4; i++) {
    const abitrate = info.acodec ? Math.max(24e3, Math.min(128e3, total * 0.15)) : 0;
    const vbitrate = Math.round(Math.max(20e3, total - abitrate));
    // Fewer, cleaner pixels look better than many starved ones.
    const fps = info.fps > 31 && vbitrate < 1.5e6 ? 30 : 0, rate = fps || info.fps || 30;
    const steps = [2160, 1440, 1080, 720, 540, 480, 360, 240, 180, 144].filter(s => s < short);
    let s = short;
    while (steps.length && vbitrate / (info.width * info.height * (s / short) ** 2 * rate) < 0.045) s = steps.shift();
    const blob = await convertMedia(file, info, { format, vcodec, acodec: 'aac', short: s, fps, vbitrate, abitrate: Math.round(abitrate) }, { ...cb, onProgress: p => cb.onProgress?.(p, i) });
    if (!last || blob.size < last.size) last = blob;
    if (blob.size <= target) return { blob, short: s };
    total *= Math.min(0.92, (target / blob.size) * 0.94);
    if (vbitrate <= 20e3) break;
  }
  return { blob: last, missed: true };
}

export async function shrinkAudio(file, info, { level, target }, cb = {}) {
  if (!target) return { blob: await convertAudio(file, info, { format: 'mp3', abitrate: [160e3, 112e3, 64e3][level] }, cb) };
  const want = ((target * 8) / info.duration) * 0.97;
  const rates = [320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32, 24, 16].map(k => k * 1000);
  let i = rates.findIndex(r => r <= want);
  if (i < 0) i = rates.length - 1;
  for (; ; i++) {
    const blob = await convertAudio(file, info, { format: 'mp3', abitrate: rates[i], mono: rates[i] < 64000 }, cb);
    if (blob.size <= target) return { blob };
    if (i >= rates.length - 1) return { blob, missed: true };
  }
}
