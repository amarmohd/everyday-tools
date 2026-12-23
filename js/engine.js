// ffmpeg, compiled to WebAssembly, in a worker. Every job gets a fresh worker so
// that memory is returned and a cancelled job can simply be stopped.
import { url, aborted, friendly } from './util.js';

const WORKER = `
let core;
onmessage = async ({ data }) => {
  const { module, args, inputs, outputs, fonts } = data;
  try {
    const log = [];
    core = await createFFmpegCore({
      mainScriptUrlOrBlob: 'x#' + btoa(JSON.stringify({ wasmURL: 'x', workerURL: 'x' })),
      instantiateWasm(imports, done) { WebAssembly.instantiate(module, imports).then(i => done(i)); return {}; },
    });
    core.setLogger(({ message }) => {
      const t = /^out_time_us=(\\d+)/.exec(message);
      if (t) postMessage({ time: t[1] / 1e6 });
      else if (!/^\\w+=/.test(message)) { log.push(message); if (log.length > 400) log.shift(); }
    });
    core.FS.mkdir('/in');
    core.FS.mount(core.FS.filesystems.WORKERFS, { blobs: inputs.map(i => ({ name: i.name, data: i.blob })) }, '/in');
    const code = core.exec('-hide_banner', '-nostats', '-progress', 'pipe:1', ...args);
    const files = [];
    for (const o of outputs) {
      try { const d = core.FS.readFile(o); core.FS.unlink(o); files.push(d); } catch { files.push(null); }
    }
    postMessage({ done: true, code, files, log }, files.filter(Boolean).map(f => f.buffer));
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};`;

const PACKED = 10188372, PLAIN = 32129114; // bytes, for the progress bar
let ready;
const listeners = new Set();

/** Downloads (once) and compiles the engine. onLoad gets 0..1. */
export function loadEngine(onLoad) {
  if (onLoad) listeners.add(onLoad);
  ready ||= (async () => {
    const js = await (await fetch(url('vendor/ffmpeg-core.js'))).text();
    // The packed copy is a third of the size, but some hosts refuse .gz files.
    let res = await fetch(url('vendor/ffmpeg-core.wasm.gz')).catch(() => null), total = PACKED;
    if (!res?.ok) { res = await fetch(url('vendor/ffmpeg-core.wasm')); total = PLAIN; }
    if (!res.ok) throw new Error('engine download failed');
    const parts = [];
    let got = 0;
    for (const r = res.body.getReader(); ;) {
      const { done, value } = await r.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      listeners.forEach(f => f(Math.min(1, got / total)));
    }
    let blob = new Blob(parts);
    // Some servers unpack .gz on the way; only unpack here if still packed.
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] === 0x1f && head[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
    const module = await WebAssembly.compile(await blob.arrayBuffer());
    return { module, src: URL.createObjectURL(new Blob([js, WORKER], { type: 'text/javascript' })) };
  })().catch(e => { ready = null; console.warn(e); throw friendly('The video engine could not be fetched. Check your connection and try again. Pictures and PDFs still work.'); });
  return ready.finally(() => listeners.delete(onLoad));
}

/** Runs one ffmpeg command. inputs: [{name, blob}] appear under /in/. Resolves {code, files, log}. */
export async function ffmpeg({ args, inputs = [], outputs = [], onTime, onLoad, signal }) {
  const { module, src } = await loadEngine(onLoad);
  if (signal?.aborted) throw aborted();
  return new Promise((ok, no) => {
    const w = new Worker(src);
    const end = (f, v) => { w.terminate(); signal?.removeEventListener('abort', stop); f(v); };
    const stop = () => end(no, aborted());
    signal?.addEventListener('abort', stop);
    w.onerror = e => end(no, new Error(e.message || 'engine stopped'));
    w.onmessage = ({ data }) => {
      if (data.time != null) onTime?.(data.time);
      else if (data.error) end(no, new Error(data.error));
      else end(ok, data);
    };
    w.postMessage({ module, args, inputs, outputs });
  });
}

/** As ffmpeg(), but fails unless the first output has content. */
export async function make(job, type) {
  const r = await ffmpeg(job);
  if (r.code !== 0 || !r.files[0]?.length) throw new Error('ffmpeg: ' + r.log.slice(-6).join(' | '));
  return new Blob([r.files[0]], { type });
}
