/**
 * Draws ROADMAP.md as a picture: a road that is a guitar neck, from the cabin of the demo to the moon.
 *
 * `bun e2e/roadmap-picture.ts` writes `docs/assets/roadmap.webp`. The words are in here, not read from
 * ROADMAP.md, so change them here too when the plan changes. It lives in `e2e` because it needs a browser.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

type Point = [x: number, y: number];
/** A place on the road: its middle, the direction across it, half its width, and the way so far. */
interface Place {
  x: number;
  y: number;
  nx: number;
  ny: number;
  w: number;
  s: number;
}

const ROOT = resolve(import.meta.dir, "..");
const FONTS = join(ROOT, "apps/web/node_modules/@fontsource-variable");
const OUT = join(ROOT, "docs/assets/roadmap.webp");
const PREINSTALLED = "/opt/pw-browsers/chromium";
const W = 1200;
const H = 1860;
const HORIZON = 560;
const GROUND = 1700;

// ---------- helpers
let seed = 7;
/** The same numbers every time, so the forest does not move. */
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const line = (points: Point[], close = false): string =>
  `M${points.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}${close ? "Z" : ""}`;

interface Style {
  fill?: string;
  serif?: boolean;
  weight?: number;
  anchor?: "middle" | "end";
  spacing?: number;
  shadow?: boolean;
}
const text = (x: number, y: number, words: string, size: number, style: Style = {}): string => {
  const { fill = "#faf6ea", serif = false, weight = serif ? 700 : 500, anchor = "start" } = style;
  const spacing = style.spacing ? ` letter-spacing="${style.spacing}"` : "";
  const shadow = style.shadow ? ' filter="url(#word)"' : "";
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-family="${serif ? "Besley" : "Atkinson"}" font-weight="${weight}" text-anchor="${anchor}"${spacing}${shadow}>${Bun.escapeHTML(words)}</text>`;
};

// ---------- the road: a smooth line through the stops, narrower with distance
const SLANT = 0.5; // the ground is seen at a slant
const KNOTS: Point[] = [
  [720, 1850],
  [668, 1720],
  [520, 1580],
  [420, 1440],
  [545, 1325],
  [712, 1226],
  [610, 1130],
  [500, 1046],
  [590, 972],
  [676, 906],
  [612, 850],
  [548, 798],
  [600, 750],
  [642, 706],
  [612, 668],
  [584, 632],
  [594, 598],
  [604, 560],
];
/** A smooth line through all the points (Catmull-Rom). */
const spline = KNOTS.slice(0, -1).flatMap((from, i): Point[] => {
  const to = KNOTS[i + 1] ?? from;
  const before = KNOTS[i - 1] ?? from;
  const after = KNOTS[i + 2] ?? to;
  return Array.from({ length: 40 }, (_, k): Point => {
    const t = k / 40;
    const along = (axis: 0 | 1): number => {
      const [a, b, c, d] = [before[axis], from[axis], to[axis], after[axis]];
      return (
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t ** 3)
      );
    };
    return [along(0), along(1)];
  });
});
const depth = (y: number): number => Math.max(0, (y - HORIZON) / (GROUND - HORIZON));
const half = (y: number): number => 3 + 80 * depth(y) ** 0.9;
let run = 0;
const road: Place[] = spline.map(([x, y], i) => {
  const [ax, ay] = spline[Math.max(0, i - 6)] ?? [x, y];
  const [bx, by] = spline[Math.min(spline.length - 1, i + 6)] ?? [x, y];
  const dx = bx - ax;
  const dy = (by - ay) / SLANT;
  const length = Math.hypot(dx, dy) || 1;
  const [px, py] = spline[i - 1] ?? [x, y];
  run += Math.hypot(x - px, y - py);
  return { x, y, nx: -dy / length, ny: (dx / length) * SLANT, w: half(y), s: run };
});
const nearest = (score: (place: Place) => number): Place =>
  road.reduce((best, place) => (score(place) < score(best) ? place : best));
/** The first place that is at least this far along. */
const at = (s: number): Place => nearest((place) => (place.s >= s ? place.s : 1e6 - place.s));
const across = (place: Place, n: number): Point => [
  place.x + place.nx * place.w * n,
  place.y + place.ny * place.w * n,
];
/** A strip of the road from `s0` to `s1`, between two lines along it. -1 and 1 are its edges. */
const strip = (s0: number, s1: number, n0: number, n1: number): string => {
  const part = road.filter(({ s }) => s >= s0 && s <= s1);
  return line(
    [...part.map((p) => across(p, n0)), ...part.toReversed().map((p) => across(p, n1))],
    true,
  );
};
const stopAt = (x: number, y: number): Place => nearest((p) => Math.hypot(p.x - x, p.y - y));

const INLAYS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24, 27, 29, 31, 33, 36, 39, 41]);
function neck(): string {
  let g = `<path d="${strip(0, run, -1.55, 1.55)}" fill="#f0913a" opacity=".10" filter="url(#soft)"/>`;
  g += `<path d="${strip(0, run, -1.13, 1.13)}" fill="#081a18" opacity=".6"/>`;
  g += `<path d="${strip(0, run, -1.06, 1.06)}" fill="#e9d3a3"/>`;
  g += `<path d="${strip(0, run, -1, 1)}" fill="url(#neck)"/>`;
  for (let i = 0; i < 9; i++) {
    const grain = road.map((p, k) => across(p, -0.9 + i * 0.225 + Math.sin(k / 23 + i * 2) * 0.05));
    g += `<path d="${line(grain)}" stroke="#1d100b" stroke-opacity=".35" fill="none"/>`;
  }
  // The frets are closer together with distance.
  for (let s = 30, fret = 1; s < run - 6; fret++) {
    const here = at(s);
    const d = line([across(here, -1), across(here, 1)]);
    g += `<path d="${d}" stroke="#20130d" stroke-width="${r1(here.w * 0.085 + 0.6)}"/>`;
    g += `<path d="${d}" stroke="#d9c9a0" stroke-width="${r1(here.w * 0.045 + 0.4)}"/>`;
    if (INLAYS.has(fret)) {
      for (const n of fret % 12 ? [0] : [-0.42, 0.42]) {
        const [x, y] = across(at(s + here.w * 0.43), n);
        g += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(here.w * 0.14)}" fill="#f7ead0"/>`;
      }
    }
    const next = at(s + here.w * 0.86).s;
    s = next > s ? next : s + 3;
  }
  return g;
}
const STRINGS = [-0.8, -0.48, -0.16, 0.16, 0.48, 0.8];
function strings(): string {
  return STRINGS.map((n, i) => {
    // Drawn as thin strips and not as strokes, so they get thinner with distance.
    const thick = 0.036 - i * 0.0045;
    return `<path d="${strip(0, run, n - thick + 0.05, n + thick + 0.05)}" fill="#0c0705" opacity=".55"/><path d="${strip(0, run, n - thick, n + thick)}" fill="${i < 3 ? "#ffd58c" : "#fff0cf"}"/>`;
  }).join("");
}

