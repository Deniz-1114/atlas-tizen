// Shared inline SVG icons. TV WebViews don't render emoji reliably, and some
// Samsung frames paint the symbol glyphs as blank squares — every icon is a
// vector path in currentColor, sized in em by its container's font-size.

export function icon(path, { fill = false, width = 2 } = {}) {
  const attrs = fill
    ? 'fill="currentColor" stroke="none"'
    : `fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg aria-hidden="true" width="1.2em" height="1.2em" viewBox="0 0 24 24" ${attrs}>${path}</svg>`;
}

export const ICONS = {
  // Filled triangles/shapes
  play: icon('<path d="M8 5.2v13.6L19.6 12z"/>', { fill: true }),
  pause: icon('<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>', { fill: true }),
  rewind: icon('<path d="M11 6l-6.5 6L11 18zM21 6l-6.5 6L21 18z"/>', { fill: true }),
  fastForward: icon('<path d="M4 6l6.5 6L4 18zM13 6l6.5 6L13 18z"/>', { fill: true }),
  star: icon(
    '<path d="M11.48 3.34a.56.56 0 0 1 1.04 0l2.15 5.12a.57.57 0 0 0 .47.35l5.55.45a.56.56 0 0 1 .29.99l-4.25 3.62a.57.57 0 0 0-.17.56l1.3 5.42a.56.56 0 0 1-.84.61L12 17.3l-4.86 2.94a.56.56 0 0 1-.84-.61l1.3-5.42a.57.57 0 0 0-.17-.56L2.6 9.25a.56.56 0 0 1 .29-.99l5.55-.45a.57.57 0 0 0 .47-.35z"/>',
    { fill: true },
  ),
  // Filled/circle indicators
  emptyCircle: icon('<circle cx="12" cy="12" r="8"/>'),
  // Stroke icons
  check: icon('<path d="M5 12.5l4.2 4.2L19 6.5"/>'),
  chevronRight: icon('<path d="M9 6l6 6-6 6"/>'),
  chevronUp: icon('<path d="M6 15l6-6 6 6"/>'),
  chevronDown: icon('<path d="M6 9l6 6 6-6"/>'),
  info: icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.6h0.01"/>'),
  search: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="M15.4 15.4L20.5 20.5"/>'),
  warning: icon(
    '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h0.01"/>',
  ),
  arrowRight: icon('<path d="M4 12h16"/><path d="M13 6l6 6-6 6"/>'),
  refresh: icon('<path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'),
  refreshReverse: icon('<path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>'),
  // Stitch design icons (outline glyphs, Material Symbols-style)
  home: icon('<path d="M3 10.5L12 3l9 7.5V21H14V14H10V21H3z"/>'),
  liveTv: icon(
    '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M8 2l4 4 4-4"/><path d="M9.5 10.5l5 3-5 3z"/>',
  ),
  radio: icon(
    '<rect x="2" y="8" width="20" height="12" rx="2"/><path d="M2.5 5.5L21 2.5"/><circle cx="7.5" cy="14" r="2"/><path d="M12.5 12.5h6M12.5 15.5h4"/>',
  ),
  movie: icon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>'),
  series: icon('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 21v-3a3 3 0 0 1 6 0v3M9 8H5m14 3v6M2.5 10H5M2.5 16H5"/>'),
  bookmark: icon('<path d="M6 3.5h12a1 1 0 0 1 1 1V21L12 17l-7 4V4.5a1 1 0 0 1 1-1z"/>'),
  logout: icon('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  tune: icon('<path d="M4 7h16M4 17h16M9 7v-4M15 17v4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>'),
  replay10: icon('<path d="M3 12a9 9 0 1 1 3 6.9"/><path d="M3 18v-5h5"/><path d="M10 10.5c.5-1.5 1.5-2.5 2.8-2.5 2.2 0 3.2 2 3.2 4.5s-1.2 3.8-3.2 4.3c-1 .3-2 .1-2.6-.5M11 8.2c.3 1 1 1.6 1.7 1.6"/>'),
  forward10: icon('<path d="M21 12a9 9 0 1 0-3 6.9"/><path d="M21 18v-5h-5"/><path d="M14 10.5c.5-1.5 1.5-2.5 2.8-2.5 2.2 0 3.2 2 3.2 4.5s-1.2 3.8-3.2 4.3c-1 .3-2 .1-2.6-.5M15 8.2c.3 1 1 1.6 1.7 1.6"/>'),
  atlasLogo: icon('<path d="M32 8L54 52H42.5L32 30.5L21.5 52H10L32 8Z"/><path d="M23 43H41"/>', { fill: true }),
  playFilled: icon('<path d="M8 6L20 12L8 18z"/>', { fill: true }),
  settings: icon(
    '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/><circle cx="12" cy="12" r="3"/>',
  ),
};
