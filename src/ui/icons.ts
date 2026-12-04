/** Lucide's icons the views draw, in `currentColor` (ISC license, lucide.dev), and the plugin's own mark. */
export class Icons {
    static readonly PLUS = Icons.svg(`<path d="M5 12h14"/><path d="M12 5v14"/>`);
    static readonly MINUS = Icons.svg(`<path d="M5 12h14"/>`);
    static readonly CLOSE = Icons.svg(`<path d="M18 6 6 18"/><path d="m6 6 12 12"/>`);
    static readonly CHECK = Icons.svg(`<path d="M20 6 9 17l-5-5"/>`);
    static readonly CHEVRON_LEFT = Icons.svg(`<path d="m15 18-6-6 6-6"/>`);
    static readonly CHEVRON_RIGHT = Icons.svg(`<path d="m9 18 6-6-6-6"/>`);
    static readonly CHEVRON_DOWN = Icons.svg(`<path d="m6 9 6 6 6-6"/>`);
    static readonly SEARCH = Icons.svg(`<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>`);
    static readonly TRASH = Icons.svg(`<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>`);
    static readonly PENCIL = Icons.svg(`<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>`);
    static readonly TREND_UP = Icons.svg(`<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>`);
    static readonly TREND_DOWN = Icons.svg(`<path d="M16 17h6v-6"/><path d="m22 17-8.5-8.5-5 5L2 7"/>`);
    static readonly ARROW_UP = Icons.svg(`<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>`);
    static readonly ARROW_DOWN = Icons.svg(`<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>`);
    static readonly EQUAL = Icons.svg(`<path d="M5 9h14"/><path d="M5 15h14"/>`);
    static readonly EXPAND = Icons.svg(`<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>`);
    static readonly CLOCK = Icons.svg(`<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>`);
    static readonly CALENDAR = Icons.svg(`<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>`);
    static readonly DUMBBELL = Icons.svg(`<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>`);
    static readonly TROPHY = Icons.svg(`<path d="M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978"/><path d="M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978"/><path d="M18 9h1.5a1 1 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6 9H4.5a1 1 0 0 1 0-5H6"/>`);
    static readonly FLAME = Icons.svg(`<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>`);
    static readonly LAYERS = Icons.svg(`<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>`);
    static readonly PLAY = Icons.svg(`<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>`);
    static readonly SCALE = Icons.svg(`<path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M7 21h10"/>`);
    static readonly NOTE = Icons.svg(`<path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>`);
    static readonly GRID = Icons.svg(`<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>`);
    static readonly LIST = Icons.svg(`<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>`);
    static readonly COPY = Icons.svg(`<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>`);
    static readonly BOOKMARK_PLUS = Icons.svg(`<path d="M12 7v6"/><path d="M15 10H9"/><path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>`);
    static readonly BODY = Icons.svg(`<circle cx="12" cy="5" r="2"/><path d="M9 20l1-6-3-2 1-4h8l1 4-3 2 1 6"/>`);
    static readonly MOON = Icons.svg(`<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>`);
    static readonly UTENSILS = Icons.svg(`<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>`);
    static readonly ACTIVITY = Icons.svg(`<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>`);
    /** The plugin's mark, as `icon.svg` draws it: a heart holding a pulse. */
    static readonly HEALTH = Icons.svg(`<path d="M12 20.5l-7.35-7.45a5 5 0 0 1 7.07-7.07l.28.28.28-.28a5 5 0 0 1 7.07 7.07z"/><path d="M7.25 12h2.25l1.25-2.5 2.5 5 1.25-2.5h2.25"/>`);
    static readonly DOWNLOAD = Icons.svg(`<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>`);
    static readonly IMAGE_PLUS = Icons.svg(`<path d="M16 5h6"/><path d="M19 2v6"/><path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/><circle cx="9" cy="9" r="2"/>`);
    static readonly SPARKLES = Icons.svg(`<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>`);
    static readonly ALERT = Icons.svg(`<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>`);
    static readonly LOADER = Icons.svg(`<path d="M21 12a9 9 0 1 1-6.219-8.56"/>`);
    static readonly MORE = Icons.svg(`<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>`);

    /**
     * @param inner - the icon's paths
     * @returns the icon as an SVG element's markup
     */
    static svg(inner: string): string {
        return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    }
}