// ---------- the stops on the road
function pianoCrossing({ s }: Place): string {
  const a = s - 58;
  const b = s + 58;
  let g = `<path d="${strip(a - 7, b + 7, -1.2, 1.2)}" fill="#0a1514"/>`;
  for (let i = 0; i < 8; i++)
    g += `<path d="${strip(a, b, -1.13 + i * 0.283, -1.13 + (i + 1) * 0.283 - 0.03)}" fill="${i === 4 ? "#ff9a36" : "#fffaf0"}"/>`;
  for (const i of [1, 2, 4, 5, 6])
    g += `<path d="${strip(b - 72, b, -1.13 + i * 0.283 - 0.1, -1.13 + i * 0.283 + 0.07)}" fill="#15211f"/>`;
  return g;
}
function capo(place: Place, size: number): string {
  const [x, y] = across(place, -1.42);
  const [x1, y1] = across(place, 1.36);
  const angle = (Math.atan2(place.ny, place.nx) * 180) / Math.PI;
  const len = Math.hypot(x1 - x, y1 - y) / size;
  return `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(angle)}) scale(${size})">
    <rect x="4" y="-3" width="${r1(len)}" height="26" rx="10" fill="#050d0c" opacity=".55"/>
    <rect x="0" y="-15" width="${r1(len)}" height="28" rx="11" fill="url(#metal)"/>
    <rect x="10" y="7" width="${r1(len - 20)}" height="8" rx="4" fill="#23302d"/>
    <rect x="8" y="-11" width="${r1(len - 16)}" height="4" rx="2" fill="#fff" opacity=".55"/>
    <path d="M${r1(len - 16)} -13q34 -4 38 24q2 20 -12 38l-13 -6q10 -16 7 -30q-3 -12 -18 -10z" fill="url(#metal)"/>
    <circle cx="${r1(len - 9)}" cy="-1" r="6.5" fill="#8b4a18"/><circle cx="${r1(len - 9)}" cy="-1" r="2.6" fill="#ffd9a3"/></g>`;
}
function keySign(x: number, y: number, size: number): string {
  const board = (top: number, width: number, key: string, fill: string): string => {
    const way = Math.sign(width);
    const d = `M0 ${top}h${width}l${15 * way} 15 ${-15 * way} 15h${-width}z`;
    return `<path d="${d}" fill="${fill}" stroke="#0a1f1c" stroke-width="2.5"/>${text(width / 2 + 3 * way, top + 22.5, key, 21, { serif: true, fill: "#2b2118", anchor: "middle" })}`;
  };
  return `<g transform="translate(${x} ${y}) scale(${size})"><ellipse cx="0" cy="4" rx="26" ry="6" fill="#05110f" opacity=".6"/><rect x="-5" y="-132" width="10" height="136" rx="3" fill="#6d3a22" stroke="#0a1f1c" stroke-width="2"/>${board(-124, 48, "G", "#ff9a36")}${board(-88, -40, "D", "#faf6ea")}${board(-52, -48, "Em", "#faf6ea")}</g>`;
}
function triplet(x: number, y: number): string {
  let g = `<ellipse cx="44" cy="8" rx="66" ry="8" fill="#05110f" opacity=".45"/>`;
  for (const i of [0, 1, 2])
    g += `<circle cx="${i * 38}" cy="0" r="24" fill="url(#lamp)"/><ellipse cx="${i * 38}" cy="0" rx="11" ry="8" transform="rotate(-20 ${i * 38} 0)" fill="#ffb04d"/><path d="M${i * 38 + 9.5} -3v-45" stroke="#ffb04d" stroke-width="3.6"/>`;
  return `<g transform="translate(${x} ${y})">${g}<path d="M7.7 -48h79.6" stroke="#ffb04d" stroke-width="9"/><path d="M8 -64v-7h28m24 0h28v7" stroke="#ffcf8d" stroke-width="2.4" fill="none"/>${text(48, -62, "3", 25, { serif: true, fill: "#ffcf8d", anchor: "middle" })}</g>`;
}
function slur(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><path d="M-12 0h120M-12 13h120M-12 26h120" stroke="#e9d3a3" stroke-opacity=".75" stroke-width="2"/><circle cx="12" cy="13" r="16" fill="#ff9a36"/><circle cx="84" cy="13" r="16" fill="#ff9a36"/>${text(12, 20, "5", 20, { serif: true, fill: "#2b2118", anchor: "middle" })}${text(84, 20, "7", 20, { serif: true, fill: "#2b2118", anchor: "middle" })}<path d="M14 -9Q48 -40 82 -9" fill="none" stroke="#ffcf8d" stroke-width="4" stroke-linecap="round"/>${text(48, -31, "h", 21, { serif: true, fill: "#ffcf8d", anchor: "middle" })}</g>`;
}
function card(x: number, y: number): string {
  const fan = (cx: number): string =>
    `<circle cx="${cx}" cy="17" r="11.5" fill="#0d2421" stroke="#7fa79c" stroke-width="1.6"/>` +
    [0, 60, 120, 180, 240, 300]
      .map(
        (a) =>
          `<path d="M${cx} 17q5 -3 4 -10" transform="rotate(${a} ${cx} 17)" stroke="#9cc4b8" stroke-width="2" fill="none"/>`,
      )
      .join("");
  return `<g transform="translate(${x} ${y})"><ellipse cx="36" cy="43" rx="42" ry="5" fill="#05110f" opacity=".55"/><rect x="0" y="0" width="72" height="34" rx="5" fill="#28524b" stroke="#a9cdbf" stroke-width="1.8"/>${fan(20)}${fan(52)}<path d="M10 34v6h34v-6" fill="#e0b25c"/><rect x="-6" y="-4" width="5" height="46" rx="2" fill="#c9d8d0"/></g>`;
}
const spark = (x: number, y: number, size: number): string =>
  `<path transform="translate(${x} ${y}) scale(${size})" d="M0-10Q1.4-1.4 10 0Q1.4 1.4 0 10Q-1.4 1.4-10 0Q-1.4-1.4 0-10Z" fill="#fff3cf"/>`;

// ---------- signs
interface Sign {
  /** Its place in the order. */
  n?: number;
  /** The version it came with. Then it is done, and stays on the road with a check mark. */
  since?: string;
  title: string;
  lines: string[];
  /** The one that comes next. */
  hot?: boolean;
  /** Smaller with distance. */
  scale?: number;
}
function sign(x: number, y: number, w: number, about: Sign): string {
  const { n, since, title, lines, hot = false, scale = 1 } = about;
  const h = 74 + lines.length * 27;
  const built = since !== undefined;
  const [board, ink, words] = built
    ? ["#1b4a42", "#faf6ea", "#c5d9cc"]
    : hot
      ? ["#ff9a36", "#2b2118", "#3b2410"]
      : ["#faf6ea", "#2b2118", "#4d4538"];
  const edge = built ? ' stroke="#8fc3ae" stroke-width="2"' : "";
  const badge = built
    ? `<circle cx="42" cy="42" r="25" fill="#8fc3ae"/><path d="M31 43l8 9 15-19" fill="none" stroke="#0f2f2a" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<circle cx="42" cy="42" r="25" fill="${hot ? "#2b2118" : "#ff9a36"}"/>${text(42, 52, String(n), 28, { serif: true, fill: hot ? "#ffb04d" : "#2b2118", anchor: "middle" })}`;
  return `<g transform="translate(${x} ${y}) scale(${scale})"><rect width="${w}" height="${h}" rx="14" fill="${board}"${edge} filter="url(#drop)"/>${badge}${text(80, 52, title, 30, { serif: true, fill: ink })}${built ? text(w - 20, 50, since, 21, { anchor: "end", weight: 700, fill: "#8fc3ae" }) : ""}${lines.map((l, i) => text(80, 84 + i * 27, l, 21.5, { fill: words })).join("")}</g>`;
}
/** A plectrum that stands on the road. */
function here({ x, y }: Place): string {
  return `<g transform="translate(${r1(x)} ${r1(y)})"><ellipse cx="0" cy="2" rx="24" ry="8" fill="#050d0c" opacity=".6"/><circle cx="0" cy="-40" r="74" fill="url(#lamp)"/><path d="M0 0C-12 -16 -32 -38 -32 -56C-32 -76 -14 -82 0 -82S32 -76 32 -56C32 -38 12 -16 0 0Z" fill="url(#metal)" stroke="#fff3cf" stroke-width="3"/><circle cx="0" cy="-53" r="10" fill="#2b2118"/></g>`;
}
const small = (x: number, y: number, title: string, about: string, right = false): string => {
  const style: Style = { shadow: true, ...(right ? { anchor: "end" } : {}) };
  return (
    text(x, y, title, 26, { ...style, serif: true }) +
    text(x, y + 27, about, 20.5, { ...style, fill: "#b9d0c4" })
  );
};
const lead = (from: string, to: string): string =>
  `<path d="M${from}L${to}" stroke="#ffcf8d" stroke-width="2.6" stroke-dasharray="1 8" stroke-linecap="round"/>`;
