export const speechBlockSelector = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, dt, dd, div, section';
const speechHoverSelector = `:is(${speechBlockSelector}):not(:has(${speechBlockSelector}))`;

export const READER_FONTS = {
  site: { label: 'Police du site', family: '"Literae Serif", Georgia, serif' },
  literata: { label: 'Literata', family: '"Literae Literata", Georgia, serif' },
  lora: { label: 'Lora', family: '"Literae Lora", Georgia, serif' },
  'libre-baskerville': { label: 'Libre Baskerville', family: '"Literae Libre Baskerville", Georgia, serif' },
  opendyslexic: { label: 'OpenDyslexic (dyslexie)', family: '"OpenDyslexic", sans-serif' },
} as const;
export const PALETTES = {
  paper: { bg: '#fdfcf9', fg: '#241e18', link: '#762333' },
  cream: { bg: '#f1eadc', fg: '#241e18', link: '#762333' },
  night: { bg: '#171513', fg: '#eee5d6', link: '#e4a1ae' },
  oled: { bg: '#000000', fg: '#e7e1d7', link: '#e4a1ae' },
};
export type ReaderSettings = {
  font: keyof typeof READER_FONTS; size: number; margin: number; justify: boolean; hyphenate: boolean; modernize: boolean;
  /** Classic first-line indent of body paragraphs. */
  indent: boolean;
  palette: 'auto' | keyof typeof PALETTES;
};
export const SETTINGS_KEY = 'literae-reader-settings-v1';
export const DEFAULT_SETTINGS: ReaderSettings = { font: 'site', size: 20, margin: 32, justify: false, hyphenate: true, modernize: true, indent: false, palette: 'auto' };
const latinSubsets = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};
export function parseSettings(value: unknown): ReaderSettings {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const bounded = (v: unknown, min: number, max: number, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  return {
    font: typeof row.font === 'string' && Object.hasOwn(READER_FONTS, row.font) ? row.font as ReaderSettings['font'] : 'site',
    palette: row.palette === 'auto' || typeof row.palette === 'string' && Object.hasOwn(PALETTES, row.palette) ? row.palette as ReaderSettings['palette'] : 'auto',
    size: bounded(row.size, 16, 32, 20), margin: bounded(row.margin, 8, 80, 32), justify: row.justify === true, hyphenate: row.hyphenate !== false, modernize: row.modernize !== false,
    indent: row.indent === true,
  };
}

/** Class given to paragraphs that read as titles or subtitles: they are never indented. */
export const TITLE_PARAGRAPH_CLASS = 'literae-title-line';

/**
 * Whether a paragraph reads as a title line rather than body text, from what the EPUBs of the
 * library actually contain: the date or short subtitle under a heading ("Décembre 1824.",
 * "AMOURS IMPURS."), a summary set entirely in italics, or a short line in capitals.
 */
export function isTitleLine(text: string, { afterTitle, emphasized }: { afterTitle: boolean; emphasized: boolean }): boolean {
  const value = text.replace(/\s+/g, ' ').trim();
  if (!value) return false;
  const capitals = value.length <= 80 && /\p{Lu}/u.test(value) && !/\p{Ll}/u.test(value);
  if (capitals) return true;
  if (emphasized && value.length <= 400) return afterTitle || value.length <= 160;
  return afterTitle && value.length <= 90 && !/[.!?…»]\s+\p{Lu}/u.test(value);
}

/** Injected into EPUB frames only. Optional WOFF2 files are requested on selection. */
export function readerCss(settings: ReaderSettings, dark: boolean, origin: string): string {
  const palette = PALETTES[settings.palette === 'auto' ? dark ? 'night' : 'cream' : settings.palette];
  const font = READER_FONTS[settings.font];
  const faces = settings.font === 'opendyslexic' ? ['normal', 'italic'].map(style => `
    @font-face { font-family: "OpenDyslexic"; src: url("${origin}/reader-fonts/opendyslexic-400-${style}.woff2") format("woff2"); font-weight: 400; font-style: ${style}; font-display: swap; }
  `).join('') : ['normal', 'italic'].flatMap(style => Object.entries(latinSubsets).map(([subset, range]) => {
    const file = settings.font === 'site' ? `/fonts/literae-serif-400-${style}-${subset}.woff2`
      : `/reader-fonts/${settings.font}-${subset}-400-${style}.woff2`;
    return `@font-face { font-family: ${font.family.split(',')[0]}; src: url("${origin}${file}") format("woff2");
      font-weight: 400; font-style: ${style}; font-display: swap; unicode-range: ${range}; }`;
  })).join('');
  return `${faces}
    html, body { background: ${palette.bg} !important; color: ${palette.fg} !important; }
    body { box-sizing: border-box !important; margin: 0 auto !important; padding: 24px ${settings.margin}px !important; max-width: 54rem !important;
      font-family: ${font.family} !important; font-size: ${settings.size}px !important; line-height: 1.7 !important; overflow-wrap: break-word; }
    body * { color: inherit !important; background-color: transparent !important; }
    body *:not(h1,h2,h3,h4,h5,h6):not(h1 *,h2 *,h3 *,h4 *,h5 *,h6 *) { font-family: ${font.family} !important; }
    p, li, blockquote, dd, dt, td { font-size: inherit !important; line-height: 1.7 !important; text-align: ${settings.justify ? 'justify' : 'start'} !important; -webkit-hyphens: ${settings.hyphenate ? 'auto' : 'none'} !important; hyphens: ${settings.hyphenate ? 'auto' : 'none'} !important; }
    p { margin-block: .7em !important; text-indent: 0 !important; }${settings.indent ? `
    /* Classic first-line indent of body paragraphs, never of titles nor of quotations, lists or notes. */
    body p:not(.${TITLE_PARAGRAPH_CLASS}):not(:is(li, td, th, dd, dt, blockquote, aside, figure, figcaption, header, nav, table) p) { text-indent: 1.5em !important; }` : ''}
    p *, li *, blockquote * { font-size: inherit !important; }
    h1, h2, h3, h4, h5, h6 { font-family: Georgia, serif !important; line-height: 1.3 !important; text-align: start !important; }
    h1 { font-size: 2em !important; } h2 { font-size: 1.5em !important; } h3 { font-size: 1.2em !important; }
    a, a * { color: ${palette.link} !important; } a { text-decoration: underline !important; }
    img, svg { max-width: 100% !important; height: auto; } table { max-width: 100%; }
    /* A raised number, including EPUBs which already wrap the call in a sup. */
    sup:has(a.literae-noteref) { vertical-align: baseline !important; font-size: inherit !important; }
    html body a.literae-noteref { font-size: .72em !important; line-height: 0 !important; vertical-align: super !important; margin-inline-start: .12em; white-space: nowrap; text-decoration: none !important; }
    html body a.literae-noteref * { font-size: 1em !important; line-height: inherit !important; vertical-align: baseline !important; }
    @media (any-hover: hover) and (any-pointer: fine) {
      a.literae-noteref, a.reader-inline-bible { position: relative; }
      a[aria-busy="true"] { cursor: progress; opacity: .65; }
      a.literae-noteref::after, a.reader-inline-bible::after { content: ''; position: absolute; inset: -4px; }
    }
    ::selection { background: ${palette.link}; color: ${palette.bg}; }
    ::highlight(literae-speaking) { background-color: color-mix(in srgb, ${palette.link} 15%, ${palette.bg}); }
    html body .literae-speaking { background-color: color-mix(in srgb, ${palette.link} 15%, ${palette.bg}) !important; }
    html[data-speech-seek] ${speechHoverSelector} { cursor: pointer; }
    @media (hover: hover) {
      html[data-speech-seek] body ${speechHoverSelector}:hover {
        background-color: color-mix(in srgb, ${palette.link} 8%, ${palette.bg}) !important;
      }
    }
  `;
}
