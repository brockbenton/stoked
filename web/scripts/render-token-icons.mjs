/**
 * Render the token icons wallets show, into web/public/tokens/:
 *   pnpm --filter @stoked/web exec node scripts/render-token-icons.mjs
 *
 * Our own art: the Stoked gift box and ribbon with the ticker letters. No
 * company logos or brand marks. The letters are drawn here as paths, so the
 * result doesn't depend on the fonts installed on this machine. Everything that
 * matters stays inside the inscribed circle, because wallets crop to a circle.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const SIZE = 512;
const GREEN = "#12372a";
const GOLD = "#e8b33f";
const GOLD_LIGHT = "#f2c75c";
const MINT = "#eef4f1";
const WHITE = "#ffffff";

/** One colour scheme per ticker, so they differ at a glance before the letters are read. */
const ICONS = {
  tNVDA: { top: GREEN, field: GREEN, ribbon: GOLD, bow: GOLD_LIGHT, tail: GOLD, letters: WHITE },
  tAAPL: { top: GOLD_LIGHT, field: GOLD_LIGHT, ribbon: GREEN, bow: GREEN, tail: GREEN, letters: GREEN },
  tSPY: { top: MINT, field: MINT, ribbon: GOLD, bow: GOLD, tail: GOLD, letters: GREEN },
  tTSLA: { top: GREEN, field: GOLD_LIGHT, ribbon: WHITE, bow: WHITE, tail: GREEN, letters: GREEN },
  tCOST: { top: MINT, field: GREEN, ribbon: GOLD, bow: GOLD, tail: GOLD, letters: GOLD_LIGHT },
};

/** Letters on a 100-unit cap height: advance width, then a filled path or a stroked one. */
const GLYPHS = {
  A: { w: 86, d: "M0 100 30 0H56L86 100H62L57 80H29L24 100ZM34 61H52L43 28Z" },
  C: {
    w: 76,
    d: "M44 0C58 0 70 6 76 17L58 30C55 24 50 21 44 21C31 21 24 32 24 50C24 68 31 79 44 79C50 79 55 76 58 70L76 83C70 94 58 100 44 100C18 100 0 80 0 50C0 20 18 0 44 0Z",
  },
  D: { w: 76, d: "M0 0H35C61 0 76 20 76 50S61 100 35 100H0ZM23 21V79H34C46 79 53 68 53 50S46 21 34 21Z" },
  L: { w: 62, d: "M0 0H24V78H62V100H0Z" },
  N: { w: 76, d: "M0 100V0H25L53 55V0H76V100H51L23 45V100Z" },
  O: {
    w: 82,
    d: "M41 0C66 0 82 20 82 50S66 100 41 100 0 80 0 50 16 0 41 0ZM41 21C30 21 23 32 23 50S30 79 41 79 59 68 59 50 52 21 41 21Z",
  },
  P: { w: 72, d: "M0 0H40C61 0 72 13 72 33S61 66 40 66H24V100H0ZM24 21V45H38C45 45 49 40 49 33S45 21 38 21Z" },
  S: {
    w: 70,
    stroke: "M61.5 22C55 14 46.500 11 36 11C21 11 12 17.500 12 28.500C12 40 23 44 36 47.500C50 51.500 59 58 59 71C59 83 49 89 35 89C23 89 13.500 85 7.500 76.500",
  },
  T: { w: 74, d: "M0 0H74V22H49V100H25V22H0Z" },
  V: { w: 84, d: "M0 0H25L42 67 59 0H84L55 100H29Z" },
  Y: { w: 84, d: "M0 0H27L42 33 57 0H84L54 58V100H30V58Z" },
};

const GAP = 9;
/** Optical corrections for pairs with built-in white space. */
const KERN = { LA: -8, AV: -8, VA: -6, PY: -3 };

function word(text, colour) {
  // Slightly taller than wide: the cap height is what survives at 40 px.
  const sx = 1.12;
  const sy = 1.28;
  let x = 0;
  const parts = [...text].map((ch, i) => {
    const g = GLYPHS[ch];
    if (!g) throw new Error(`no glyph for ${ch}`);
    if (i > 0) x += GAP + (KERN[text[i - 1] + ch] ?? 0);
    const paint = g.stroke
      ? `<path d="${g.stroke}" fill="none" stroke="${colour}" stroke-width="22"/>`
      : `<path d="${g.d}" fill="${colour}" fill-rule="evenodd"/>`;
    const out = `<g transform="translate(${x} 0)">${paint}</g>`;
    x += g.w;
    return out;
  });
  const left = (SIZE - x * sx) / 2;
  return `<g transform="translate(${left} 246) scale(${sx} ${sy})">${parts.join("")}</g>`;
}

function icon(ticker) {
  const c = ICONS[ticker];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="${c.field}"/>
  <rect width="${SIZE}" height="184" fill="${c.top}"/>
  <g fill="${c.ribbon}">
    <rect x="234" width="44" height="170"/>
    <rect y="148" width="${SIZE}" height="42"/>
  </g>
  <rect x="234" y="424" width="44" height="88" fill="${c.tail}"/>
  <g fill="none" stroke="${c.bow}" stroke-width="22" stroke-linejoin="round">
    <path d="M250 154C206 168 136 142 142 102S218 80 250 154Z"/>
    <path d="M262 154C306 168 376 142 370 102S294 80 262 154Z"/>
  </g>
  <circle cx="256" cy="166" r="32" fill="${c.bow}"/>
  ${word(ticker.slice(1), c.letters)}
</svg>`;
}

const out = join(import.meta.dirname, "../public/tokens");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
  for (const ticker of Object.keys(ICONS)) {
    await page.setContent(`<style>html,body{margin:0}svg{display:block}</style>${icon(ticker)}`);
    await page.screenshot({ path: join(out, `${ticker}.png`) });
    console.log(`${ticker}.png`);
  }
} finally {
  await browser.close();
}
