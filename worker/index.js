// The only server code: it receives the suggestions form and sends the How it works video in parts. Everything else is served as plain files,
// and people's own files never come here.
const MAX = { tool: 120, why: 1000 };
const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

// Browsers ask for a video piece by piece, and Safari plays nothing without it. Cloudflare's file serving
// always answers with the whole file, so cut out the piece here.
async function part(request, env) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  const whole = () => env.ASSETS.fetch(request);
  if (request.method !== 'GET' || !range || (!range[1] && !range[2])) return whole();
  const file = await env.ASSETS.fetch(new Request(request.url));
  if (file.status !== 200) return file;
  const headers = new Headers(file.headers), since = request.headers.get('if-range');
  headers.set('accept-ranges', 'bytes');
  if (since && since !== headers.get('etag')) return new Response(file.body, { headers });
  const bytes = new Uint8Array(await file.arrayBuffer()), size = bytes.length;
  const from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const to = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  headers.delete('content-length');
  if (from > to) { headers.set('content-range', `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  headers.set('content-range', `bytes ${from}-${to}/${size}`);
  return new Response(bytes.subarray(from, to + 1), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/media/')) return part(request, env);
    if (url.pathname !== '/api/suggest') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    // Only our own page may post here.
    if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) return reply(403, { error: 'origin' });
    const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return reply(429, { error: 'busy' });
    if (!(Number(request.headers.get('content-length')) <= 10000)) return reply(413, { error: 'long' });
    let data;
    try { data = await request.json(); } catch { return reply(400, { error: 'json' }); }
    const tool = clean(data?.tool, MAX.tool), why = clean(data?.why, MAX.why);
    if (!tool) return reply(400, { error: 'empty' });
    // People never see this field, so only a bot fills it in. Say yes and keep nothing.
    if (data.website) return reply(200, { ok: true });
    // Keys sort by time. No address, name or device is stored.
    const key = `${new Date().toISOString().slice(0, 19)}Z ${crypto.randomUUID().slice(0, 8)}`;
    try { await env.SUGGESTIONS.put(key, why ? `${tool}\n\nUsed for: ${why}` : tool); } catch { return reply(503, { error: 'store' }); }
    return reply(200, { ok: true });
  },
};
