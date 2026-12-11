import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { MAP_H, MAP_ROWS, MAP_W, PLACES } from "./nycmap.js";
import { AVG, CNT, REAL } from "./heights.js";

// One dusk sky, shared by the dome, the fog, the glass and the water so they all agree.
const SKY = `
  const vec3 SUN = vec3(-0.857, 0.206, -0.457);
  float n21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(n21(i), n21(i + vec2(1, 0)), f.x), mix(n21(i + vec2(0, 1)), n21(i + vec2(1, 1)), f.x), f.y); }
  vec3 sky(vec3 d){
    float h = clamp(d.y, 0.0, 1.0);
    float az = max(dot(normalize(d.xz + 1e-5), normalize(SUN.xz)), 0.0);
    vec3 c = mix(vec3(0.17, 0.11, 0.34), vec3(0.02, 0.03, 0.10), smoothstep(0.08, 0.6, h));
    vec3 hor = mix(vec3(0.30, 0.17, 0.42), vec3(1.0, 0.45, 0.30), pow(az, 2.0));
    c = mix(hor, c, smoothstep(0.0, 0.24, h));
    c += vec3(1.0, 0.5, 0.22) * pow(az, 40.0) * exp(-h * 12.0) * 0.45;
    return c;
  }`;

// Colours are authored exactly as they should appear on screen, like an old console palette.
THREE.ColorManagement.enabled = false;

// ---------------------------------------------------------------- city data
const hash = (x, y) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
// New Jersey is not in the borough data, so fill in the far bank of the Hudson.
const EXT = MAP_ROWS.map((r) => r.split(""));
{
  let nj = 60;
  for (let y = 0; y < MAP_H; y++) {
    const m = MAP_ROWS[y].search(/[MmXx]/);
    const st = MAP_ROWS[y].search(/[Ss]/);
    if (m >= 0) nj = m - 4;
    else if (st >= 0) nj = st - 2;
    if (y > 114) nj = Math.min(nj, 8);
    for (let x = 0; x < nj; x++) if (EXT[y][x] === ".") EXT[y][x] = "J";
  }
}
// Real park outlines (corner coordinates), so Central Park is the long green rectangle everyone knows.
{
  const toG = ([lat, lon]) => [((lon + 74.262) / 0.564) * 128, ((40.92 - lat) / 0.428) * 128];
  const PARKS = [
    [[40.7681, -73.9819], [40.7644, -73.973], [40.7969, -73.9492], [40.8006, -73.9582]],
    [[40.672, -73.971], [40.6614, -73.9625], [40.651, -73.964], [40.652, -73.9735], [40.662, -73.98]],
  ].map((poly) => poly.map(toG));
  const inside = (px, py, poly) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const ch = EXT[y][x];
      if (ch === "." || ch === "J") continue;
      const hit = PARKS.some((poly) => inside(x + 0.5, y + 0.5, poly));
      const near = PARKS.some((poly) => inside(x + 0.5, y + 0.5, poly.map(([a, b], i, arr) => { const cx = arr.reduce((t, q) => t + q[0], 0) / arr.length, cy = arr.reduce((t, q) => t + q[1], 0) / arr.length; return [cx + (a - cx) * 1.6, cy + (b - cy) * 1.6]; })));
      if (hit) EXT[y][x] = ch.toLowerCase();
      else if (near && ch === ch.toLowerCase()) EXT[y][x] = ch.toUpperCase();
    }
}
const cell = (x, y) => (y < 0 || y >= MAP_H || x < 0 || x >= MAP_W ? "." : EXT[y][x]);
const place = (name) => {
  const p = PLACES.find((q) => q[0] === name);
  return [p[1], p[2]];
};
const MIDTOWN = place("Midtown");
const FIDI = place("FiDi");
const LIC = place("Long Island City");
const BKH = place("Brooklyn Heights");
const DUMBO = place("DUMBO");
const CHRYSLER = [MIDTOWN[0] + 2, MIDTOWN[1]];
const LIBERTY = [FIDI[0] - 5, FIDI[1] + 6];
const PEAKS = [
  [MIDTOWN, 40, 7],
  [FIDI, 36, 4],
  [LIC, 18, 3],
  [BKH, 18, 3],
  [[49, 61], 16, 2.5],
];
function heightAt(x, y) {
  const ch = cell(x, y);
  if (ch === "." || ch === ch.toLowerCase()) return 0;
  if (ch !== "J") return REAL[y * MAP_W + x] || 0;
  const h = hash(x, y);
  if (h % 17 === 0 || (ch === "J" && h % 3 === 0)) return 0;
  let extra = 0;
  for (const [[cx, cy], w, r] of PEAKS) extra += w * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (r * r)));
  const base = ch === "S" ? 4 + (h % 3) : 5 + (h % 6);
  return Math.round(base + extra * (0.45 + (((h >>> 5) % 100) / 100) * 0.75));
}
const LANDMARK = new Map([
  [MIDTOWN.join(), 76],
  [FIDI.join(), 82],
  [CHRYSLER.join(), 62],
]);
const UNIT = 1 / 5;
const roofY = (gx, gy) => ((LANDMARK.get(gx + "," + gy) || heightAt(gx, gy)) * UNIT);
const HALF = MAP_W / 2;
const wx = (gx) => gx + 0.5 - HALF;
const wz = (gy) => gy + 0.5 - MAP_H / 2;

const GROUND = { J: "#22222c", M: "#2a2440", K: "#1f2a3c", Q: "#2e2a2a", X: "#33222c", S: "#1f3030" };
const LOW = {
  J: ["#5a5a6a", "#6a6460", "#4f5868", "#6a5a5a"],
  M: ["#6a5a9c", "#7a6ab0", "#8a5a7a", "#5a5a8a"],
  K: ["#9a5244", "#8a4638", "#a86a4c", "#7a5a4a"],
  Q: ["#b08050", "#a07048", "#c0905a", "#8a7a5a"],
  X: ["#a0506a", "#8a4660", "#b06a78", "#7a4a58"],
  S: ["#4a8a70", "#3f7a64", "#5a9a7a", "#6a8a5a"],
};
const GLASS = ["#3f6ea8", "#4a8ab8", "#5560b0", "#2f8f9f", "#7a6ac0", "#4878c8"];
const BOROUGH = { J: "New Jersey", M: "Manhattan", K: "Brooklyn", Q: "Queens", X: "the Bronx", S: "Staten Island" };

let NOTES = [
  ["Astoria", "You'll find your people here. It took me eight months and one very bad trivia team."],
  ["Flushing", "Go get soup dumplings alone. Nobody is looking, and they are better hot."],
  ["Williamsburg", "I cried on a bench right here in 2024. I'm fine now. You will be too."],
  ["East Village", "Take them to the place with the bad lighting and the good pierogi. Trust me."],
  ["Midtown", "The job is not your whole life. Look up, the Chrysler Building is right there."],
  ["Harlem", "New apartment, new keys, same you. That's good news."],
  ["Park Slope", "Sit on a stoop for ten minutes. Someone's dog will come say hi."],
  ["Coney Island", "Ride the Cyclone and scream. It's cheaper than therapy and it works for an hour."],
  ["Bushwick", "Say yes to the weird rooftop thing. That's where I met everyone I love."],
  ["Long Island City", "Close the laptop. The skyline from the pier is free tonight."],
  ["Central Park", "I restarted at 34. I walked this loop every morning until it felt like mine."],
  ["St. George", "The ferry is free and the view is the whole reason you moved here."],
  ["Fordham", "Your first year here counts double. You're doing better than you think."],
  ["Jackson Heights", "Order the momos and ask the person next to you what's good. That's a conversation."],
  ["West Village", "Walk them home the long way. This part doesn't come back."],
  ["Bed-Stuy", "You don't have to be good company yet. Let your friends feed you."],
  ["Chinatown", "Cash only, no menu you can read, point at something. Welcome to New York."],
  ["Washington Heights", "The city doesn't know who you used to be. Use that."],
  ["DUMBO", "If they'll wait for the F train with you at 1am, keep them."],
  ["Mott Haven", "Rent is due and you're still here. That counts as winning."],
  ["Upper West Side", "The bookstore is open late. Nobody there is in a hurry either."],
  ["Rockaway Beach", "Take the A all the way out. The ocean is very good at perspective."],
  ["Greenpoint", "Take a different route home for a while. The city gets big again."],
  ["Sunset Park", "Find your one bodega. Once they know your order, you live here."],
].map(([name, body]) => ({ name, body, g: place(name), read: false }));

