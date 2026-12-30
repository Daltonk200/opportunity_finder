// Draws the people scenes into public/art/*.svg. Figures: Open Peeps by Pablo Stanley (CC0),
// through react-peeps (MIT), which is only needed while running this script, not by the app:
//   npm i --no-save react-peeps react-dom && node scripts/build-art.mjs
// Plain .svg files (not inlined in the JS) so phones load each picture once and cache it.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(process.env.PEEPS_FROM ?? import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const peeps = require("react-peeps");
const Peep = peeps.default?.default ?? peeps.default;

const INK = "var(--i)", PAPER = "var(--p)", ACCENT = "var(--a)", SOFT = "var(--s)";
// The file follows the phone's or computer's light / dark setting by itself, like the app.
const STYLE = `<style>:root{--i:#2c2c2b;--p:#fff;--a:#1f6f5c;--s:#dcebe5}@media(prefers-color-scheme:dark){:root{--i:#1b1b1a;--p:#efece6;--a:#1f6f5c;--s:#4a8775}}</style>`;
const LINE = `stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"`;

function figure(props, x, y, w, flip = false) {
  const s = renderToStaticMarkup(React.createElement(Peep, { strokeColor: INK, backgroundColor: PAPER, ...props }));
  const vb = s.match(/viewBox="([^"]+)"/)[1];
  const [, , vw, vh] = vb.split(/\s+/).map(Number);
  const inner = s.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "").replace(/\d+\.\d{2,}/g, (n) => String(+(+n).toFixed(1)));
  const fig = `<svg x="${x}" y="${y}" width="${w}" height="${Math.round((w * vh) / vw)}" viewBox="${vb}" overflow="visible">${inner}</svg>`;
  return flip ? `<g transform="translate(${2 * x + w} 0) scale(-1 1)">${fig}</g>` : fig;
}
// An opportunity card: title lines and a state (tick, question mark or cross).
function card(x, y, state, rot = 0) {
  const mark = {
    yes: `<circle cx="34" cy="36" r="17" fill="${ACCENT}" stroke="none"/><path d="M26 37l6 6 11-13" fill="none" stroke="${PAPER}"/>`,
    ask: `<circle cx="34" cy="36" r="17" fill="${PAPER}"/><path d="M29 32c0-7 11-7 11 0 0 5-6 5-6 9M34 47v.1" fill="none" stroke-width="4"/>`,
    no: `<circle cx="34" cy="36" r="17" fill="${PAPER}"/><path d="M28 30l12 12M40 30L28 42" fill="none" stroke-width="4"/>`,
  }[state];
  return `<g transform="translate(${x} ${y}) rotate(${rot} 80 50)" ${LINE}><rect width="160" height="98" rx="10" fill="${PAPER}"/>${mark}<path d="M66 28h70M66 46h44" fill="none"/><path d="M20 74h${state === "yes" ? 84 : 56}" fill="none" stroke="${state === "yes" ? ACCENT : INK}"/></g>`;
}
const calendar = (x, y) => `<g transform="translate(${x} ${y})" ${LINE}><rect y="10" width="104" height="94" rx="10" fill="${PAPER}"/><path d="M0 38h104" fill="none"/><path d="M28 0v20M76 0v20" fill="none"/><rect x="60" y="66" width="24" height="20" rx="4" fill="${ACCENT}" stroke="none"/><path d="M22 58h.1M44 58h.1M22 80h.1M44 80h.1" fill="none" stroke-width="8"/></g>`;
const globe = (x, y, r) => `<g ${LINE} fill="none"><circle cx="${x}" cy="${y}" r="${r}" fill="${PAPER}"/><ellipse cx="${x}" cy="${y}" rx="${r * 0.42}" ry="${r}"/><path d="M${x - r} ${y}h${2 * r}M${x - r * 0.86} ${y - r * 0.5}h${1.72 * r}M${x - r * 0.86} ${y + r * 0.5}h${1.72 * r}"/></g>`;
const blob = (cx, cy, rx, ry) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${SOFT}"/>`;

const scenes = {
  // Sign-in: someone at a laptop, the posts already sorted around them.
  search: blob(300, 300, 250, 205) + card(22, 70, "no", -6) + card(410, 96, "yes", 5) + globe(300, 62, 38) +
    figure({ body: "Geek", face: "Smile", hair: "Twists", accessory: "GlassRound" }, 135, 110, 330) +
    `<g transform="translate(461 434) rotate(-8)" ${LINE}><ellipse rx="19" ry="21" fill="${PAPER}" stroke="none"/><path d="M-9 1l6 6 12-14" fill="none" stroke="${ACCENT}"/></g>`,
  // First profile: telling the app who you are.
  hello: blob(300, 310, 235, 195) + card(396, 150, "yes", 4) +
    figure({ body: "Paper", face: "Smile", hair: "BantuKnots" }, 110, 90, 340),
  // Profiles: a group of friends with different paths.
  friends: blob(300, 345, 270, 190) +
    figure({ body: "Hoodie", face: "Calm", hair: "FlatTop", facialHair: "Goatee" }, 14, 205, 255) +
    figure({ body: "ButtonShirt", face: "Smile", hair: "LongAfro", accessory: "GlassRound" }, 335, 205, 255, true) +
    figure({ body: "Device", face: "Cheeky", hair: "CornRows" }, 170, 180, 270),
  // The AI reading posts.
  reader: blob(300, 310, 235, 195) + card(20, 110, "ask", -5) + card(420, 90, "yes", 6) +
    figure({ body: "Device", face: "Driven", hair: "Afro", accessory: "GlassRoundThick" }, 135, 100, 330),
  // Nothing here (yet).
  empty: blob(300, 310, 235, 195) + calendar(440, 110) +
    figure({ body: "Coffee", face: "Calm", hair: "ShortCurly" }, 120, 95, 340),
  // Something went wrong / needs you.
  stuck: blob(300, 310, 235, 195) + card(415, 90, "ask", 6) +
    figure({ body: "Explaining", face: "Concerned", hair: "TwistsVolumed" }, 110, 95, 340),
  // Feedback: an idea to share.
  ideas: blob(300, 310, 235, 195) + `<g transform="translate(492 170)" ${LINE}><path d="M-24 34c0-16-26-26-26-56a50 50 0 0 1 100 0c0 30-26 40-26 56z" fill="${PAPER}"/><path d="M-20 52h40M-12 68h24" fill="none"/><path d="M-14 -14l14 14 14-14M0 0v32" fill="none" stroke="${ACCENT}"/><path d="M-78 -28h-18M78 -28h18M-56 -78l-12-12M56 -78l12-12" fill="none"/></g>` +
    figure({ body: "PointingUp", face: "Smile", hair: "BunCurly" }, 100, 95, 340),
  // 404: reading a map, facing the text on the left.
  lost: blob(300, 310, 235, 195) + figure({ body: "Paper", face: "Concerned", hair: "MediumBangsFilled" }, 130, 110, 340, true) +
    `<g fill="none" ${LINE}><circle cx="470" cy="98" r="54" fill="${PAPER}"/><path d="M452 86c0-24 36-24 36-2 0 16-18 16-18 28M470 128v.1"/></g>`,
};

const out = path.join(import.meta.dirname, "../public/art");
for (const [name, body] of Object.entries(scenes)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 520">${STYLE}<clipPath id="c"><rect width="600" height="520"/></clipPath><g clip-path="url(#c)">${body}</g></svg>`;
  fs.writeFileSync(path.join(out, `${name}.svg`), svg);
  console.log(name, (svg.length / 1024).toFixed(0) + " KB");
}
