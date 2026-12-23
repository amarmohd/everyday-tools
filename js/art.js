// Tool icons: one soft filled shape, one line drawing, each tool in its own warm colour.
const S = (hue, body) => `<svg class="ti ${hue}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const ART = {
  // A square turning into a circle.
  convert: S('mulberry', '<rect class="f" x="3" y="3" width="11" height="11" rx="2"/><path d="M14 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/><circle cx="15.5" cy="15.5" r="5.5"/>'),
  // Loose sheets behind one page.
  combine: S('ochre', '<rect class="f" x="8" y="7" width="12" height="14" rx="2"/><rect x="8" y="7" width="12" height="14" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h9M12 12h4M12 16h4"/>'),
  // Crop marks.
  edit: S('olive', '<path class="f" d="M7 7h10v10H7z"/><path d="M7 2v13a2 2 0 0 0 2 2h13M2 7h13a2 2 0 0 1 2 2v13"/>'),
  // Arrows pressing on a block from above and below.
  compress: S('cinnamon', '<rect class="f" x="4" y="9.5" width="16" height="5" rx="1.5"/><rect x="4" y="9.5" width="16" height="5" rx="1.5"/><path d="M12 1.5v5M9.5 4.2 12 6.7l2.5-2.5M12 22.5v-5M9.5 19.8l2.5-2.5 2.5 2.5"/>'),
  // A frame with a play mark.
  video: S('plum', '<rect class="f" x="3" y="5" width="18" height="14" rx="2.5"/><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m10 9 5 3-5 3z"/>'),
};
