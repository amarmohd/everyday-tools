// QR Code Maker: a link, Wi-Fi, contact or text as a code to print or share.
import { h, fill, save, toast } from '../util.js';
import { choices, head, problem } from '../ui.js';
import { canvas, encode } from '../image.js';
import { open } from '../main.js';
import qrcode from '../../vendor/qrcode.js';

qrcode.stringToBytes = s => [...new TextEncoder().encode(s)];
const KINDS = [{ value: 'link', label: 'Link', note: 'Opens a website' }, { value: 'wifi', label: 'Wi-Fi', note: 'Joins your network' }, { value: 'contact', label: 'Contact', note: 'Saves your details' }, { value: 'text', label: 'Text', note: 'Shows a message' }];
const FIELDS = {
  link: [['url', 'Web address', 'example.com']],
  wifi: [['ssid', 'Network name'], ['pass', 'Password', '', 'Leave it empty if the network has no password.']],
  contact: [['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['org', 'Company'], ['site', 'Website']],
  text: [['text', 'Your text']],
};
const EDGE = 4; // The quiet border scanners need, in squares.
const wifi = s => s.replace(/([\\;,:"])/g, '\\$1'), card = s => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
const address = s => (/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s) ? s : 'https://' + s);
const light = hex => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05); };

function contents(kind, v) {
  const t = k => (v[k] || '').trim();
  if (kind === 'link') return t('url') && address(t('url'));
  if (kind === 'text') return (v.text || '').trim();
  if (kind === 'wifi') return v.ssid ? `WIFI:T:${v.pass ? 'WPA' : 'nopass'};S:${wifi(v.ssid)};${v.pass ? `P:${wifi(v.pass)};` : ''}${v.hidden ? 'H:true;' : ''};` : '';
  if (!t('name')) return '';
  const words = t('name').split(/\s+/), last = words.length > 1 ? words.pop() : '';
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${card(last)};${card(words.join(' '))};;;`, `FN:${card(t('name'))}`, t('org') && `ORG:${card(t('org'))}`, t('phone') && `TEL;TYPE=CELL:${card(t('phone'))}`, t('email') && `EMAIL:${card(t('email'))}`, t('site') && `URL:${address(t('site'))}`, 'END:VCARD'].filter(Boolean).join('\r\n');
}

export default function () {
  let kind = 'link', ink = '#1f1a17', code = null;
  const v = {}, form = h('div', { class: 'stack' }), shown = h('div', { class: 'qr' }), says = h('p', { class: 'hint', role: 'status' }), warn = h('div');
  const png = h('button', { type: 'button', class: 'btn', id: 'qr-png', onclick: savePng }, 'Save PNG'), svg = h('button', { type: 'button', class: 'btn quiet', id: 'qr-svg', onclick: () => save(new Blob([drawing()], { type: 'image/svg+xml' }), name() + '.svg') }, 'Save SVG');
  const name = () => ({ link: 'qr-link', wifi: 'qr-wifi', contact: 'qr-contact', text: 'qr-text' })[kind];

  function drawing() {
    const n = code.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) { let w = 1; while (x + w < n && code.isDark(y, x + w)) w++; d += `M${x + EDGE} ${y + EDGE}h${w}v1h-${w}z`; x += w; }
    const s = n + EDGE * 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s * 10}" height="${s * 10}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${s}v${s}H0z"/><path fill="${ink}" d="${d}"/></svg>`;
  }
  async function savePng() {
    const n = code.getModuleCount(), k = Math.ceil(1200 / (n + EDGE * 2)), c = canvas((n + EDGE * 2) * k, (n + EDGE * 2) * k), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = ink;
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (code.isDark(r, q)) x.fillRect((q + EDGE) * k, (r + EDGE) * k, k, k);
    save(await encode(c, 'png'), name() + '.png');
  }
  function make() {
    const text = contents(kind, v);
    code = null;
    let bad = '';
    if (text) try { code = qrcode(0, 'M'); code.addData(text, 'Byte'); code.make(); } catch { code = null; bad = 'That is too much for one QR code. Shorten it, or link to a page instead.'; }
    if (code) shown.innerHTML = drawing(); else shown.replaceChildren(h('p', { class: 'hint' }, 'Your code appears here'));
    shown.setAttribute('role', 'img');
    shown.setAttribute('aria-label', code ? 'Your QR code' : 'No code yet');
    png.disabled = svg.disabled = !code;
    says.textContent = !code ? '' : kind === 'link' ? `Opens ${text}` : kind === 'wifi' ? `Joins “${v.ssid}”. Anyone who scans it can join.` : kind === 'contact' ? `Adds ${v.name.trim()} to contacts` : 'Shows your text';
    fill(warn, bad ? problem(bad) : light(ink) < 4.5 ? problem('This colour is too light to scan well. Choose a darker one.') : code?.getModuleCount() > 73 && h('p', { class: 'hint' }, 'This code holds a lot, so its squares are small. Print it large, or shorten the text.'));
  }
  function fields() {
    fill(form, FIELDS[kind].map(([k, label, ph, hint]) => h('div', { class: 'field' }, h('label', { htmlFor: 'qr-' + k }, label),
      k === 'text' ? h('textarea', { id: 'qr-text', rows: 4, value: v[k] || '', oninput: e => { v[k] = e.target.value; make(); } }) : h('input', { type: 'text', id: 'qr-' + k, value: v[k] || '', placeholder: ph || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, oninput: e => { v[k] = e.target.value; make(); } }), hint && h('p', { class: 'hint' }, hint))),
      kind === 'wifi' && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!v.hidden, onchange: e => { v.hidden = e.target.checked; make(); } }), h('span', {}, 'This network is hidden', h('span', { class: 'hint' }, 'It does not show up in the list of networks.'))));
    make();
  }
  fields();
  return {
    el: h('div', { class: 'tool' }, head('QR Code Maker', 'Turn a link, your Wi-Fi or your contact details into a code to print or share.'),
      h('div', { class: 'panel' }, h('div', { class: 'bench qr-bench' }, h('div', { class: 'settings' },
        choices({ name: 'qr-kind', legend: 'What should it do?', cls: 'two', value: kind, options: KINDS, onpick: k => { kind = k; fields(); } }), form,
        h('div', { class: 'field' }, h('label', { htmlFor: 'qr-ink' }, 'Colour'), h('input', { type: 'color', id: 'qr-ink', value: ink, oninput: e => { ink = e.target.value; make(); } }))),
      h('div', { class: 'watch' }, shown, says, warn, h('div', { class: 'actions' }, png, svg), h('p', { class: 'hint' }, 'PNG suits most uses. SVG stays sharp at any size, for posters and print shops. Try a scan with your phone before you print.')))),
      h('p', { class: 'hint' }, 'The code holds the details itself, so it never expires and nobody tracks who scans it.')),
    receive: items => { toast('The QR Code Maker does not use files. Choose another tool for this one.'); open('home', items); },
  };
}
