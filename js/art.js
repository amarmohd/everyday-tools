// Tool icons: one soft filled shape, one line drawing, each tool in its own warm colour.
const S = (hue, body) => `<svg class="ti ${hue}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const ART = {
  // A square turning into a circle.
  convert: S('mulberry', '<rect class="f" x="3" y="3" width="11" height="11" rx="2"/><path d="M14 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/><circle cx="15.5" cy="15.5" r="5.5"/>'),
  // Loose sheets behind one page.
  combine: S('ochre', '<rect class="f" x="8" y="7" width="12" height="14" rx="2"/><rect x="8" y="7" width="12" height="14" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h9M12 12h4M12 16h4"/>'),
  // A page with a pen signing it.
  pdf: S('mulberry', '<path class="f" d="M5 3h9l5 5v13H5z"/><path d="M19 10V8l-5-5H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4M14 3v5h5M9 12h4"/><path d="m14 21 .6-2.800 5-5 2.200 2.200-5 5z"/>'),
  // The three corner marks of a code.
  qr: S('ochre', '<rect class="f" x="3" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3M21 14v3M14 21h3M21 21v-.5"/>'),
  // Crop marks.
  edit: S('olive', '<path class="f" d="M7 7h10v10H7z"/><path d="M7 2v13a2 2 0 0 0 2 2h13M2 7h13a2 2 0 0 1 2 2v13"/>'),
  // Arrows pressing on a block from above and below.
  compress: S('cinnamon', '<rect class="f" x="4" y="9.5" width="16" height="5" rx="1.5"/><rect x="4" y="9.5" width="16" height="5" rx="1.5"/><path d="M12 1.5v5M9.5 4.2 12 6.7l2.5-2.5M12 22.5v-5M9.5 19.8l2.5-2.5 2.5 2.5"/>'),
  // A frame with a play mark.
  video: S('plum', '<rect class="f" x="3" y="5" width="18" height="14" rx="2.5"/><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m10 9 5 3-5 3z"/>'),
};

// The home page drawings: small raised pieces of paper that show what each tool does.
const D = (hue, body) => `<svg class="${hue}" viewBox="0 0 240 128" aria-hidden="true">${body}</svg>`;
const bars = (x, y, ...w) => w.map((n, i) => `<rect class="b" x="${x}" y="${y + i * 10}" width="${n}" height="4" rx="2"/>`).join('');
const photo = (x, y, w, hh) => `<rect class="tw" x="${x}" y="${y}" width="${w}" height="${hh}" rx="4"/><circle class="t" cx="${x + w * 0.72}" cy="${y + hh * 0.3}" r="${hh * 0.11}"/><path class="t" d="M${x + 4} ${y + hh - 4}l${w * 0.3}-${hh * 0.46} ${w * 0.2} ${hh * 0.26} ${w * 0.12}-${hh * 0.13} ${w * 0.24} ${hh * 0.33}z"/>`;
export const SCENE = {
  convert: D('mulberry', `<g class="mv-l"><g class="up" transform="rotate(-5 70 64)"><rect class="p" x="32" y="16" width="76" height="96" rx="11"/>${photo(42, 26, 56, 46)}<text x="42" y="96">HEIC</text></g></g>
    <g class="mv-r"><g class="up" transform="rotate(5 170 64)"><rect class="p" x="132" y="16" width="76" height="96" rx="11"/>${photo(142, 26, 56, 46)}<text x="142" y="96">JPG</text></g></g>
    <circle class="k" cx="120" cy="64" r="17"/><path class="kn" d="M113 64h13m-5-5 5 5-5 5"/>`),
  combine: D('ochre', `<g class="mv-l"><g class="up" transform="rotate(-9 62 66)"><rect class="p" x="34" y="26" width="62" height="78" rx="10"/>${photo(42, 34, 46, 40)}</g></g>
    <g class="mv-r"><g class="up" transform="rotate(9 178 66)"><rect class="p" x="144" y="26" width="62" height="78" rx="10"/>${photo(152, 34, 46, 40)}</g></g>
    <g class="mv-u"><g class="up"><rect class="p" x="81" y="12" width="78" height="104" rx="11"/><rect class="t" x="91" y="23" width="34" height="17" rx="5"/><text x="97" y="35.5" style="fill:var(--sheet);font-size:11px">PDF</text>${bars(91, 52, 58, 50, 58, 40, 54)}</g></g>`),
  pdf: D('mulberry', `<g class="up"><rect class="p" x="62" y="8" width="116" height="112" rx="12"/></g>${bars(76, 24, 88, 70)}<rect class="k" x="76" y="46" width="46" height="9" rx="2"/><rect class="b" x="128" y="48.500" width="34" height="4" rx="2"/>${bars(76, 64, 80)}
    <path class="n" d="M76 104h62"/><path class="tn" style="stroke-width:2.500" d="M80 98c6-14 12-14 10-4s8-10 12-8 0 9 5 7 6-7 9-5 4 5 12 1"/><g class="mv-r"><g class="up"><path class="p" d="m138 92 34-34 12 12-34 34-15 3z"/></g><path class="t" d="m138 92 12 12-15 3z"/></g>`),
  qr: D('ochre', `<g class="mv-l"><g class="up"><rect class="p" x="44" y="8" width="112" height="112" rx="13"/></g><g class="t">${[[58, 22], [114, 22], [58, 78]].map(([x, y]) => `<path fill-rule="evenodd" d="M${x} ${y}h28v28h-28zm5 5v18h18v-18z"/><path d="M${x + 9} ${y + 9}h10v10h-10z"/>`).join('')}<path d="M94 22h8v8h-8zM94 38h8v12h-8zM58 58h12v8h-12zM78 58h16v8h-16zM102 58h8v8h-8zM118 58h8v16h-8zM134 58h8v8h-8zM94 74h8v16h-8zM110 82h16v8h-16zM134 74h8v16h-8zM94 98h16v8h-16zM118 98h8v8h-8zM134 98h8v8h-8z"/></g></g>
    <g class="mv-r"><g class="up"><rect class="p" x="150" y="38" width="46" height="82" rx="9"/></g><rect class="tw" x="156" y="45" width="34" height="60" rx="4"/><circle class="k" cx="173" cy="75" r="11"/><path class="kn" d="m168 75 3.500 3.500 6-7"/></g>`),
  edit: D('olive', `<g class="up"><rect class="p" x="42" y="12" width="156" height="104" rx="12"/></g>${photo(52, 22, 136, 84)}
    <path class="n" d="M112 34h66M112 92h66M112 34v58M178 34v58" stroke-dasharray="1 5"/><g class="mv-in"><path class="tn" style="stroke-width:3" d="M112 48V34h14M164 34h14v14M178 78v14h-14M126 92h-14V78"/></g>`),
  compress: D('cinnamon', `<g class="up"><rect class="p" x="24" y="14" width="192" height="44" rx="12"/></g><text x="38" y="40.5">24 MB</text><rect class="b" x="88" y="32" width="114" height="8" rx="4"/>
    <g class="mv-in"><g class="up"><rect class="p" x="24" y="70" width="128" height="44" rx="12"/></g><text x="38" y="96.5">3 MB</text><rect class="t" x="88" y="88" width="18" height="8" rx="4"/><circle class="k" cx="134" cy="92" r="9"/><path class="kn" d="m130 92 3 3 5-6"/></g>`),
  video: D('plum', `<g class="up"><rect class="p" x="42" y="8" width="156" height="76" rx="12"/></g><rect class="tw" x="50" y="16" width="140" height="60" rx="6"/><circle class="k" cx="120" cy="46" r="15"/><path class="kn" d="m116 39.500 9 6.500-9 6.500z" style="fill:var(--on-btn)"/>
    <g class="up"><rect class="p" x="42" y="94" width="156" height="24" rx="9"/></g><rect class="tw" x="66" y="100" width="92" height="12" rx="3"/><path class="tn" style="stroke-width:3" d="M66 99v14M158 99v14"/><path class="n mv-head" d="M98 97v18" style="stroke:var(--ink);stroke-width:2"/>`),
};
