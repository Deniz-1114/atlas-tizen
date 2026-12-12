/* Atlas Client — inline SVG icon library (24x24 stroke icons, inherit currentColor) */
(function () {
  'use strict';

  const I = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5.5v-6h3v6H19V9.5"/>',
    list: '<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><circle cx="3.6" cy="6.5" r="1.15"/><circle cx="3.6" cy="12" r="1.15"/><circle cx="3.6" cy="17.5" r="1.15"/>',
    live: '<circle cx="12" cy="12" r="1.6"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9"/><path d="M16.5 7.5a6.4 6.4 0 0 1 0 9"/><path d="M4.8 4.8a10.2 10.2 0 0 0 0 14.4"/><path d="M19.2 4.8a10.2 10.2 0 0 1 0 14.4"/>',
    play: '<path d="M8 5.5v13l11-6.5-11-6.5z"/>',
    pause: '<path d="M9 5.5v13"/><path d="M15 5.5v13"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5.5 8.5 12 15 18.5"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.05.05a2 2 0 1 1-2.83 2.83l-.05-.05a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 0 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.05.05a2 2 0 1 1-2.83-2.83l.05-.05a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 0 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.05-.05a2 2 0 1 1 2.83-2.83l.05.05a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 0 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.05-.05a2 2 0 1 1 2.83 2.83l-.05.05a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 0 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    radio: '<rect x="3" y="9" width="18" height="12" rx="2"/><circle cx="12" cy="15" r="3.5"/><path d="m3 9 5.5-5.5"/>',
    film: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7.5 4.5v15M16.5 4.5v15M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
    folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7z"/>',
    upload: '<path d="M12 16V4m0 0L7 9m5-5 5 5"/><path d="M4 20h16"/>',
    trash: '<path d="M4 6.5h16M9 6.5V4.8A1.3 1.3 0 0 1 10.3 3.5h3.4A1.3 1.3 0 0 1 15 4.8v1.7M6.5 6.5 7.4 20a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-13.5"/>',
    refresh: '<path d="M20 11A8 8 0 1 0 19 14.5"/><path d="M20 5v6h-6"/>',
    star: '<path d="M12 3.6l2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-4 5.6-.8z"/>',
    eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M2.5 12s3.5-6.5 9.5-6.5c2.1 0 4.1.7 5.6 1.8M21.5 12s-3.5 6.5-9.5 6.5c-2.1 0-4.1-.7-5.6-1.8"/><path d="M4 4l16 16"/><path d="M9.5 9.6a3 3 0 0 0 4.2 4.2"/>',
    edit: '<path d="M17.2 3.8 4.6 16.4 3 20l3.6-1.6L19.2 6a2 2 0 0 0 0-2.8l-1.4-1.4A2 2 0 0 0 17.2 3.8z"/>',
    check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevronLeft: '<path d="M15 5.5 8.5 12 15 18.5"/>',
    chevronRight: '<path d="M9 5.5 15.5 12 9 18.5"/>',
    chevronDown: '<path d="M5.5 9 12 15.5 18.5 9"/>',
    chevronUp: '<path d="M5.5 15 12 8.5 18.5 15"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v4.5A2.5 2.5 0 0 1 16.5 21h-11A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5H10"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H5.5A2.5 2.5 0 0 1 3 12.5v-7A2.5 2.5 0 0 1 5.5 3h7A2.5 2.5 0 0 1 15 5.5V5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
    shield: '<path d="M12 3.5 19.5 6v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3.5z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4"/><path d="m10.6 12.4 8.4-8.4m-3.4 2.6 2.2 2.2m-4.6 2.8 2.2 2.2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c1.6-3.8 4.6-5.5 8-5.5s6.4 1.7 8 5.5"/>',
    logout: '<path d="M14 17V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-3"/><path d="M19 12H9.5m0 0 4-4m-4 4 4 4"/>',
    logIn: '<path d="M9 5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2"/><path d="M9 12h10.5m0 0-4-4m4 4-4 4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.5" r="0.8"/>',
    alert: '<path d="M12 3.5 21 20.5H3L12 3.5z"/><path d="M12 9.5v5"/><circle cx="12" cy="17" r="0.8"/>',
    download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5"/><path d="M4.5 20h15"/>',
    fileText: '<path d="M6 2.5h8L19 7.5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1z"/><path d="M14 2.5v5.5h5"/><path d="M8.5 12.5h7M8.5 16h7"/>',
    database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v13c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-13"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>',
    wifi: '<path d="M2.5 9.5C8 4.5 16 4.5 21.5 9.5"/><path d="M5.5 13c4-3.6 9-3.6 13 0"/><path d="M8.5 16.5c2.1-1.9 4.9-1.9 7 0"/><circle cx="12" cy="19.5" r="1.2"/>',
    userPlus: '<circle cx="10" cy="7.5" r="3.5"/><path d="M3.5 20.5c1.2-3.3 3.9-4.9 6.5-4.9s5.3 1.6 6.5 4.9"/><path d="M19 8v6M16 11h6"/>',
    userMinus: '<circle cx="10" cy="7.5" r="3.5"/><path d="M3.5 20.5c1.2-3.3 3.9-4.9 6.5-4.9s5.3 1.6 6.5 4.9"/><path d="M16 11h6"/>',
    cast: '<path d="M2.5 9.5a9.5 9.5 0 0 1 9.5 9.5M2.5 13a6 6 0 0 1 6 6"/><circle cx="3" cy="18.5" r="1"/><rect x="2.5" y="3.5" width="19" height="17" rx="2"/>',
    rotate: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 4v5h-5"/>',
    sliders: '<path d="M4 6.5h11M19.5 6.5H21M4 12h3M11.5 12H21M4 17.5h13M19 17.5h1.5"/><circle cx="18" cy="6.5" r="2"/><circle cx="7.5" cy="12" r="2"/><circle cx="17.5" cy="17.5" r="2"/>',
    link: '<path d="M10 13.5 14.5 9a4.2 4.2 0 0 1 6 6L16 19.5a4.2 4.2 0 1 1-6-6"/><path d="M14 10.5 9.5 15a4.2 4.2 0 1 1-6-6L8 4a4.2 4.2 0 1 1 6 6"/>',
    tv: '<rect x="2.5" y="4.5" width="19" height="12.5" rx="2"/><path d="M9 21h6M12 17v4"/>',
    filmstrip: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M8 4v16M16 4v16M3.5 8.5h4.5M3.5 15.5h4.5M16 8.5h4.5M16 15.5h4.5"/>',
    clapper: '<path d="M4 9.5 19.5 4l1.5 4L6 13z"/><path d="M4 9.5V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9.5"/><path d="M8 7.5 9.4 11M12 6.4 13.4 10M16 5.3 17.4 9"/>',
    archive: '<rect x="3" y="4.5" width="18" height="4.5" rx="1"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 12.5h4"/>',
    bolt: '<path d="M13 2.5 4 14h6l-1 7.5 9.5-11.5h-6L13 2.5z"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    volume: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6"/>',
    eye_off_sm: '',
    heart: '<path d="M12 20.5C7 16 3.5 12.9 3.5 9.3 3.5 6.7 5.6 4.5 8.2 4.5c1.6 0 3.1.8 3.8 2.1.7-1.3 2.2-2.1 3.8-2.1 2.6 0 4.7 2.2 4.7 4.8 0 3.6-3.5 6.7-8.5 11.2z"/>',
    film2: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 14h18M8 4.5v15M16 4.5v15"/>',
  };

  I.eye_off_sm = I.eyeOff;

  function icon(name, size) {
    const paths = I[name];
    if (!paths) return '';
    const sz = size ? ` width="${size}" height="${size}"` : '';
    return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"${sz}>${paths}</svg>`;
  }

  window.AtlasIcons = { icon, list: () => Object.keys(I) };
})();
