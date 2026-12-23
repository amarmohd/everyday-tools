// Suggestions: a short form, sent to worker/index.js. The only thing on this site that sends anything.
import { h, fill } from '../util.js';
import { head, problem } from '../ui.js';
import { open } from '../main.js';

const ISSUES = 'https://github.com/amarmohd/everyday-tools/issues/new';

export default function suggest() {
  const tool = h('input', { type: 'text', id: 'suggest-tool', name: 'tool', maxLength: 120, autocomplete: 'off', 'aria-describedby': 'suggest-eg' });
  const why = h('textarea', { id: 'suggest-why', name: 'why', rows: 4, maxLength: 1000 });
  const trap = h('input', { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off' });
  const missing = h('p', { class: 'missing', id: 'suggest-missing', role: 'alert' });
  const send = h('button', { type: 'submit', class: 'btn big' }, 'Send suggestion');
  const note = h('div'), panel = h('div', { class: 'panel' });

  const form = h('form', { class: 'stack', noValidate: true, async onsubmit(e) {
    e.preventDefault();
    if (send.disabled) return;
    fill(note);
    if (!tool.value.trim()) {
      missing.textContent = 'Write a few words about the tool first.';
      tool.setAttribute('aria-invalid', 'true');
      return tool.focus();
    }
    send.disabled = true;
    send.textContent = 'Sending…';
    let status = 0;
    try {
      const r = await fetch('/api/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: tool.value, why: why.value, website: trap.value }), signal: AbortSignal.timeout(15000) });
      status = r.ok && !(await r.json().catch(() => ({}))).ok ? 404 : r.status;
    } catch { /* status stays 0 */ }
    send.disabled = false;
    send.textContent = 'Send suggestion';
    if (status === 200) return thanks();
    if (status === 429) return fill(note, problem('That was a lot of suggestions at once. Wait a minute, then send it again.'));
    const link = `${ISSUES}?title=${encodeURIComponent('Tool idea: ' + tool.value.trim())}&body=${encodeURIComponent(why.value.trim())}`;
    fill(note, problem('Your suggestion was not sent. Your words are still here, so you can try again.'),
      h('p', { class: 'other' }, 'Or ', h('a', { href: link, target: '_blank', rel: 'noopener' }, 'post it on GitHub'), ', where anyone can read it. You need a GitHub account.'));
  } },
    h('div', { class: 'field' }, h('label', { htmlFor: 'suggest-tool' }, 'What tool should we add?'), tool, h('p', { class: 'hint', id: 'suggest-eg' }, 'For example: remove the background from a photo'), missing),
    h('div', { class: 'field' }, h('label', { htmlFor: 'suggest-why' }, 'What would you use it for? ', h('span', { class: 'hint' }, '(optional)')), why),
    h('div', { class: 'trap', 'aria-hidden': 'true' }, h('label', {}, 'Leave this empty', trap)),
    h('div', { class: 'send' }, send, h('p', { class: 'hint' }, 'Only what you type here is sent. Please leave out names and other private details.')),
    note);
  tool.addEventListener('input', () => { missing.textContent = ''; tool.removeAttribute('aria-invalid'); });

  function thanks() {
    form.reset();
    const title = h('h2', { tabIndex: -1 }, 'Thank you. Your suggestion was sent.');
    fill(panel, h('div', { class: 'stack' }, title, h('p', {}, 'It will help decide what to add next.'),
      h('div', {}, h('button', { type: 'button', class: 'btn quiet', onclick() { fill(panel, form); tool.focus(); } }, 'Suggest another tool'))));
    title.focus();
  }
  fill(panel, form);
  // A file dropped here belongs on the start page.
  return { el: h('div', { class: 'tool' }, head('Suggest a tool', 'Is something missing? Tell us what would help you.'), panel), receive: items => open('home', items) };
}
