/** Inline SVG icons (no external assets, no text needed to play). */
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  home: svg('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>'),
  top: svg('<rect x="5" y="5" width="14" height="14" rx="2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 1.5v2.5M12 20v2.5"/>'),
  front: svg('<path d="M4 18h16"/><rect x="7" y="8" width="10" height="10" rx="1.5"/><path d="M12 3v2.5"/>'),
  light: svg('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  spin: svg('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>'),
  quality: svg('<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>'),
  // An arc arrow over a flat table.
  turnLeft: svg('<path d="M19.5 14.5c0-3.6-3.4-6.5-7.5-6.5S4.5 10.9 4.5 14.5"/><path d="M1.8 11.6 4.5 14.8l3.3-2.6"/><path d="M5 19.5h14"/>'),
  turnRight: svg('<path d="M4.5 14.5c0-3.6 3.4-6.5 7.5-6.5s7.5 2.9 7.5 6.5"/><path d="M22.2 11.6 19.5 14.8l-3.3-2.6"/><path d="M5 19.5h14"/>'),
  more: svg('<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>'),
  focus: svg('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  unfocus: svg('<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>'),
} as const;

export const ADVENTURE_ICONS = {
  menu: svg('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  map: svg('<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"/><path d="M9 4v13M15 6.5v13"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  again: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v5h5"/>'),
  next: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
  quake: svg('<path d="M2 16c2-3 3 3 5 0s3 3 5 0 3 3 5 0 3 3 5 0"/><path d="M8 11.5 12 4l4 7.5"/><path d="M10 8h4"/>'),
  hint: svg('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" fill="#ffd21c" fill-opacity=".55"/>'),
} as const;

export const ACTION_ICONS = {
  go: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
  rotate: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v5h5"/>'),
  flip: svg('<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7 4 17h5z"/><path d="M15 7l5 10h-5z" fill="currentColor"/>'),
  stand: svg('<path d="M3 20h18"/><rect x="8" y="5" width="8" height="12" rx="1.2"/><path d="M5 9l-1.5 2M19 9l1.5 2"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  sound: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>'),
  muted: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6M22 9l-5 6"/>'),
  quake: svg('<path d="M2 16c2-3 3 3 5 0s3 3 5 0 3 3 5 0 3 3 5 0"/><path d="M8 11.5 12 4l4 7.5"/><path d="M10 8h4"/>'),
  crash: svg('<path d="M12 2.5l1.8 5.2 5.2-2.3-2.4 5 4.9 1.9-5 1.7 2.1 5.1-5.1-2.2L12 22l-1.6-5.1-5.2 2.2 2.2-5.1L2.5 12l5-1.8-2.3-5 5.2 2.3z"/>'),
  clear: svg('<path d="M3 21h18"/><path d="m14.5 4.5 5 5-8 8H6.5v-5z"/><path d="m11 8 5 5"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
  photo: svg('<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  save: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><rect x="8" y="13" width="8" height="5" rx="1"/>'),
  builds: svg('<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5"/><path d="M16.75 14v6M13.75 17h6"/>'),
  trash: svg('<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
} as const;