// ---------------------------------------------------------------- art styles
const base = {
  cine: 0, px: 3, smooth: false, bg: "#0a0d24", fog: "#0a0d24", density: 0.00006, sea: "#0a1030", ground: [1, 1, 1],
  winA: "#ffd161", winB: "#fff2b8", winDark: "#080a1c", win: 1, day: 0, edge: 0, edgeCol: "#6fe0ff", fill: "#000000",
  snowRoof: 0, toon: 0, snap: 0, tint: [1, 1, 1], beam: "#ffd24a", beamRead: "#5a5a80", snow: 0.75, snowSize: 1.6, stars: 1, sun: null,
  pal: 0, depth: 0, scan: 0, crt: 0, outline: 0, glow: 0, sat: 1,
  head: '"Press Start 2P", monospace', body: '"VT323", monospace', headScale: 1,
  ui: "#ffe066", ink: "#ffffff", panel: "rgba(26,31,74,0.94)", border: "#ffffff", shadow: "#000000", wave: "square", tempo: 150,
};
const STYLES = [
  { name: "BLUE HOUR", sub: "Full resolution. Dusk sky, glass reflections, real water, bloom.", cine: 1, smooth: true, bg: "#05060f", density: 0.000035, stars: 0, snow: 0.35, snowSize: 2, beam: "#ffcc55", beamRead: "#4a4a70", head: '"Orbitron", sans-serif', headScale: 1.15, ui: "#ffd27a", ink: "#f4f0ff", panel: "rgba(10,10,26,0.72)", border: "rgba(255,210,122,0.9)", shadow: "rgba(0,0,0,0.6)", wave: "sine", tempo: 110 },
  { name: "MIDNIGHT 32-BIT", sub: "Low-poly night. Wobbly vertices and dithered colour.", snap: 110, depth: 1, glow: 0.4 },
  { name: "DOT MATRIX", sub: "Four shades of green, like a 1989 handheld.", px: 4, pal: 1, stars: 0, snow: 0, bg: "#d0e0b0", fog: "#d0e0b0", density: 0.00012, sea: "#6a8a5a", ground: [2, 2, 2], day: 0.9, win: 0.6, beam: "#405020", beamRead: "#a0b080", ui: "#0f380f", ink: "#0f380f", panel: "#9bbc0f", border: "#0f380f", shadow: "#0f380f", tempo: 130 },
  { name: "1-BIT INK", sub: "Black and cream, dithered by hand.", px: 2, pal: 2, day: 0.25, bg: "#000000", fog: "#000000", sea: "#000000", ground: [0.5, 0.5, 0.5], snow: 0.5, ui: "#e8e6d0", ink: "#e8e6d0", panel: "#14141c", border: "#e8e6d0", shadow: "#000000", wave: "triangle", tempo: 110 },
  { name: "CEL-SHADED DAY", sub: "Toon bands, black outlines, a bright afternoon.", px: 1.5, bg: "#7ec8f0", fog: "#cfeaff", density: 0.00005, sea: "#2fa8d8", ground: [2.7, 2.9, 2.4], win: 0.3, day: 1, toon: 1, outline: 1, stars: 0, snow: 0, beam: "#ffffff", beamRead: "#9ad0f0", sat: 1.3, sun: "#fff6c0", head: '"Bungee", sans-serif', headScale: 1.25, ui: "#ffcf2e", ink: "#14213d", panel: "rgba(255,255,255,0.95)", border: "#14213d", shadow: "#14213d", wave: "triangle", tempo: 160 },
  { name: "NEON GRID", sub: "Glowing outlines in a synth haze.", px: 2, bg: "#0b0220", fog: "#2a0550", density: 0.00009, sea: "#0b0220", ground: [0.35, 0.2, 0.6], edge: 1, edgeCol: "#00f0ff", fill: "#0a0218", win: 0.6, winA: "#ff3df0", winB: "#00f0ff", glow: 1.1, scan: 0.25, beam: "#ff3df0", beamRead: "#4a2a80", sun: "#ff5aa8", snow: 0, head: '"Orbitron", sans-serif', headScale: 1.2, ui: "#00f0ff", ink: "#ffd6fb", panel: "rgba(20,4,40,0.92)", border: "#ff3df0", shadow: "#000000", wave: "sawtooth", tempo: 140 },
  { name: "64-BIT FOG", sub: "Soft, bright and foggy, like a 1998 cartridge.", px: 2.5, smooth: true, bg: "#8fb0e8", fog: "#8fb0e8", density: 0.00038, sea: "#3a6ad0", ground: [2.4, 2.4, 2.4], day: 0.9, win: 0.5, sat: 1.4, stars: 0, snow: 0, beam: "#fff27a", beamRead: "#9ab0e0", head: '"Bungee", sans-serif', headScale: 1.2, ui: "#ffd21f", ink: "#ffffff", panel: "rgba(30,60,160,0.92)", border: "#ffd21f", wave: "sine", tempo: 150 },
  { name: "SNOW GLOBE", sub: "White rooftops and a heavy December snowfall.", px: 2.5, bg: "#a9bfe0", fog: "#a9bfe0", density: 0.00017, sea: "#3a5a8a", ground: [3, 3.2, 3.6], snowRoof: 1, day: 0.55, stars: 0, snow: 1, snowSize: 2.6, beam: "#ffe066", ui: "#c8102e", ink: "#14213d", panel: "rgba(255,255,255,0.95)", border: "#c8102e", shadow: "#14213d", wave: "triangle", tempo: 120 },
  { name: "ARCADE CRT", sub: "Curved glass, scanlines and colour bleed.", crt: 1, scan: 0.6, glow: 0.6, sat: 1.25, tempo: 165 },
  { name: "VECTOR", sub: "Phosphor wireframe on black.", px: 1.5, bg: "#000000", fog: "#000000", density: 0.00012, sea: "#000000", ground: [0, 0.14, 0.06], edge: 1, edgeCol: "#5cff8a", fill: "#000000", win: 0, glow: 1.3, snow: 0, beam: "#5cff8a", beamRead: "#1a5a2a", ui: "#5cff8a", ink: "#5cff8a", panel: "rgba(0,0,0,0.9)", border: "#5cff8a", shadow: "#0a3a1a", wave: "sawtooth", tempo: 135 },
].map((s) => ({ ...base, ...s }));

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.3, 700);
const target = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

const post = {
  tDiffuse: { value: target.texture }, uRes: { value: new THREE.Vector2(4, 4) },
  uPal: { value: 0 }, uDepth: { value: 0 }, uScan: { value: 0 }, uCRT: { value: 0 }, uOutline: { value: 0 }, uGlow: { value: 0 }, uSat: { value: 1 },
};
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postScene.add(
  new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: post,
      depthTest: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uRes;
        uniform float uPal, uDepth, uScan, uCRT, uOutline, uGlow, uSat;
        varying vec2 vUv;
        float b2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
        float bayer(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
        vec3 samp(vec2 uv){ return texture2D(tDiffuse, uv).rgb; }
        void main(){
          vec2 uv = vUv;
          if (uCRT > 0.5) { vec2 c = uv * 2.0 - 1.0; c *= 1.0 + dot(c, c) * 0.07; uv = c * 0.5 + 0.5; }
          vec3 col = samp(uv);
          if (uCRT > 0.5) col = vec3(samp(uv + vec2(0.003, 0.0)).r, col.g, samp(uv - vec2(0.003, 0.0)).b);
          vec2 px = 1.0 / uRes;
          if (uOutline > 0.5) {
            vec3 a = samp(uv + vec2(px.x, 0.0)), b = samp(uv + vec2(0.0, px.y));
            float e = length(col - a) + length(col - b);
            col *= 1.0 - smoothstep(0.16, 0.3, e);
          }
          if (uGlow > 0.0) {
            vec3 g = vec3(0.0);
            for (int i = 0; i < 8; i++) {
              float an = float(i) * 0.7854; vec2 o = vec2(cos(an), sin(an));
              g += max(samp(uv + o * px * 3.0) - 0.45, 0.0) + max(samp(uv + o * px * 7.0) - 0.45, 0.0) * 0.6;
            }
            col += g * 0.14 * uGlow;
          }
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(l), col, uSat);
          vec2 fc = vUv * uRes;
          if (uDepth > 0.5) col = floor(col * 31.0 + bayer(fc)) / 31.0;
          if (uPal > 0.5 && uPal < 1.5) {
            float q = clamp(floor(pow(l, 0.7) * 4.0 + bayer(fc) - 0.5), 0.0, 3.0);
            col = q < 0.5 ? vec3(0.06, 0.22, 0.06) : q < 1.5 ? vec3(0.19, 0.38, 0.19) : q < 2.5 ? vec3(0.55, 0.67, 0.06) : vec3(0.61, 0.74, 0.06);
          }
          if (uPal > 1.5) {
            float v = step(bayer(fc) * 0.92 + 0.06, pow(l, 0.75) * 1.3);
            col = mix(vec3(0.08, 0.08, 0.11), vec3(0.91, 0.90, 0.82), v);
          }
          if (uScan > 0.0) col *= 1.0 - uScan * 0.32 * mod(floor(fc.y), 2.0);
          if (uCRT > 0.5) {
            vec2 c = vUv * 2.0 - 1.0; col *= 1.0 - dot(c, c) * 0.28;
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) col = vec3(0.0);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  ),
);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.45, 0.5, 0.9);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = 1.0 - exp(-c * 1.3);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
      vec2 q = vUv * 2.0 - 1.0;
      c *= 1.0 - dot(q, q) * 0.22;
      c += (n(vUv * 900.0 + uTime) - 0.5) * 0.025;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