const heading = (x: number, y: number, words: string, style: Style = {}): string =>
  text(x, y, words, 19, { fill: "#ffb566", weight: 700, spacing: 2.6, ...style });

// ---------- forest: only where nothing else stands
type Box = [x: number, y: number, width: number, height: number];
const KEEP: Box[] = [
  [596, 1300, 540, 186],
  [64, 1176, 450, 184],
  [806, 1186, 330, 134],
  [670, 1120, 300, 90],
  [660, 1220, 150, 126],
  [640, 940, 496, 176],
  [50, 985, 400, 130],
  [180, 836, 380, 104],
  [735, 830, 150, 96],
  [640, 730, 500, 90],
  [360, 740, 140, 84],
  [170, 662, 400, 66],
  [670, 580, 330, 66],
  [700, 664, 436, 50],
  [50, 1552, 370, 110],
  [800, 1470, 370, 260],
];
const SHADES = ["#24524b", "#1a433d", "#123530", "#0c2a26", "#08201d"];
function forest(): string {
  const trees: { x: number; y: number; size: number }[] = [];
  for (let i = 0; i < 3200; i++) {
    const y = HORIZON + 24 + rnd() ** 1.35 * (GROUND - HORIZON + 30);
    const x = rnd() * (W + 80) - 40;
    const size = 0.28 + depth(y) * 1.45;
    const tall = 100 * size;
    const wide = 26 * size;
    const onWords = KEEP.some(
      ([a, b, w, h]) => x + wide > a && x - wide < a + w && y > b - 6 && y - tall < b + h,
    );
    const onRoad = road.some(
      (p) =>
        Math.abs(p.y - y) < 14 + tall && p.y < y + 12 && Math.abs(p.x - x) < p.w * 1.3 + wide + 6,
    );
    const onTree = trees.some(
      (t) => Math.abs(t.x - x) < wide * 0.62 && Math.abs(t.y - y) < 7 + 16 * depth(y),
    );
    if (!onWords && !onRoad && !onTree) trees.push({ x, y, size });
  }
  return trees
    .toSorted((a, b) => a.y - b.y)
    .map(({ x, y, size }) => {
      const fill = SHADES[Math.min(4, Math.floor(depth(y) * 5.2))];
      return `<use href="#fir" transform="translate(${r1(x)} ${r1(y - 97 * size)}) scale(${Math.round(size * 100) / 100})" fill="${fill}"/>`;
    })
    .join("");
}
const stars = Array.from({ length: 120 }, () => {
  let x: number;
  let y: number;
  do {
    y = rnd() ** 1.2 * 470;
    x = rnd() * W;
  } while ((x < 560 && y > 40 && y < 370) || (x > 640 && y > 70 && y < 360));
  return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(0.7 + rnd() * 1.5)}" opacity="${r1(0.35 + rnd() * 0.6)}"/>`;
}).join("");
function firefly(): string {
  const place = road[Math.floor(rnd() * road.length * 0.62)];
  const [x, y] = place
    ? across(place, (rnd() > 0.5 ? 1 : -1) * (1.4 + rnd() * 1.8))
    : ([0, 0] satisfies Point);
  const onWords = KEEP.some(
    ([a, b, w, h]) => x > a - 12 && x < a + w + 12 && y - 20 > b - 12 && y - 20 < b + h + 12,
  );
  if (!place || onWords) return firefly();
  const size = 0.5 + depth(place.y);
  return `<circle cx="${r1(x)}" cy="${r1(y - 20)}" r="${r1(7 * size)}" fill="url(#lamp)"/><circle cx="${r1(x)}" cy="${r1(y - 20)}" r="${r1(1.9 * size)}" fill="#ffe9ae"/>`;
}
const flies = (): string => Array.from({ length: 34 }, firefly).join("");