// ---------------------------------------------------------------- world
const groundCv = document.createElement("canvas");
groundCv.width = MAP_W;
groundCv.height = MAP_H;
{
  const g = groundCv.getContext("2d");
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      const h = hash(x, y);
      if (ch === ".") {
        const shore = cell(x, y - 1) !== "." || cell(x - 1, y) !== "." || cell(x + 1, y) !== "." || cell(x, y + 1) !== ".";
        if (!shore) continue;
        g.fillStyle = "#16245a";
      } else if (ch === ch.toLowerCase()) g.fillStyle = h % 2 ? "#2f7d3a" : "#286e33";
      else g.fillStyle = GROUND[ch];
      g.fillRect(x, y, 1, 1);
    }
}
const groundTex = new THREE.CanvasTexture(groundCv);
groundTex.magFilter = THREE.NearestFilter;
const groundMat = new THREE.MeshBasicMaterial({ map: groundTex, alphaTest: 0.5 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H), groundMat);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const seaMat = new THREE.MeshBasicMaterial({ color: "#0a1030" });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), seaMat);
sea.rotation.x = -Math.PI / 2;
sea.position.y = -0.06;
scene.add(sea);

const CELL = 8;
const fineCv = document.createElement("canvas");
fineCv.width = MAP_W * CELL;
fineCv.height = MAP_H * CELL;
const glowCv = document.createElement("canvas");
glowCv.width = glowCv.height = 256;
{
  const g = fineCv.getContext("2d");
  const m = document.createElement("canvas");
  m.width = MAP_W;
  m.height = MAP_H;
  const mg = m.getContext("2d");
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      if (ch === ".") continue;
      const h = hash(x, y);
      const X = x * CELL;
      const Y = y * CELL;
      const park = ch === ch.toLowerCase();
      g.fillStyle = "#0c0d15";
      g.fillRect(X, Y, CELL, CELL);
      if (park) {
        g.fillStyle = h % 2 ? "#12301c" : "#0f2a18";
        g.fillRect(X, Y, CELL, CELL);
        g.fillStyle = "#1c4a2a";
        g.fillRect(X + (h % 6), Y + ((h >>> 3) % 6), 2, 2);
      } else {
        g.fillStyle = ["#262838", "#2b2a3a", "#23263c"][h % 3];
        g.fillRect(X + 1, Y + 1, CELL - 2, CELL - 2);
        g.fillStyle = "rgba(255,170,90,0.22)";
        if (h % 4 === 0) g.fillRect(X, Y, CELL, 1);
        if (h % 5 === 0) g.fillRect(X, Y, 1, CELL);
        if (h % 3 === 0) {
          g.fillStyle = "#ffd9a0";
          g.fillRect(X, Y, 1, 1);
        }
      }
      g.fillStyle = "#6a6a84";
      if (cell(x - 1, y) === ".") g.fillRect(X, Y, 1, CELL);
      if (cell(x + 1, y) === ".") g.fillRect(X + CELL - 1, Y, 1, CELL);
      if (cell(x, y - 1) === ".") g.fillRect(X, Y, CELL, 1);
      if (cell(x, y + 1) === ".") g.fillRect(X, Y + CELL - 1, CELL, 1);
      const b = park ? 0.15 : Math.min(1, 0.3 + heightAt(x, y) / 40);
      mg.fillStyle = `rgba(${Math.round(255 * b)},${Math.round(165 * b)},${Math.round(80 * b)},1)`;
      mg.fillRect(x, y, 1, 1);
    }
  const gg = glowCv.getContext("2d");
  gg.fillStyle = "#000";
  gg.fillRect(0, 0, 256, 256);
  gg.filter = "blur(5px)";
  gg.drawImage(m, 0, 0, 256, 256);
}
const fineTex = new THREE.CanvasTexture(fineCv);
fineTex.anisotropy = 8;
const glowTex = new THREE.CanvasTexture(glowCv);
const waterMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uGlow: { value: glowTex }, uDensity: { value: 0.00007 } },
  vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    uniform float uTime, uDensity; uniform sampler2D uGlow; varying vec3 vW;
    ${SKY}
    void main(){
      vec2 p = vW.xz; float t = uTime;
      vec2 g = vec2(0.0);
      g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 1.7 + t * 1.1) * 0.10;
      g += vec2(-0.6, 0.8) * cos(dot(p, vec2(-0.6, 0.8)) * 2.9 - t * 1.6) * 0.07;
      g += vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 5.3 + t * 2.3) * 0.05;
      g += (vec2(vnoise(p * 3.0 + t * 0.4), vnoise(p * 3.0 - t * 0.3 + 9.0)) - 0.5) * 0.18;
      float dd = length(cameraPosition - vW);
      g *= 1.0 / (1.0 + dd * dd * 0.0015);
      vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
      vec3 V = normalize(vW - cameraPosition);
      vec3 R = reflect(V, n); R.y = abs(R.y);
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-V, n), 0.0), 5.0);
      vec3 col = mix(vec3(0.008, 0.016, 0.045), sky(R), fres);
      vec2 uv = vec2((p.x + 64.0) / 128.0, 1.0 - (p.y + 64.0) / 128.0) + n.xz * 0.035;
      float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
      col += texture2D(uGlow, uv).rgb * inside * (0.08 + 0.35 * fres);
      col += vec3(1.0, 0.6, 0.3) * pow(max(dot(R, SUN), 0.0), 160.0) * 0.8;
      float d = length(cameraPosition - vW);
      vec3 fc = sky(normalize(vec3(V.x, 0.03, V.z)));
      gl_FragColor = vec4(mix(col, fc, 1.0 - exp(-d * d * uDensity)), 1.0);
    }`,
});
const dome = new THREE.Mesh(
  new THREE.SphereGeometry(600, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vD;
      ${SKY}
      void main(){
        vec3 d = normalize(vD);
        vec3 c = sky(d);
        vec3 q = d * 160.0; vec3 id = floor(q);
        float s = n21(id.xy + id.z * 17.0);
        float tw = 0.6 + 0.4 * sin(uTime * 2.0 + s * 90.0);
        c += vec3(1.0, 0.95, 0.9) * step(0.9975, s) * smoothstep(0.12, 0.45, d.y) * tw * 1.4;
        if (d.y > 0.0) {
          vec2 cp = d.xz / (d.y + 0.12) * 1.6 + uTime * 0.004;
          float cl = vnoise(cp) * 0.55 + vnoise(cp * 2.3) * 0.3 + vnoise(cp * 5.1) * 0.15;
          cl = smoothstep(0.52, 0.8, cl) * smoothstep(0.0, 0.2, d.y);
          vec3 lit = mix(vec3(0.22, 0.16, 0.36), vec3(1.0, 0.5, 0.38), pow(max(dot(normalize(d.xz), normalize(SUN.xz)), 0.0), 2.0) * exp(-d.y * 3.0));
          c = mix(c, lit, cl * 0.7);
        }
        vec3 moon = normalize(vec3(0.55, 0.5, 0.35));
        float md = dot(d, moon);
        c += vec3(1.5, 1.5, 1.35) * smoothstep(0.9993, 0.9996, md) + vec3(0.3, 0.35, 0.5) * pow(max(md, 0.0), 300.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }),
);
dome.renderOrder = -10;
dome.frustumCulled = false;
scene.add(dome);

// Land beyond the five boroughs (Westchester, Long Island, more of New Jersey) so the city is not an island.
{
  const N = 164;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d");
  let e0 = MAP_H, e1 = 0;
  for (let y = 0; y < MAP_H; y++) if (cell(MAP_W - 1, y) !== ".") { e0 = Math.min(e0, y); e1 = Math.max(e1, y); }
  const top = EXT[0].indexOf(".");
  const hud0 = top < 0 ? 70 : top;
  for (let py = 0; py < N; py++)
    for (let px = 0; px < N; px++) {
      const x = px * 2 - 100, y = py * 2 - 100;
      if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) continue;
      let land = false;
      if (x < 0) land = y < 116;
      else if (x >= MAP_W) land = (y >= e0 && y <= e1) || y < -12;
      else if (y < 0) land = x < hud0 || x >= hud0 + 4;
      if (!land) continue;
      const h = hash(px, py);
      g.fillStyle = h % 37 === 0 ? "#4a3c30" : h % 3 ? "#15161f" : "#191a25";
      g.fillRect(px, py, 1, 1);
    }
  const t = new THREE.CanvasTexture(c);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(N * 2, N * 2), new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.5 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(N - 100 - HALF, -0.03, N - 100 - MAP_H / 2);
  scene.add(outer);
}
const labels = [];
for (const [name, gx, gy] of PLACES) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const g = c.getContext("2d");
  g.font = "700 30px Orbitron, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(0,0,0,0.6)";
  g.fillText(name.toUpperCase(), 258, 35);
  g.fillStyle = "#d8d2f0";
  g.fillText(name.toUpperCase(), 256, 33);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0 }));
  sp.scale.set(10, 1.25, 1);
  sp.position.set(wx(gx), roofY(gx, gy) + 2.2, wz(gy));
  scene.add(sp);
  labels.push(sp);
}
const miniBase = document.createElement("canvas");
miniBase.width = miniBase.height = 300;
{
  const g = miniBase.getContext("2d");
  const k = 300 / MAP_W;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      if (ch === ".") continue;
      g.fillStyle = ch === "J" ? "#2a2a3a" : ch === ch.toLowerCase() ? "#2f5a3a" : "#55557a";
      g.fillRect(x * k, y * k, k + 0.5, k + 0.5);
    }
}
function paintMini() {
  const g = document.getElementById("mini").getContext("2d");
  const k = 300 / MAP_W;
  g.clearRect(0, 0, 300, 300);
  g.drawImage(miniBase, 0, 0);
  for (const n of NOTES) {
    g.fillStyle = n.mine ? "#ff5aa8" : n.read ? "#77779a" : "#ffd27a";
    g.fillRect(n.g[0] * k - 4, n.g[1] * k - 4, 8, 8);
  }
  g.save();
  g.translate((pos.x + HALF) * k, (pos.z + MAP_H / 2) * k);
  g.rotate(-heading);
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(0, 12);
  g.lineTo(-8, -8);
  g.lineTo(8, -8);
  g.fill();
  g.restore();
}

const box = new THREE.BoxGeometry(1, 1, 1);
box.translate(0, 0.5, 0);
const towers = [];
const extras = [];
const put = (list, gx, gy, sx, sy, sz, color, y = 0, ox = 0, oz = 0) => list.push({ x: wx(gx) + ox, y, z: wz(gy) + oz, sx, sy, sz, color });
for (let gy = 0; gy < MAP_H; gy++)
  for (let gx = 0; gx < MAP_W; gx++) {
    const ch = cell(gx, gy);
    if (ch === ".") continue;
    const h = hash(gx, gy);
    if (ch === ch.toLowerCase()) {
      if (h % 3) put(extras, gx, gy, 0.35, 0.5 + (h % 4) * 0.15, 0.35, h % 2 ? "#3fae4c" : "#2c8a3a", 0, ((h % 5) - 2) * 0.1, (((h >>> 3) % 5) - 2) * 0.1);
      continue;
    }
    if (LANDMARK.has(gx + "," + gy)) continue;
    const H = heightAt(gx, gy);
    if (!H) continue;
    if (ch !== "J") {
      // Up to four buildings per cell: one at the real tallest height, the rest around the real typical height.
      const i = gy * MAP_W + gx;
      for (let k = 0; k < CNT[i]; k++) {
        const hk = hash(gx * 4 + k, gy * 4 + 7);
        const Hk = k === 0 ? REAL[i] : Math.max(2, Math.min(REAL[i], AVG[i] * (0.7 + (hk % 60) / 100)));
        const slot = (k + h) % 4;
        const big = Hk > 24;
        put(towers, gx, gy, 0.42, Hk * UNIT, 0.42, big ? GLASS[hk % GLASS.length] : LOW[ch][(hk >>> 3) % 4], 0, slot % 2 ? 0.25 : -0.25, slot < 2 ? -0.25 : 0.25);
        if (big && hk % 3 === 0) put(extras, gx, gy, 0.05, 1.2, 0.05, "#c8d0e8", Hk * UNIT, slot % 2 ? 0.25 : -0.25, slot < 2 ? -0.25 : 0.25);
      }
      continue;
    }
    const tall = H > 24;
    const w = ch === "S" ? 0.55 : 0.78 - ((h >>> 2) % 3) * 0.06;
    put(towers, gx, gy, w, H * UNIT, w, tall ? GLASS[h % GLASS.length] : LOW[ch][(h >>> 3) % 4]);
    if (tall && h % 3 === 0) put(extras, gx, gy, 0.06, 1.4, 0.06, "#c8d0e8", H * UNIT);
  }
{
  const [mx, my] = MIDTOWN;
  put(towers, mx, my, 0.95, 7.5, 0.95, "#9aa0b8");
  put(towers, mx, my, 0.7, 4, 0.7, "#a8aec6", 7.5);
  put(towers, mx, my, 0.4, 2, 0.4, "#b8bed4", 11.5);
  put(extras, mx, my, 0.08, 3, 0.08, "#e8ecff", 13.5);
  const [fx, fy] = FIDI;
  put(towers, fx, fy, 0.95, 6, 0.95, "#6fb4e8");
  put(towers, fx, fy, 0.75, 6, 0.75, "#7cc0f0", 6);
  put(towers, fx, fy, 0.5, 3, 0.5, "#8ccaf5", 12);
  put(extras, fx, fy, 0.07, 3, 0.07, "#e8f0ff", 15);
  const [cx, cy] = CHRYSLER;
  put(towers, cx, cy, 0.8, 8.5, 0.8, "#aab4c8");
  put(extras, cx, cy, 0.5, 1.2, 0.5, "#e0e6f2", 8.5);
  put(extras, cx, cy, 0.25, 1.2, 0.25, "#e0e6f2", 9.7);
  put(extras, cx, cy, 0.06, 2, 0.06, "#ffffff", 10.9);
  put(extras, LIBERTY[0], LIBERTY[1], 1.2, 0.2, 1.2, "#3a5a4a");
  put(extras, LIBERTY[0], LIBERTY[1], 0.5, 0.8, 0.5, "#8a8f9a", 0.2);
  put(extras, LIBERTY[0], LIBERTY[1], 0.28, 1.6, 0.28, "#6fd0a8", 1.0);
  put(extras, LIBERTY[0], LIBERTY[1], 0.1, 0.9, 0.1, "#6fd0a8", 2.2, 0.18);
  put(extras, LIBERTY[0], LIBERTY[1], 0.16, 0.2, 0.16, "#ffe066", 3.1, 0.18);
  const a = new THREE.Vector3(wx(FIDI[0] + 2), 0.9, wz(FIDI[1] - 1));
  const b = new THREE.Vector3(wx(DUMBO[0]), 0.9, wz(DUMBO[1]));
  const n = Math.ceil(a.distanceTo(b) / 0.4);
  for (let i = 0; i <= n; i++) {
    const p = a.clone().lerp(b, i / n);
    extras.push({ x: p.x, y: 0.9, z: p.z, sx: 0.4, sy: 0.12, sz: 0.4, color: "#c9a07a" });
  }
  const ll = (lon, lat, y) => new THREE.Vector3(((lon + 74.262) / 0.564) * 128 - HALF, y, ((40.92 - lat) / 0.428) * 128 - MAP_H / 2);
  for (const [a1, a2, b1, b2, col] of [
    [-73.9925, 40.7135, -73.9885, 40.7005, "#7f95b8"],
    [-73.977, 40.715, -73.967, 40.711, "#9a9aa8"],
    [-73.96, 40.759, -73.948, 40.754, "#b0a090"],
    [-73.9605, 40.8535, -73.9455, 40.849, "#a8b0c0"],
    [-74.056, 40.602, -74.034, 40.61, "#a8b0c0"],
  ]) {
    const p1 = ll(a1, a2, 0.9), p2 = ll(b1, b2, 0.9);
    const m = Math.ceil(p1.distanceTo(p2) / 0.35);
    for (let i = 0; i <= m; i++) {
      const q = p1.clone().lerp(p2, i / m);
      extras.push({ x: q.x, y: 0.9, z: q.z, sx: 0.35, sy: 0.1, sz: 0.35, color: col });
    }
    for (const t of [0.25, 0.75]) {
      const q = p1.clone().lerp(p2, t);
      extras.push({ x: q.x, y: 0, z: q.z, sx: 0.4, sy: 2.4, sz: 0.4, color: col });
    }
  }
  for (const t of [0.3, 0.7]) {
    const p = a.clone().lerp(b, t);
    extras.push({ x: p.x, y: 0, z: p.z, sx: 0.5, sy: 2.6, sz: 0.5, color: "#8a6a52" });
  }
}

const cityU = {
  uTime: { value: 0 }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 },
  uWinA: { value: new THREE.Color() }, uWinB: { value: new THREE.Color() }, uWinDark: { value: new THREE.Color() },
  uWin: { value: 1 }, uDay: { value: 0 }, uEdge: { value: 0 }, uEdgeCol: { value: new THREE.Color() }, uFill: { value: new THREE.Color() },
  uSnowRoof: { value: 0 }, uToon: { value: 0 }, uSnap: { value: 0 }, uCine: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
};
const cityMat = new THREE.ShaderMaterial({
  uniforms: cityU,
  vertexShader: `
    uniform float uSnap;
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying vec3 vP; varying vec3 vS; varying float vSeed;
    void main(){
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vW = wp.xyz; vN = normal; vP = position;
      vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      #ifdef USE_INSTANCING_COLOR
        vC = instanceColor;
      #else
        vC = vec3(1.0);
      #endif
      vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      vec4 p = projectionMatrix * viewMatrix * wp;
      if (uSnap > 0.0) { p.xyz /= p.w; p.xy = floor(p.xy * uSnap + 0.5) / uSnap; p.xyz *= p.w; }
      gl_Position = p;
    }`,
  fragmentShader: `
    uniform float uTime, uDensity, uWin, uDay, uEdge, uSnowRoof, uToon, uCine;
    uniform vec3 uFog, uWinA, uWinB, uWinDark, uEdgeCol, uFill, uTint;
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying vec3 vP; varying vec3 vS; varying float vSeed;
    float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    ${SKY}
    void cine(){
      vec3 n = normalize(vN);
      vec3 V = normalize(vW - cameraPosition);
      float d = length(cameraPosition - vW);
      float tall = step(4.8, vS.y);
      vec3 mat = mix(vC, vec3(dot(vC, vec3(0.333))), 0.4) * 0.5;
      float ao = mix(0.3, 1.0, smoothstep(0.0, 2.2, vW.y));
      vec3 lit = mat * (vec3(0.2, 0.25, 0.46) + vec3(1.5, 0.62, 0.28) * max(dot(n, SUN), 0.0)) * ao;
      vec3 col;
      if (n.y > 0.5) {
        vec3 p = vP * vS;
        float rim = step(min(vS.x * 0.5 - abs(p.x), vS.z * 0.5 - abs(p.z)), 0.05);
        col = (mat * (vec3(0.2, 0.24, 0.42) + vec3(0.9, 0.4, 0.2) * SUN.y * 2.0)) * mix(1.0, 0.55, rim);
        col += vec3(1.0, 0.2, 0.15) * step(0.93, vSeed) * tall * step(length(p.xz), 0.06) * (0.5 + 0.5 * sin(uTime * 3.0 + vSeed * 40.0)) * 3.0;
      } else {
        vec2 uv = (abs(n.x) > 0.5 ? vW.zy : vW.xy) * vec2(6.0, 4.2);
        vec2 id = floor(uv); vec2 f = fract(uv);
        float far = smoothstep(55.0, 130.0, d);
        float win = smoothstep(0.12, 0.18, f.x) * smoothstep(0.88, 0.82, f.x) * smoothstep(0.28, 0.34, f.y) * smoothstep(0.9, 0.84, f.y);
        win = mix(win, 0.4, far);
        float r = h21(id + vSeed * 17.0);
        float floorOn = h21(vec2(id.y, vSeed * 91.0));
        float on = step(mix(0.56, 0.66, tall), mix(r, floorOn, tall * 0.55));
        on = mix(on, 0.3, far);
        float kind = h21(id + 7.3);
        vec3 warm = kind > 0.72 ? vec3(0.8, 0.9, 1.0) : kind > 0.66 ? vec3(0.4, 0.6, 1.0) : mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.8, 0.5), kind);
        float fres = pow(1.0 - max(dot(-V, n), 0.0), 3.0);
        vec3 glass = mix(vec3(0.015, 0.02, 0.05), sky(reflect(V, n)), 0.22 + 0.7 * fres + 0.2 * tall);
        vec3 wcol = glass + warm * on * (0.8 + 0.9 * h21(id + 1.7)) * (0.75 + 0.25 * f.y);
        col = mix(lit, wcol, win);
        col += vec3(1.0, 0.55, 0.25) * exp(-vW.y * 2.2) * 0.10;
      }
      vec3 fc = sky(normalize(vec3(V.x, 0.03, V.z)));
      gl_FragColor = vec4(mix(col, fc, 1.0 - exp(-d * d * uDensity)), 1.0);
    }
    void main(){
      if (uCine > 0.5) { cine(); return; }
      vec3 n = normalize(vN);
      float ndl = max(0.0, dot(n, normalize(vec3(0.45, 0.8, 0.35))));
      if (uToon > 0.5) ndl = floor(ndl * 3.0 + 0.5) / 3.0;
      float light = mix(0.4, 0.72, uDay) + 0.6 * ndl;
      vec3 base = vC * uTint;
      vec3 col;
      if (n.y > 0.5) {
        col = mix(base * 1.15 * (1.0 + uDay * 0.35), vec3(0.96, 0.98, 1.0), uSnowRoof);
      } else {
        vec2 uv = (abs(n.x) > 0.5 ? vW.zy : vW.xy) * vec2(4.0, 2.6);
        vec2 id = floor(uv); vec2 f = fract(uv);
        float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.8) * uWin;
        float r = h21(id + vSeed * 17.0);
        float flick = step(0.985, h21(id + floor(uTime * 0.6) + vSeed));
        float lit = step(0.52, fract(r + flick * 0.5));
        vec3 wcol = mix(uWinDark, mix(uWinA, uWinB, h21(id + 3.1)), lit);
        wcol = mix(wcol, vec3(0.25, 0.42, 0.62) + 0.25 * lit, uDay * 0.8);
        col = mix(base * light * 0.85 * (1.0 + uDay * 0.55), wcol, win);
      }
      float d = length(cameraPosition - vW);
      if (uEdge > 0.5) {
        vec3 p = vP * vS;
        float w = 0.05 + d * 0.0022;
        float dx = vS.x * 0.5 - abs(p.x), dz = vS.z * 0.5 - abs(p.z), dy = min(p.y, vS.y - p.y);
        float e = step(1.5, step(dx, w) + step(dy, w) + step(dz, w));
        col = mix(mix(uFill, col * 0.4, 0.5 * uWin), uEdgeCol, e);
      }
      float fog = 1.0 - exp(-d * d * uDensity);
      gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    }`,
});
const dummy = new THREE.Object3D();
const tmpCol = new THREE.Color();
function fill(mesh, list) {
  list.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tmpCol.set(b.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
}
const city = new THREE.InstancedMesh(box, cityMat, towers.length);
fill(city, towers);
city.frustumCulled = false;
scene.add(city);
const extraMat = new THREE.MeshBasicMaterial();
const extraMesh = new THREE.InstancedMesh(box, extraMat, extras.length);
fill(extraMesh, extras);
extraMesh.frustumCulled = false;
scene.add(extraMesh);

// Notes: beams of light.
const beamMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
const beams = new THREE.InstancedMesh(box, beamMat, 400);
beams.frustumCulled = false;
scene.add(beams);
const capMesh = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 400);
capMesh.frustumCulled = false;
scene.add(capMesh);
let style = STYLES[0];
function paintBeams() {
  beams.count = capMesh.count = Math.min(NOTES.length, 400);
  NOTES.slice(0, 400).forEach((n, i) => {
    const top = Math.max(0.3, roofY(n.g[0], n.g[1]));
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(wx(n.g[0]), top, wz(n.g[1]));
    const bw = style.cine ? 0.16 : 0.42;
    const dim = n.read && !n.mine;
    dummy.scale.set(dim ? 0.14 : bw, dim ? 10 : 80, dim ? 0.14 : bw);
    dummy.updateMatrix();
    beams.setMatrixAt(i, dummy.matrix);
    beams.setColorAt(i, tmpCol.set(n.mine ? "#ff5aa8" : n.read ? style.beamRead : style.beam).multiplyScalar(style.cine && !dim ? 1.5 : 1));
    const cw = style.cine ? 0.45 : 1.1;
    dummy.scale.set(cw, 0.14, cw);
    dummy.updateMatrix();
    capMesh.setMatrixAt(i, dummy.matrix);
    capMesh.setColorAt(i, tmpCol.set(n.mine ? "#ff5aa8" : n.read ? style.beamRead : style.beam));
  });
  beams.instanceMatrix.needsUpdate = capMesh.instanceMatrix.needsUpdate = true;
  beams.instanceColor.needsUpdate = capMesh.instanceColor.needsUpdate = true;
}

// Sky: stars, a sun or moon, snow.
const starGeo = new THREE.BufferGeometry();
{
  const p = new Float32Array(700 * 3);
  for (let i = 0; i < 700; i++) {
    const a = Math.random() * Math.PI * 2;
    const e = Math.random() * 1.2 + 0.05;
    p[i * 3] = Math.cos(a) * Math.cos(e) * 500;
    p[i * 3 + 1] = Math.sin(e) * 500;
    p[i * 3 + 2] = Math.sin(a) * Math.cos(e) * 500;
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(p, 3));
}
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: "#ffffff", size: 1.5, sizeAttenuation: false, fog: false }));
stars.frustumCulled = false;
scene.add(stars);
const sunCv = document.createElement("canvas");
sunCv.width = sunCv.height = 32;
{
  const g = sunCv.getContext("2d");
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++)
      if ((x - 15.5) ** 2 + (y - 15.5) ** 2 < 15.5 ** 2 && !(y > 17 && y % 4 < 1)) {
        g.fillStyle = "#fff";
        g.fillRect(x, y, 1, 1);
      }
}
const sunTex = new THREE.CanvasTexture(sunCv);
sunTex.magFilter = THREE.NearestFilter;
const sunMat = new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false });
const sun = new THREE.Sprite(sunMat);
sun.scale.set(150, 150, 1);
sun.renderOrder = -1;
scene.add(sun);

const SNOW = 1600;
const snowPos = new Float32Array(SNOW * 3);
for (let i = 0; i < SNOW; i++) {
  snowPos[i * 3] = (Math.random() - 0.5) * 120;
  snowPos[i * 3 + 1] = Math.random() * 40;
  snowPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({ color: "#ffffff", size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.75 });
const snow = new THREE.Points(snowGeo, snowMat);
snow.frustumCulled = false;
scene.add(snow);

// The pigeon: a handful of boxes, so it reads in every style.
const bird = new THREE.Group();
const part = (w, h, d, color, x, y, z, parent = bird) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color }));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
};
part(0.55, 0.42, 1.0, "#eceaf6", 0, 0, 0);
part(0.4, 0.4, 0.4, "#c4c2dc", 0, 0.28, 0.5);
part(0.14, 0.1, 0.22, "#ff9a3c", 0, 0.24, 0.78);
part(0.42, 0.1, 0.1, "#10101c", 0, 0.36, 0.62);
part(0.4, 0.1, 0.5, "#7a7a94", 0, 0.05, -0.68);
part(0.5, 0.06, 0.34, "#5fc9a8", 0, 0.12, 0.3);
part(0.34, 0.24, 0.06, "#ffd27a", 0, -0.34, 0.1).material.color.multiplyScalar(1.8);
const wingL = new THREE.Group();
const wingR = new THREE.Group();
wingL.position.set(0.27, 0.12, 0.05);
wingR.position.set(-0.27, 0.12, 0.05);
part(0.9, 0.07, 0.6, "#d4d2e8", 0.45, 0, 0, wingL);
part(0.9, 0.07, 0.6, "#d4d2e8", -0.45, 0, 0, wingR);
bird.add(wingL, wingR);
bird.scale.setScalar(1.25);
scene.add(bird);

// ---------------------------------------------------------------- style switching
const $ = (id) => document.getElementById(id);
let styleIndex = 0;
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const px = style.px * (w < 700 ? 0.75 : 1);
  const rw = Math.max(64, Math.ceil(w / px));
  const rh = Math.max(64, Math.ceil(h / px));
  if (style.cine) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
    composer.setSize(Math.round(w * dpr), Math.round(h * dpr));
  } else {
    renderer.setSize(rw, rh, false);
    target.setSize(rw, rh);
  }
  post.uRes.value.set(rw, rh);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
function setStyle(i) {
  styleIndex = (i + STYLES.length) % STYLES.length;
  style = STYLES[styleIndex];
  const s = style;
  scene.background = new THREE.Color(s.bg);
  cityU.uFog.value.set(s.fog);
  cityU.uDensity.value = s.density;
  cityU.uWinA.value.set(s.winA);
  cityU.uWinB.value.set(s.winB);
  cityU.uWinDark.value.set(s.winDark);
  cityU.uWin.value = s.win;
  cityU.uDay.value = s.day;
  cityU.uEdge.value = s.edge;
  cityU.uEdgeCol.value.set(s.edgeCol);
  cityU.uFill.value.set(s.fill);
  cityU.uSnowRoof.value = s.snowRoof;
  cityU.uToon.value = s.toon;
  cityU.uSnap.value = s.snap;
  cityU.uCine.value = s.cine;
  waterMat.uniforms.uDensity.value = s.density;
  dome.visible = !!s.cine;
  sea.material = s.cine ? waterMat : seaMat;
  groundMat.map = s.cine ? fineTex : groundTex;
  groundMat.needsUpdate = true;
  cityU.uTint.value.set(...s.tint);
  groundMat.color.setRGB(...s.ground);
  seaMat.color.set(s.sea);
  if (s.cine) groundMat.color.setRGB(1.25, 1.25, 1.3);
  if (s.cine) extraMat.color.setRGB(0.5, 0.48, 0.6);
  else extraMat.color.setRGB(s.edge ? 0.25 : 1 + s.day * 0.6, s.edge ? 0.6 : 1 + s.day * 0.6, s.edge ? 0.5 : 1 + s.day * 0.6);
  stars.visible = !!s.stars;
  sun.visible = !!s.sun;
  if (s.sun) sunMat.color.set(s.sun);
  snow.visible = s.snow > 0;
  snowMat.opacity = s.snow;
  snowMat.size = s.snowSize;
  post.uPal.value = s.pal;
  post.uDepth.value = s.depth;
  post.uScan.value = s.scan;
  post.uCRT.value = s.crt;
  post.uOutline.value = s.outline;
  post.uGlow.value = s.glow;
  post.uSat.value = s.sat;
  canvas.classList.toggle("smooth", s.smooth);
  const r = document.documentElement.style;
  r.setProperty("--ui", s.ui);
  r.setProperty("--ink", s.ink);
  r.setProperty("--panel", s.panel);
  r.setProperty("--border", s.border);
  r.setProperty("--shadow", s.shadow);
  r.setProperty("--head", s.head);
  r.setProperty("--body", s.body);
  r.setProperty("--head-scale", s.headScale);
  $("sname").textContent = `${styleIndex} · ${s.name}`;
  $("ssub").textContent = s.sub;
  paintBeams();
  resize();
  blip([660, 880], 0.05);
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------- sound
let audio = null;
let muted = false;
let musicTimer = 0;
function ctx() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  return audio;
}
function tone(freq, at, len, type, gain) {
  const a = ctx();
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + len + 0.02);
}
function blip(freqs, step = 0.07) {
  if (!audio || muted) return;
  freqs.forEach((f, i) => tone(f, audio.currentTime + i * step, step * 1.6, "square", 0.05));
}
// A little four-chord loop, played on whatever waveform suits the style.
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
let beat = 0;
function music() {
  clearInterval(musicTimer);
  musicTimer = setInterval(() => {
    if (muted || !audio) return;
    const stepLen = 60 / style.tempo / 2;
    const now = audio.currentTime;
    const chord = CHORDS[Math.floor(beat / 8) % 4];
    const arp = [0, 1, 2, 1, 0, 2, 1, 2][beat % 8];
    tone(chord[arp] * 2, now, stepLen * 0.9, style.wave, 0.028);
    if (beat % 4 === 0) tone(chord[0] / 2, now, stepLen * 3.5, "triangle", 0.07);
    if (beat % 8 === 6) tone(chord[2] * 4, now, stepLen * 0.5, style.wave, 0.016);
    beat++;
  }, (60 / 150 / 2) * 1000);
}

// ---------------------------------------------------------------- game
const keys = { left: false, right: false, up: false, down: false, boost: false };
const KEYMAP = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", " ": "boost" };
let playing = false;
let collected = 0;
const pos = new THREE.Vector3(wx(FIDI[0]) - 6, 15, wz(FIDI[1]) + 20);
let heading = Math.atan2(wx(MIDTOWN[0]) - pos.x, wz(MIDTOWN[1]) - pos.z);
let bank = 0;
let dialogTimer = 0;
let typeTimer = 0;

function start() {
  if (playing) return;
  playing = true;
  pos.set(wx(DUMBO[0]) + 10, 9, wz(DUMBO[1]) + 14);
  heading = Math.atan2(wx(MIDTOWN[0]) - pos.x, wz(MIDTOWN[1]) - pos.z);
  ctx().resume();
  music();
  blip([330, 440, 587, 784], 0.06);
  $("title").style.display = "none";
  $("hud").style.display = "block";
  $("hint").style.display = "block";
  $("pad").classList.add("on");
  $("write").style.display = "block";
  $("mini").style.display = "block";
  setTimeout(() => ($("hint").style.display = "none"), 9000);
}
function showNote(from, body, canThank) {
  clearInterval(typeTimer);
  clearTimeout(dialogTimer);
  $("dialog").style.display = "block";
  $("from").textContent = from;
  $("thank").style.display = canThank ? "inline-block" : "none";
  $("thank").textContent = "♥ SAY THANKS";
  $("thank").disabled = false;
  let i = 0;
  $("text").textContent = "";
  typeTimer = setInterval(() => {
    $("text").textContent = body.slice(0, ++i);
    if (i >= body.length) clearInterval(typeTimer);
  }, 22);
  dialogTimer = setTimeout(() => ($("dialog").style.display = "none"), 14000);
}
let toastTimer = 0;
function toast(msg) {
  clearTimeout(toastTimer);
  $("toast").textContent = msg;
  $("toast").style.display = "block";
  toastTimer = setTimeout(() => ($("toast").style.display = "none"), 6000);
}

// ---------------------------------------------------------------- Supabase: real notes
const SB_URL = "https://bjmilbvefhtnydvstmxt.supabase.co";
const SB_KEY = "sb_publishable_G3_-GtyWwZIMWv8xn9EtfQ_-HKfLdHn";
const TAGS = [["new", "new here"], ["heartbroken", "heartbroken"], ["grinding", "grinding"], ["lonely", "lonely tonight"], ["falling", "falling in love"], ["starting-over", "starting over"]];
let device = localStorage.getItem("pigeon-device");
if (!device) {
  device = crypto.randomUUID();
  localStorage.setItem("pigeon-device", device);
}
let sb = null;
let unlocked = false;
let composing = false;
let current = null;
let tag = "new";
let spot = null;
const row = (r, extra = {}) => ({ id: r.id, g: [Math.min(MAP_W - 1, r.gx), Math.min(MAP_H - 1, r.gy)], name: r.place, read: false, mine: false, thanks: r.thanks || 0, delivered: r.delivered || 0, ...extra });
async function online() {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });
  const [{ data }, mail] = await Promise.all([
    sb.from("notes").select("id,gx,gy,place,tag,thanks,delivered").limit(400),
    sb.rpc("my_mail", { p_device: device }),
  ]);
  if (!data) return;
  const m = mail.data || {};
  const mineIds = new Set((m.mine || []).map((x) => x.id || x));
  const openedIds = new Set((m.opened || []).map((x) => x.id || x));
  unlocked = mineIds.size > 0;
  NOTES = data.map((r) => row(r, { mine: mineIds.has(r.id), read: mineIds.has(r.id) || openedIds.has(r.id) }));
  collected = NOTES.filter((n) => n.read && !n.mine).length;
  $("count").textContent = "NOTES READ " + collected;
  paintBeams();
  sb.channel("city")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes" }, (p) => {
      if (NOTES.some((n) => n.id === p.new.id)) return;
      NOTES.push(row(p.new));
      paintBeams();
      toast("A new note just landed in " + p.new.place);
      blip([523, 659, 784], 0.08);
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes" }, (p) => {
      const n = NOTES.find((q) => q.id === p.new.id);
      if (!n) return;
      if (n.mine && p.new.thanks > n.thanks) {
        toast("♥ Someone thanked your note in " + n.name);
        blip([784, 988, 1319], 0.1);
      } else if (n.mine && p.new.delivered > n.delivered) toast("Someone just read your note in " + n.name);
      n.thanks = p.new.thanks;
      n.delivered = p.new.delivered;
    })
    .subscribe();
}
online().catch(() => {});

async function catchNote(n) {
  if (!n.id || !sb) {
    n.read = true;
    paintBeams();
    showNote("FROM A STRANGER IN " + n.name.toUpperCase(), n.body || "...", false);
    return;
  }
  if (!unlocked) {
    blip([392, 330], 0.1);
    showNote("A NOTE WAITING IN " + n.name.toUpperCase(), "It opens once you leave one of your own. Press ENTER to write something kind for a stranger.", false);
    return;
  }
  const { data, error } = await sb.rpc("open_note", { p_device: device, p_note: n.id });
  if (error || !data || !data.length) return;
  const r = data[0];
  if (!n.read) collected++;
  n.read = true;
  current = n;
  $("count").textContent = "NOTES READ " + collected;
  paintBeams();
  blip([784, 988, 1175, 1568], 0.09);
  showNote((r.mine ? "YOUR NOTE IN " : "FROM A STRANGER IN ") + n.name.toUpperCase(), r.body, !r.mine);
}
$("thank").addEventListener("click", async () => {
  if (!current || !sb) return;
  $("thank").disabled = true;
  $("thank").textContent = "♥ THANKED";
  blip([784, 988, 1319], 0.1);
  await sb.rpc("thank_note", { p_device: device, p_note: current.id });
});
$("tags").innerHTML = TAGS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join("");
const paintTags = () => document.querySelectorAll("#tags button").forEach((b) => b.classList.toggle("on", b.dataset.t === tag));
document.querySelectorAll("#tags button").forEach((b) => b.addEventListener("click", () => { tag = b.dataset.t; paintTags(); }));
paintTags();
function openCompose() {
  if (!playing || composing) return;
  let gx = Math.max(0, Math.min(MAP_W - 1, Math.floor(pos.x + HALF)));
  let gy = Math.max(0, Math.min(MAP_H - 1, Math.floor(pos.z + MAP_H / 2)));
  let near = PLACES[0];
  let best = 1e9;
  for (const p of PLACES) {
    const d = (p[1] - gx) ** 2 + (p[2] - gy) ** 2;
    if (d < best) { best = d; near = p; }
  }
  if (cell(gx, gy) === ".") { gx = near[1]; gy = near[2]; }
  spot = { gx, gy, place: near[0] };
  composing = true;
  for (const k in keys) keys[k] = false;
  $("dialog").style.display = "none";
  $("write").style.display = "none";
  $("cwhere").textContent = "A NOTE LEFT IN " + near[0].toUpperCase();
  $("cerr").textContent = "";
  $("compose").style.display = "block";
  $("body").focus();
}
function closeCompose() {
  composing = false;
  $("compose").style.display = "none";
  $("write").style.display = "block";
  $("body").blur();
}
async function sendNote() {
  const body = $("body").value.trim();
  if (body.length < 4) return ($("cerr").textContent = "Write a little more.");
  if (!sb) return ($("cerr").textContent = "Still connecting, try again.");
  $("send").disabled = true;
  const { data, error } = await sb.rpc("send_note", { p_device: device, p_gx: spot.gx, p_gy: spot.gy, p_place: spot.place, p_body: body, p_tag: tag });
  $("send").disabled = false;
  if (error) return ($("cerr").textContent = error.message);
  unlocked = true;
  const mineNote = NOTES.find((n) => n.id === data);
  if (mineNote) Object.assign(mineNote, { mine: true, read: true });
  else NOTES.push(row({ id: data, gx: spot.gx, gy: spot.gy, place: spot.place }, { mine: true, read: true }));
  paintBeams();
  $("body").value = "";
  closeCompose();
  blip([330, 440, 587, 784, 1047], 0.07);
  toast("Your note is out there, glowing pink. Now fly through a gold beam to read one.");
}
$("write").addEventListener("click", openCompose);
$("cancel").addEventListener("click", closeCompose);
$("send").addEventListener("click", sendNote);

window.addEventListener("keydown", (e) => {
  if (composing) {
    if (e.key === "Escape") closeCompose();
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendNote(); }
    return;
  }
  if (e.key === "Enter" && playing) { e.preventDefault(); return openCompose(); }
  if (e.key === "t" && $("thank").style.display !== "none") $("thank").click();
  if (e.key === "Enter" || (e.key === " " && !playing)) start();
  if (KEYMAP[e.key]) {
    keys[KEYMAP[e.key]] = true;
    e.preventDefault();
  }
  if (e.key === "m") $("mute").click();
});
window.addEventListener("keyup", (e) => {
  if (KEYMAP[e.key]) keys[KEYMAP[e.key]] = false;
});
$("start").addEventListener("click", start);
$("prev").addEventListener("click", () => setStyle(styleIndex - 1));
$("next").addEventListener("click", () => setStyle(styleIndex + 1));
$("mute").addEventListener("click", () => {
  muted = !muted;
  $("mute").textContent = muted ? "♪ OFF" : "♪ ON";
});
document.querySelectorAll("#pad button").forEach((b) => {
  const k = b.dataset.k;
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); keys[k] = true; });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => (keys[k] = false));
});
// On a phone you can also steer by holding the left or right half of the screen.
canvas.addEventListener("pointerdown", (e) => {
  if (!playing) return;
  keys[e.clientX < window.innerWidth / 2 ? "left" : "right"] = true;
});
for (const ev of ["pointerup", "pointercancel"]) canvas.addEventListener(ev, () => { keys.left = keys.right = false; });

const fwd = new THREE.Vector3();
const want = new THREE.Vector3();
const look = new THREE.Vector3();
let prev = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  cityU.uTime.value = now / 1000;

  // Steering. Before you press start the pigeon circles Midtown on its own.
  let turn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  let climb = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  if (!playing || composing) {
    turn = composing ? 0.22 : 0.2;
    climb = pos.y < 17 ? 0.4 : 0;
  }
  // Nudge back towards the city if you fly out to sea.
  const out = Math.hypot(pos.x, pos.z);
  if (out > 72) {
    const home = Math.atan2(-pos.x, -pos.z);
    let diff = home - heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    turn += Math.sign(diff) * Math.min(1, (out - 72) / 10) * 1.5;
  }
  heading += turn * 2.0 * dt;
  bank += (turn * 0.6 - bank) * Math.min(1, dt * 6);
  const speed = (keys.boost ? 22 : 9) * (composing ? 0 : playing ? 1 : 0.8);
  fwd.set(Math.sin(heading), 0, Math.cos(heading));
  pos.addScaledVector(fwd, speed * dt);
  pos.y += climb * 8 * dt;
  const gx = Math.floor(pos.x + HALF);
  const gy = Math.floor(pos.z + MAP_H / 2);
  const floor = Math.max(roofY(gx, gy), roofY(Math.floor(pos.x + fwd.x * 1.5 + HALF), Math.floor(pos.z + fwd.z * 1.5 + MAP_H / 2))) + 1.1;
  if (pos.y < floor) pos.y += (floor - pos.y) * Math.min(1, dt * 10);
  pos.y = Math.min(34, pos.y);

  bird.position.copy(pos);
  bird.rotation.set(-climb * 0.25, heading, -bank, "YXZ");
  const flap = Math.sin(now / (keys.boost ? 45 : 80)) * 0.7;
  wingL.rotation.z = flap;
  wingR.rotation.z = -flap;

  // Chase camera.
  const back = playing ? 9.5 : 24;
  want.copy(pos).addScaledVector(fwd, -back).add(new THREE.Vector3(0, playing ? 4 : 11, 0));
  camera.position.lerp(want, Math.min(1, dt * 4));
  look.copy(pos).addScaledVector(fwd, 6).add(new THREE.Vector3(0, 0.6, 0));
  camera.lookAt(look);
  camera.rotation.z += bank * 0.12;

  // Catch a beam by flying through it.
  for (const n of NOTES) {
    if (!playing || composing || (n.cool || 0) > now) continue;
    if (Math.hypot(wx(n.g[0]) - pos.x, wz(n.g[1]) - pos.z) < 3.4) {
      n.cool = now + 8000;
      catchNote(n);
    }
  }
  for (const sp of labels) {
    const d = sp.position.distanceTo(camera.position);
    sp.material.opacity = style.cine && playing ? Math.max(0, Math.min(0.85, (42 - d) / 18)) : 0;
  }
  if (playing && Math.floor(now / 150) !== Math.floor((now - dt * 1000) / 150)) paintMini();
  if (playing && Math.floor(now / 400) !== Math.floor((now - dt * 1000) / 400)) {
    const ch = cell(gx, gy);
    let near = "";
    let best = 60;
    for (const [name, x, y] of PLACES) {
      const d = (x - gx) ** 2 + (y - gy) ** 2;
      if (d < best) { best = d; near = name; }
    }
    $("where").textContent = "over " + (near || BOROUGH[ch.toUpperCase()] || "the water");
  }

  beamMat.opacity = (style.cine ? 0.3 : 0.4) + Math.sin(now / 500) * 0.08;
  for (let i = 0; i < SNOW; i++) {
    snowPos[i * 3 + 1] -= dt * 6 * (1 + (i % 5) * 0.2);
    if (snowPos[i * 3 + 1] < 0) snowPos[i * 3 + 1] = 40;
  }
  snowGeo.attributes.position.needsUpdate = true;
  snow.position.set(pos.x, 0, pos.z);
  stars.position.copy(camera.position);
  sun.position.set(camera.position.x - 260, 46, camera.position.z - 420);

  if (style.cine) {
    waterMat.uniforms.uTime.value = dome.material.uniforms.uTime.value = grade.uniforms.uTime.value = now / 1000;
    composer.render();
  } else {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  }
}

camera.position.set(pos.x, 30, pos.z + 30);
const wanted = parseInt(new URLSearchParams(location.search).get("x") || "0", 10);
setStyle(Number.isFinite(wanted) ? wanted : 0);
requestAnimationFrame(frame);