// ---------- later, maybe: a constellation
const STARS: Point[] = [
  [806, 176],
  [1004, 232],
];
const constellation = `<path d="M${STARS.map((c) => c.join(" ")).join("L")}" fill="none" stroke="#ffe2ad" stroke-opacity=".6" stroke-width="2" stroke-dasharray="3 7"/>${STARS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="34" fill="url(#lamp)"/>${spark(x, y, 1.9)}`).join("")}`;

const cabin = `<g transform="translate(300 1373) scale(1.6)">
  <path d="M457 114V80h11v34zM455 80h15v5h-15z" fill="#2c5a51"/><path d="M356 197v-56l46-40 42 38v58" fill="url(#wood)"/><path d="M444 139h57v58h-57z" fill="#512f23"/>
  <path d="M346 149l56-55 75 3 39 49h-79l-35-38-45 41z" fill="#0b201d"/><path d="M348 147l54-53 75 3" stroke="#ffc269" stroke-width="3" fill="none"/>
  <path d="M377 196v-44h23v44M406 151h21v23h-21zM395 126h13v14h-13zM456 153h27v22h-27z" fill="#ffbd59"/><path d="M387 152v44m30-45v23m-11-12h21m42-9v22m-13-11h27" stroke="#643424" stroke-width="3"/>
  <path d="M341 158l14-12h84l17 12zM351 158h5v43h-5zm86 0h5v43h-5zM338 195h176v9H338z" fill="#142421"/><circle cx="366" cy="166" r="46" fill="url(#lamp)"/><circle cx="366" cy="166" r="5" fill="#fff3bc"/></g>`;

const NOT_PLANNED = [
  { words: "Prices, subscriptions or ads", x: 64, width: 326 },
  { words: "Public tabs or a feed", x: 408, width: 256 },
  { words: "A server of ours to sign up for", x: 682, width: 352 },
]
  .map(
    ({ words, x, width }) =>
      `<rect x="${x}" y="1794" width="${width}" height="42" rx="21" fill="#0f2f2a" stroke="#3d6f66" stroke-width="1.6"/><path d="M${x + 19} 1808l14 14m0-14l-14 14" stroke="#e08a5a" stroke-width="3" stroke-linecap="round"/>${text(x + 45, 1822, words, 20, { fill: "#d5e3d6" })}`,
  )
  .join("");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0b2627"/><stop offset=".42" stop-color="#1c4e4e"/><stop offset=".74" stop-color="#488079"/><stop offset=".93" stop-color="#e3a968"/><stop offset="1" stop-color="#ffdf98"/></linearGradient>
<linearGradient id="land" x2="0" y2="1"><stop stop-color="#2f6259"/><stop offset=".25" stop-color="#1f4c45"/><stop offset=".6" stop-color="#14382f"/><stop offset="1" stop-color="#0b2320"/></linearGradient>
<linearGradient id="neck" gradientUnits="userSpaceOnUse" x1="0" y1="${HORIZON}" x2="0" y2="${GROUND}"><stop stop-color="#8a5230"/><stop offset=".4" stop-color="#5d3320"/><stop offset="1" stop-color="#3a1f14"/></linearGradient>
<linearGradient id="metal" x2="0" y2="1"><stop stop-color="#ffc27a"/><stop offset=".5" stop-color="#f0913a"/><stop offset="1" stop-color="#b85f1c"/></linearGradient>
<radialGradient id="glow"><stop stop-color="#ffde85"/><stop offset="1" stop-color="#ff992f" stop-opacity="0"/></radialGradient>
<radialGradient id="lamp"><stop stop-color="#ffd27a" stop-opacity=".75"/><stop offset="1" stop-color="#ff992f" stop-opacity="0"/></radialGradient>
<path id="fir" d="M0 0l-5 18 3-1-9 16 5-1-10 17 6-2-11 20 9-3-14 21 23-4v16h6V81l22 4-13-21 8 3-11-20 7 2-10-17 5 1-9-16 3 1z"/>
<pattern id="wood" width="7" height="8" patternUnits="userSpaceOnUse"><rect width="7" height="8" fill="#803f26"/><path d="M0 0h7" stroke="#3f3125" stroke-width="2"/></pattern>
<pattern id="grain" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r=".85" fill="#ffe9b3" opacity=".10"/></pattern>
<filter id="soft" x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="16"/></filter>
<filter id="word" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="5" flood-color="#061a18" flood-opacity=".95"/></filter>
<filter id="drop" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="7" stdDeviation="8" flood-color="#020b0a" flood-opacity=".55"/></filter>
</defs>
<rect width="${W}" height="${HORIZON + 60}" fill="url(#sky)"/>
<g fill="#fff6ce">${stars}</g>
<circle cx="604" cy="446" r="190" fill="url(#glow)" opacity=".5"/><circle cx="604" cy="446" r="92" fill="#ffdda0"/><g fill="#f3c987" opacity=".55"><circle cx="572" cy="420" r="15"/><circle cx="634" cy="470" r="21"/><circle cx="628" cy="404" r="8"/></g>
<path d="M0 520l120-92 70 46 92-70 86 74 74-34 70 58 92-26 88 34 96-74 74 42 96-82 84 66 100-70 58 40v260H0z" fill="#64857a"/>
<path d="M282 404l36 32-22-4-16 16-14-22-20 8zM958 396l34 27-19-3-14 14-14-18-20 6z" fill="#dfe6d2" opacity=".5"/>
<path d="M0 556l90-54 84 38 90-46 104 48 92-26 80 34 130 8 104-34 82 24 96-52 86 40 92-46 70 30v240H0z" fill="#3d6f66"/>
<path d="M0 ${HORIZON + 18}Q300 ${HORIZON - 24} 604 ${HORIZON}T${W} ${HORIZON + 10}V${H}H0z" fill="url(#land)"/>
<g opacity=".45"><path d="M0 760Q300 690 640 742T1200 700V1000H0z" fill="#1a443d"/><path d="M0 1010Q360 930 700 1000T1200 940V1400H0z" fill="#123630"/><path d="M0 1300Q420 1230 760 1310T1200 1250V1860H0z" fill="#0d2a26"/></g>
${forest()}
<!-- from the door to the road -->
<path d="M921 1694Q914 1712 848 1704T690 1652" fill="none" stroke="#071816" stroke-width="30" opacity=".6"/><path d="M921 1694Q914 1712 848 1704T690 1652" fill="none" stroke="#da883a" stroke-width="20"/>
<!-- the side road that ends -->
<g><path d="M470 1062Q420 1100 372 1098T262 1078" fill="none" stroke="#071816" stroke-width="42" stroke-linecap="round" opacity=".7"/><path d="M470 1062Q420 1100 372 1098T262 1078" fill="none" stroke="#3b2a20" stroke-width="32" stroke-linecap="round"/><path d="M470 1062Q420 1100 372 1098T262 1078" fill="none" stroke="#8b7152" stroke-width="2.5" stroke-dasharray="12 12"/></g>
${neck()}${strings()}${pianoCrossing(stopAt(420, 1440))}
${capo(stopAt(552, 1088), 0.86)}${triplet(764, 916)}${slur(382, 790)}${flies()}
<g transform="translate(330 1060) rotate(4)"><rect x="-6" y="-14" width="8" height="58" fill="#5b3522"/><rect x="66" y="-14" width="8" height="58" fill="#5b3522"/><rect x="-22" y="-8" width="112" height="19" rx="3" fill="#faf6ea"/><path d="M-14 11l14-19h17l-14 19zM20 11l14-19h17l-14 19zM54 11l14-19h17l-14 19z" fill="#d9632b"/></g>
${keySign(742, 1338, 0.92)}
${here(stopAt(708, 1210))}
${card(730, 676)}
${spark(560, 612, 1.5)}${spark(606, 636, 1)}${spark(620, 604, 0.7)}${spark(543, 640, 0.75)}
${cabin}

<path d="M0 1700Q300 1650 640 1700T1200 1696V1860H0z" fill="#081c19"/>
<rect width="${W}" height="${H}" fill="url(#grain)"/>

<!-- words -->
<g transform="translate(64 62) scale(1.75)"><rect width="32" height="32" fill="#f0913a" rx="6"/><path stroke="#2b2118" stroke-width="1.6" d="M7 8.5h18M7 16h18M7 23.5h18"/><circle cx="13" cy="16" r="4.6" fill="#2b2118"/></g>
${text(134, 105, "Plucksight", 44, { serif: true })}
${text(62, 214, "The road", 82, { serif: true })}${text(62, 300, "ahead.", 82, { serif: true, fill: "#ff9a36" })}
${text(64, 350, "No dates, and the order can change.", 23, { fill: "#d5e3d6" })}
${heading(905, 104, "LATER, MAYBE", { anchor: "middle" })}${constellation}
${text(806, 236, "Desktop app", 21, { anchor: "middle", weight: 600 })}${text(806, 261, "one download", 19, { anchor: "middle", fill: "#c5d9cc" })}
${text(1004, 292, "Android app", 21, { anchor: "middle", weight: 600 })}${text(1004, 317, "same server", 19, { anchor: "middle", fill: "#c5d9cc" })}

${small(508, 612, "Parts that share their chords", "Told apart by how they sound", true)}
${small(676, 612, "Testing and polish", "A round through the whole app")}
${small(560, 694, "Intel and AMD graphics cards", "Drafted, not tried on a real card yet", true)}
${heading(1136, 700, "AFTER THAT", { anchor: "end" })}

${lead("580 790", "644 780")}${sign(652, 738, 604, { n: 3, title: "Hammer-ons, slides and bends", lines: ["By hand first, then found by the app"], scale: 0.8 })}
${lead("556 898", "622 898")}${sign(190, 846, 412, { n: 2, title: "Triplets", lines: ["Rhythm beyond sixteenths"], scale: 0.87 })}
${lead("604 1062", "640 1052")}${sign(646, 984, 490, { n: 1, title: "Better capos", lines: ["Fewer that nobody needs,", "and fewer that go missing"], hot: true })}
${heading(1136, 962, "NEXT", { anchor: "end" })}
${heading(64, 1010, "TRIED, AND STOPPED", { fill: "#e08a5a" })}${text(64, 1038, "More exact single notes", 20.5, { fill: "#d5e3d6" })}${text(64, 1063, "with a full band", 20.5, { fill: "#d5e3d6" })}

${heading(790, 1150, "YOU ARE HERE")}${text(790, 1176, "Version 0.1.4", 21, { weight: 600, shadow: true })}
${lead("518 1222", "628 1222")}${sign(64, 1178, 520, { since: "0.1.4", title: "Work a song out again", lines: ["A new tab from a newer version"], scale: 0.86 })}
${sign(822, 1210, 392, { since: "0.1.4", title: "Song details", lines: ["Title, artist, album and cover,", "read from your file"], scale: 0.8 })}
${lead("430 1318", "476 1318")}${sign(64, 1284, 480, { since: "0.1.3", title: "Choose the key", lines: ["By its name, and correct a wrong one"], scale: 0.72 })}
${lead("508 1432", "596 1432")}${sign(604, 1352, 532, { since: "0.1.3", title: "A guitar version", lines: ["For songs with hardly any guitar.", "A first version, new and rough"] })}
${heading(1136, 1196, "DONE", { anchor: "end", fill: "#a9d8c5" })}

${heading(64, 1580, "WHERE THE ROAD BEGAN")}${text(64, 1618, "Chords, tabs and play-along,", 24, { weight: 600 })}${text(64, 1649, "on your own computer", 24, { weight: 600 })}
${heading(64, 1774, "NOT ON THIS ROAD", { fill: "#8fb3a5" })}
${NOT_PLANNED}
</svg>`;

const font = async (family: string, file: string): Promise<string> => {
  const data = (await Bun.file(join(FONTS, file)).bytes()).toBase64();
  return `@font-face{font-family:${family};src:url(data:font/woff2;base64,${data});font-weight:200 900}`;
};
const style = [
  await font("Besley", "besley/files/besley-latin-wght-normal.woff2"),
  await font(
    "Atkinson",
    "atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2",
  ),
  "*{margin:0}svg{display:block}",
].join("");

const browser = await chromium.launch(
  existsSync(PREINSTALLED) ? { executablePath: PREINSTALLED } : {},
);
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
await page.setContent(`<style>${style}</style>${svg}`);
await page.evaluate(() => document.fonts.ready);
const png = (await page.screenshot()).toBase64();
// The browser can write WebP too, a quarter of the size.
const webp = await page.evaluate(async (data) => {
  const picture = new Image();
  picture.src = `data:image/png;base64,${data}`;
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d")?.drawImage(picture, 0, 0);
  return canvas.toDataURL("image/webp", 0.88).split(",")[1] ?? "";
}, png);
await browser.close();
await Bun.write(OUT, Uint8Array.fromBase64(webp));
process.stdout.write(`${OUT}\n`);
