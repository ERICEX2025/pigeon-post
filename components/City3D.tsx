"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { HOLIDAY } from "@/lib/holiday";
import { MAP_H, MAP_W } from "@/lib/nycmap";
import {
  cell,
  CHRYSLER,
  type CityMapHandle,
  DUMBO,
  FIDI,
  GLASS,
  GROUND,
  hash,
  heightAt,
  landmarkHeight,
  LIBERTY,
  LOW,
  type MapNote,
  MIDTOWN,
  paintMini,
  roofAt,
} from "./CityMap";

type Props = {
  notes: MapNote[];
  mine: Set<string>;
  opened: Set<string>;
  pin: [number, number] | null;
  onTap: (gx: number, gy: number) => void;
};

const HALF = MAP_W / 2;
const UNIT = 1 / 5; // world units per pixel of building height
const wx = (gx: number) => gx + 0.5 - HALF;
const wz = (gy: number) => gy + 0.5 - MAP_H / 2;
const roofY = (gx: number, gy: number) => Math.max(0.3, roofAt(gx, gy) * UNIT);
const NIGHT = new THREE.Color("#0a0d24");

// Windows are drawn in the shader from world position, so they never stretch on tall towers.
const VERT = `
varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vSeed;
void main() {
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vW = wp.xyz; vN = normal;
  #ifdef USE_INSTANCING_COLOR
    vC = instanceColor;
  #else
    vC = vec3(1.0);
  #endif
  vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const FRAG = `
uniform float uTime; uniform vec3 uFog; uniform float uDensity;
varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vSeed;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec3 n = normalize(vN);
  float light = 0.4 + 0.6 * max(0.0, dot(n, normalize(vec3(0.45, 0.8, 0.35))));
  vec3 col;
  if (n.y > 0.5) {
    col = vC * 1.15;
  } else {
    vec2 uv = (abs(n.x) > 0.5 ? vec2(vW.z, vW.y) : vec2(vW.x, vW.y)) * vec2(4.0, 2.6);
    vec2 id = floor(uv); vec2 f = fract(uv);
    float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.8);
    float r = h21(id + vSeed * 17.0);
    float flick = step(0.985, h21(id + floor(uTime * 0.6) + vSeed));
    float lit = step(0.52, fract(r + flick * 0.5));
    vec3 warm = mix(vec3(1.0, 0.82, 0.38), vec3(1.0, 0.95, 0.72), h21(id + 3.1));
    float fest = h21(id + 7.7 + vSeed);
    if (fest > 0.93) warm = vec3(1.0, 0.22, 0.2);
    else if (fest > 0.86) warm = vec3(0.3, 1.0, 0.45);
    vec3 wcol = mix(vec3(0.03, 0.04, 0.11), warm, lit);
    col = mix(vC * light * 0.85, wcol, win);
  }
  float d = length(cameraPosition - vW);
  float fog = 1.0 - exp(-d * d * uDensity);
  gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
}`;

function pixelTexture(rows: string[], colors: Record<string, string>) {
  const cv = document.createElement("canvas");
  cv.width = rows[0].length;
  cv.height = rows.length;
  const g = cv.getContext("2d")!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === ".") return;
      g.fillStyle = colors[ch];
      g.fillRect(x, y, 1, 1);
    }),
  );
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const PIGEON_ROWS = [
  ["...DD.....", "..DDD.....", ".BBBBBBE..", "BBBBBBBBOO", ".BBBBBB...", "..W......."],
  ["..........", "..........", ".BBBBBBE..", "BDDDBBBBOO", ".DDDBBB...", "..DW......"],
];
const PIGEON_COLORS = { B: "#e4e4f2", D: "#8585a0", O: "#ff9a3c", E: "#10101c", W: "#fff7c2" };
const TREE_ROWS = ["...Y...", "..GGG..", ".GRGGG.", "..GGG..", ".GGGYG.", "GGRGGBG", "GGGGGGG", "...T..."];
const TREE_COLORS = { Y: "#ffe066", G: "#2aa84a", R: "#ff5a5a", B: "#6fb4ff", T: "#7a4a2a" };
const ICONS: Record<string, { rows: string[]; colors: Record<string, string> }> = {
  tree: { rows: TREE_ROWS, colors: TREE_COLORS },
  rink: { rows: ["WW.....", "WW.....", "WW.....", "WWW....", "WWWWWW.", "WWWWWWW", ".S...S.", "SSSSSSS"], colors: { W: "#ffffff", S: "#8fd8ff" } },
  market: { rows: ["RWRWRWR", "RWRWRWR", ".RWRWR.", ".B...B.", ".BYYYB.", ".BYYYB.", ".BBBBB.", "......."], colors: { R: "#ff3b3b", W: "#ffffff", B: "#8a5a3a", Y: "#ffe066" } },
  lights: { rows: ["...Y...", "...Y...", ".Y.Y.Y.", "..YWY..", "YYWWWYY", "..YWY..", ".Y.Y.Y.", "...Y..."], colors: { Y: "#ffe066", W: "#ffffff" } },
  menorah: { rows: ["Y.Y.Y.Y", "B.B.B.B", "B.B.B.B", "B.B.B.B", "BBBBBBB", "...B...", "...B...", ".BBBBB."], colors: { Y: "#ffd24a", B: "#8fb4ff" } },
  show: { rows: ["...Y...", "..YYY..", "YYYYYYY", ".YYYYY.", ".YYYYY.", ".YY.YY.", "YY...YY", "......."], colors: { Y: "#ff7ab8" } },
};
const SLEIGH_ROWS = [
  "....................RR...",
  "D.D...D.D..........RRWR..",
  ".DDD...DDD........RRRRRY.",
  ".D.D...D.D..KKKKKRRRRRRR.",
  "...........K....KKKKKKKK.",
];
const SLEIGH_COLORS = { R: "#ff3b3b", W: "#ffffff", D: "#b07a4a", Y: "#ffe066", K: "#5a3a2a" };
const ENVELOPE_ROWS = ["KKKKKKKKK", "KWWWWWWWK", "KWKWWWKWK", "KWWKSKWWK", "KWWWWWWWK", "KKKKKKKKK"];

type Flight = { from: THREE.Vector3; to: THREE.Vector3; start: number; ms: number; sprite: THREE.Sprite; done: () => void };

const City3D = forwardRef<CityMapHandle, Props>(function City3D(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const api = useRef<CityMapHandle | null>(null);

  useEffect(() => {
    live.current = props;
  });
  useImperativeHandle(ref, () => ({
    fly: (a, b, ms) => api.current?.fly(a, b, ms) ?? Promise.resolve(),
    focus: (gx, gy) => api.current?.focus(gx, gy),
    zoomBy: (f) => api.current?.zoomBy(f),
  }));

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(1);
    const scene = new THREE.Scene();
    scene.background = NIGHT;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 600);

    // Chunky pixels: draw the scene small and let the browser scale it up without smoothing.
    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const px = w < 700 ? 2 : 3;
      renderer.setSize(Math.ceil(w / px), Math.ceil(h / px), false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener("resize", resize);

    // Ground: water, streets and parks from the pixel map.
    const groundCv = document.createElement("canvas");
    groundCv.width = MAP_W;
    groundCv.height = MAP_H;
    const gg = groundCv.getContext("2d")!;
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++) {
        const ch = cell(x, y);
        const h = hash(x, y);
        if (ch === ".") {
          const shore = cell(x, y - 1) !== "." || cell(x - 1, y) !== "." || cell(x + 1, y) !== "." || cell(x, y + 1) !== ".";
          gg.fillStyle = shore ? "#16245a" : h % 7 === 0 ? "#0e1640" : "#0a1030";
        } else if (ch === ch.toLowerCase()) gg.fillStyle = h % 2 ? "#2f7d3a" : "#286e33";
        else gg.fillStyle = GROUND[ch];
        gg.fillRect(x, y, 1, 1);
      }
    const groundTex = new THREE.CanvasTexture(groundCv);
    groundTex.magFilter = THREE.NearestFilter;
    groundTex.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H), new THREE.MeshBasicMaterial({ map: groundTex }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: "#0a1030" }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.05;
    scene.add(sea);

    // Buildings: one instanced box per block.
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    type Inst = { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: string; gx: number; gy: number };
    const towers: Inst[] = [];
    const props3: Inst[] = [];
    const add = (list: Inst[], gx: number, gy: number, sx: number, sy: number, sz: number, color: string, y = 0, ox = 0, oz = 0) =>
      list.push({ x: wx(gx) + ox, y, z: wz(gy) + oz, sx, sy, sz, color, gx, gy });

    // Rockefeller plaza: clear a few blocks for the rink and the big tree.
    const rock = HOLIDAY.find((h) => h.name === "Rockefeller Center")!;
    const TREE: [number, number] = [rock.gx, rock.gy];
    const plaza = new Set<string>();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) plaza.add(`${TREE[0] + dx},${TREE[1] + dy}`);
    add(props3, TREE[0], TREE[1], 2.7, 0.1, 2.7, "#bfe6ff");
    add(props3, TREE[0], TREE[1], 0.3, 0.6, 0.3, "#7a4a2a", 0.1);
    for (let i = 0; i < 8; i++) {
      const w = 2.0 - i * 0.24;
      add(props3, TREE[0], TREE[1], w, 1.1, w, i % 2 ? "#1f8a3a" : "#2aa84a", 0.6 + i * 1.0);
      for (let k = 0; k < 8; k++) {
        const a = k * 0.785 + i * 0.4;
        const r = w / 2 + 0.04;
        add(props3, TREE[0], TREE[1], 0.16, 0.16, 0.16, ["#ff3b3b", "#ffe066", "#6fb4ff", "#ffffff"][(k + i) % 4], 0.9 + i * 1.0 + (k % 3) * 0.25, Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75);
      }
    }
    // Ice rinks: clear a small square and lay down ice. Dyker-style light displays get strings of coloured bulbs.
    const rinks: [number, number][] = [[wx(TREE[0]), wz(TREE[1])]];
    const BULBS = ["#ff3b3b", "#3fe06a", "#ffe066", "#6fb4ff", "#ff7ab8"];
    for (const h of HOLIDAY) {
      if (h.kind === "rink") {
        for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) plaza.add(`${h.gx + dx},${h.gy + dy}`);
        add(props3, h.gx, h.gy, 2.0, 0.12, 2.0, "#bfe6ff", 0, 0.5, 0.5);
        add(props3, h.gx, h.gy, 2.2, 0.06, 2.2, "#ffffff", 0, 0.5, 0.5);
        rinks.push([wx(h.gx) + 0.5, wz(h.gy) + 0.5]);
      }
      if (h.kind === "lights")
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            if (cell(h.gx + dx, h.gy + dy) === "." || plaza.has(`${h.gx + dx},${h.gy + dy}`)) continue;
            const top = roofY(h.gx + dx, h.gy + dy);
            for (let k = 0; k < 4; k++)
              add(props3, h.gx + dx, h.gy + dy, 0.2, 0.2, 0.2, BULBS[(dx + dy + k + 10) % 5], top + 0.05, ((k % 2) - 0.5) * 0.7, (Math.floor(k / 2) - 0.5) * 0.7);
          }
    }
    add(props3, TREE[0], TREE[1], 0.5, 0.5, 0.5, "#ffe066", 8.7);
    add(props3, TREE[0], TREE[1], 0.2, 0.9, 0.2, "#fff7c2", 8.6);

    for (let gy = 0; gy < MAP_H; gy++)
      for (let gx = 0; gx < MAP_W; gx++) {
        const ch = cell(gx, gy);
        if (ch === ".") continue;
        if (plaza.has(`${gx},${gy}`)) continue;
        const h = hash(gx, gy);
        if (ch === ch.toLowerCase()) {
          if (h % 3) add(props3, gx, gy, 0.35, 0.5 + (h % 4) * 0.15, 0.35, h % 2 ? "#3fae4c" : "#2c8a3a", 0, ((h % 5) - 2) * 0.1, (((h >>> 3) % 5) - 2) * 0.1);
          continue;
        }
        if (landmarkHeight(gx, gy)) continue;
        const H = heightAt(gx, gy);
        if (!H) continue;
        const tower = H > 24;
        const color = tower ? GLASS[h % GLASS.length] : LOW[ch][(h >>> 3) % 4];
        const w = ch === "S" ? 0.55 : 0.78 - ((h >>> 2) % 3) * 0.06;
        add(towers, gx, gy, w, H * UNIT, w, color);
        if (tower && h % 3 === 0) add(props3, gx, gy, 0.06, 1.4, 0.06, "#c8d0e8", H * UNIT);
      }
    // Landmarks.
    const [mx, my] = MIDTOWN;
    add(towers, mx, my, 0.95, 7.5, 0.95, "#9aa0b8");
    add(towers, mx, my, 0.7, 4, 0.7, "#a8aec6", 7.5);
    add(towers, mx, my, 0.4, 2, 0.4, "#b8bed4", 11.5);
    add(props3, mx, my, 0.08, 3, 0.08, "#e8ecff", 13.5);
    const [fx, fy] = FIDI;
    add(towers, fx, fy, 0.95, 6, 0.95, "#6fb4e8");
    add(towers, fx, fy, 0.75, 6, 0.75, "#7cc0f0", 6);
    add(towers, fx, fy, 0.5, 3, 0.5, "#8ccaf5", 12);
    add(props3, fx, fy, 0.07, 3, 0.07, "#e8f0ff", 15);
    const [cx, cy] = CHRYSLER;
    add(towers, cx, cy, 0.8, 8.5, 0.8, "#aab4c8");
    add(props3, cx, cy, 0.5, 1.2, 0.5, "#e0e6f2", 8.5);
    add(props3, cx, cy, 0.25, 1.2, 0.25, "#e0e6f2", 9.7);
    add(props3, cx, cy, 0.06, 2, 0.06, "#ffffff", 10.9);
    // Statue of Liberty on her island.
    add(props3, LIBERTY[0], LIBERTY[1], 1.2, 0.2, 1.2, "#3a5a4a");
    add(props3, LIBERTY[0], LIBERTY[1], 0.5, 0.8, 0.5, "#8a8f9a", 0.2);
    add(props3, LIBERTY[0], LIBERTY[1], 0.28, 1.6, 0.28, "#6fd0a8", 1.0);
    add(props3, LIBERTY[0], LIBERTY[1], 0.1, 0.9, 0.1, "#6fd0a8", 2.2, 0.18);
    add(props3, LIBERTY[0], LIBERTY[1], 0.16, 0.2, 0.16, "#ffe066", 3.1, 0.18);
    // Brooklyn Bridge.
    {
      const a = new THREE.Vector3(wx(FIDI[0] + 2), 0.9, wz(FIDI[1] - 1));
      const b = new THREE.Vector3(wx(DUMBO[0]), 0.9, wz(DUMBO[1]));
      const n = Math.ceil(a.distanceTo(b) / 0.4);
      for (let i = 0; i <= n; i++) {
        const p = a.clone().lerp(b, i / n);
        props3.push({ x: p.x, y: 0.9, z: p.z, sx: 0.4, sy: 0.12, sz: 0.4, color: "#c9a07a", gx: 0, gy: 0 });
        if (i % 2 === 0) props3.push({ x: p.x, y: 1.25 + Math.abs(Math.sin((i / n) * Math.PI * 3)) * 0.9, z: p.z, sx: 0.14, sy: 0.14, sz: 0.14, color: ["#ff3b3b", "#3fe06a", "#ffe066", "#6fb4ff"][(i / 2) % 4], gx: 0, gy: 0 });
      }
      for (const t of [0.3, 0.7]) {
        const p = a.clone().lerp(b, t);
        props3.push({ x: p.x, y: 0, z: p.z, sx: 0.5, sy: 2.6, sz: 0.5, color: "#8a6a52", gx: 0, gy: 0 });
      }
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const fill = (mesh: THREE.InstancedMesh, list: Inst[]) => {
      list.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.scale.set(b.sx, b.sy, b.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, col.set(b.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    const uniforms = { uTime: { value: 0 }, uFog: { value: NIGHT }, uDensity: { value: 0.000045 } };
    const cityMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms });
    const city = new THREE.InstancedMesh(box, cityMat, towers.length);
    fill(city, towers);
    scene.add(city);
    const extras = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), props3.length);
    fill(extras, props3);
    scene.add(extras);

    // Notes: a beam into the sky, a glowing roof and an envelope.
    const MAX = 3000;
    const beamMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
    const beams = new THREE.InstancedMesh(box, beamMat, MAX);
    beams.count = 0;
    beams.frustumCulled = false;
    scene.add(beams);
    const caps = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), MAX);
    caps.count = 0;
    caps.frustumCulled = false;
    scene.add(caps);
    const envTex = (seal: string, paper: string) => pixelTexture(ENVELOPE_ROWS, { K: "#10101c", W: paper, S: seal });
    const envMats = {
      fresh: new THREE.SpriteMaterial({ map: envTex("#ff5a5a", "#fff7c2") }),
      mine: new THREE.SpriteMaterial({ map: envTex("#ff7ab8", "#ffd0e6") }),
      read: new THREE.SpriteMaterial({ map: envTex("#8a8aa0", "#9a9ab0") }),
    };
    const envelopes = new Map<string, THREE.Sprite>();
    let notesKey = "";
    const syncNotes = () => {
      const { notes, mine, opened } = live.current;
      const key = notes.length + ":" + mine.size + ":" + opened.size;
      if (key === notesKey) return;
      notesKey = key;
      notes.slice(0, MAX).forEach((n, i) => {
        const isMine = mine.has(n.id);
        const read = opened.has(n.id) && !isMine;
        const top = roofY(n.gx, n.gy);
        dummy.position.set(wx(n.gx), top, wz(n.gy));
        dummy.scale.set(read ? 0.12 : 0.26, read ? 8 : 70, read ? 0.12 : 0.26);
        dummy.updateMatrix();
        beams.setMatrixAt(i, dummy.matrix);
        beams.setColorAt(i, col.set(isMine ? "#ff5aa8" : read ? "#6a6a90" : "#ffd24a"));
        dummy.position.set(wx(n.gx), top, wz(n.gy));
        dummy.scale.set(0.9, 0.12, 0.9);
        dummy.updateMatrix();
        caps.setMatrixAt(i, dummy.matrix);
        caps.setColorAt(i, col.set(isMine ? "#ff7ab8" : read ? "#8a8aa0" : "#ffe066"));
        let s = envelopes.get(n.id);
        if (!s) {
          s = new THREE.Sprite(envMats.fresh);
          s.scale.set(1.8, 1.2, 1);
          s.userData = { base: top + 1.6, phase: hash(n.gx, n.gy) % 20 };
          s.position.set(wx(n.gx), top + 1.6, wz(n.gy));
          scene.add(s);
          envelopes.set(n.id, s);
        }
        s.material = isMine ? envMats.mine : read ? envMats.read : envMats.fresh;
      });
      beams.count = caps.count = Math.min(notes.length, MAX);
      beams.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
      if (beams.instanceColor) beams.instanceColor.needsUpdate = true;
      if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    };

    // Holiday spots: a little lit tree floating over each one.
    const iconMats: Record<string, THREE.SpriteMaterial> = {};
    for (const k in ICONS) iconMats[k] = new THREE.SpriteMaterial({ map: pixelTexture(ICONS[k].rows, ICONS[k].colors) });
    // Skaters going round every rink.
    const skaterMats = ["#ff5a5a", "#ffe066", "#7bd651", "#ff7ab8", "#ffffff"].map((c) => new THREE.SpriteMaterial({ color: c }));
    const skaters: { s: THREE.Sprite; cx: number; cz: number; r: number; sp: number; ph: number }[] = [];
    rinks.forEach(([cx, cz], ri) => {
      for (let i = 0; i < 6; i++) {
        const sk = new THREE.Sprite(skaterMats[i % 5]);
        sk.scale.set(0.22, 0.42, 1);
        scene.add(sk);
        skaters.push({ s: sk, cx, cz, r: ri === 0 ? 1.15 : 0.35 + (i % 3) * 0.22, sp: (i % 2 ? 1 : -1) * (0.7 + i * 0.13), ph: i * 1.1 });
      }
    });
    const trees = HOLIDAY.map((h, i) => {
      const s = new THREE.Sprite(iconMats[h.kind]);
      s.scale.set(2.3, 2.6, 1);
      const base = Math.max(roofY(h.gx, h.gy), h.name === "Rockefeller Center" ? 10 : 0) + 3.4;
      s.userData = { base, phase: i * 1.7 };
      s.position.set(wx(h.gx), base, wz(h.gy));
      scene.add(s);
      return s;
    });
    // A sleigh crosses the sky every so often.
    const sleigh = new THREE.Sprite(new THREE.SpriteMaterial({ map: pixelTexture(SLEIGH_ROWS, SLEIGH_COLORS) }));
    sleigh.scale.set(15, 3, 1);
    scene.add(sleigh);

    // The pin for the building you picked.
    const pinMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.55), new THREE.MeshBasicMaterial({ color: "#ff7ab8" }));
    pinMesh.visible = false;
    scene.add(pinMesh);

    // Snow.
    const SNOW = 1400;
    const snowPos = new Float32Array(SNOW * 3);
    for (let i = 0; i < SNOW; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 150;
      snowPos[i * 3 + 1] = Math.random() * 45;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 150;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
    const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: "#ffffff", size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.75 }));
    snow.frustumCulled = false;
    scene.add(snow);

    // Pigeons.
    const pigeonTex = PIGEON_ROWS.map((r) => pixelTexture(r, PIGEON_COLORS));
    const flights: Flight[] = [];
    const cellPos = (gx: number, gy: number) => new THREE.Vector3(wx(gx), roofY(Math.round(gx), Math.round(gy)) + 1.2, wz(gy));

    // Camera: orbits a point on the ground. It swoops in at the start and drifts slowly on its own.
    const target = new THREE.Vector3(wx(MIDTOWN[0] + 4), 0, wz(MIDTOWN[1] + 8));
    let glide: THREE.Vector3 | null = null;
    let dist = 190;
    let wantDist = canvas.clientWidth < 700 ? 62 : 50;
    let azim = -0.9;
    const POLAR = 0.98;
    let lastTouch = 0;

    api.current = {
      fly: (a, b, ms) =>
        new Promise<void>((done) => {
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: pigeonTex[0] }));
          sprite.scale.set(3.4, 2.05, 1);
          scene.add(sprite);
          flights.push({ from: cellPos(a[0], a[1]), to: cellPos(b[0], b[1]), start: performance.now(), ms, sprite, done });
        }),
      focus: (gx, gy) => {
        glide = new THREE.Vector3(wx(gx), 0, wz(gy));
        wantDist = Math.min(wantDist, 42);
      },
      zoomBy: (f) => {
        wantDist = Math.max(16, Math.min(190, wantDist / f));
      },
    };

    const mini = miniRef.current!;
    const mctx = mini.getContext("2d")!;
    const miniBase = paintMini();

    const tmp = new THREE.Vector3();
    let raf = 0;
    let prev = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(60, now - prev);
      prev = now;
      uniforms.uTime.value = now / 1000;
      syncNotes();

      if (now - lastTouch > 2500) azim += dt * 0.00004;
      dist += (wantDist - dist) * 0.045;
      if (glide) {
        target.lerp(glide, 0.09);
        if (target.distanceTo(glide) < 0.2) glide = null;
      }
      target.x = Math.max(-HALF, Math.min(HALF, target.x));
      target.z = Math.max(-HALF, Math.min(HALF, target.z));
      camera.position.set(
        target.x + dist * Math.sin(POLAR) * Math.sin(azim),
        dist * Math.cos(POLAR),
        target.z + dist * Math.sin(POLAR) * Math.cos(azim),
      );
      camera.lookAt(target.x, 2, target.z);

      const t = now / 300;
      envelopes.forEach((s) => {
        s.position.y = s.userData.base + Math.sin(t + s.userData.phase) * 0.25;
      });
      beamMat.opacity = 0.36 + Math.sin(now / 500) * 0.08;
      trees.forEach((s) => {
        s.position.y = s.userData.base + Math.sin(t * 0.8 + s.userData.phase) * 0.3;
      });
      for (const k of skaters) {
        const a = t * k.sp + k.ph;
        k.s.position.set(k.cx + Math.cos(a) * k.r, 0.42, k.cz + Math.sin(a) * k.r * 0.8);
      }
      {
        const k = (now % 26000) / 26000;
        const sx = Math.cos(azim);
        const sz = -Math.sin(azim);
        const span = dist * 1.6;
        sleigh.position.set(target.x + sx * (k - 0.5) * span * 2, 20 + Math.sin(k * Math.PI) * 9 + dist * 0.12, target.z + sz * (k - 0.5) * span * 2 - 10);
      }

      const pin = live.current.pin;
      pinMesh.visible = !!pin;
      if (pin) {
        pinMesh.position.set(wx(pin[0]), roofY(pin[0], pin[1]) + 3.2 + Math.sin(now / 180) * 0.4, wz(pin[1]));
        pinMesh.rotation.y = now / 300;
      }

      for (let i = 0; i < SNOW; i++) {
        snowPos[i * 3 + 1] -= dt * 0.006 * (1 + (i % 5) * 0.2);
        snowPos[i * 3] += Math.sin(now / 900 + i) * 0.004 * dt * 0.1;
        if (snowPos[i * 3 + 1] < 0) snowPos[i * 3 + 1] = 45;
      }
      snowGeo.attributes.position.needsUpdate = true;
      snow.position.set(target.x, 0, target.z);

      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i];
        const k = Math.min(1, (now - f.start) / f.ms);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        f.sprite.position.lerpVectors(f.from, f.to, e);
        f.sprite.position.y += Math.sin(Math.PI * k) * 13;
        (f.sprite.material as THREE.SpriteMaterial).map = pigeonTex[Math.floor(now / 140) % 2];
        // Face the way it is travelling on screen.
        const ax = tmp.copy(f.from).project(camera).x;
        const bx = tmp.copy(f.to).project(camera).x;
        f.sprite.scale.x = bx < ax ? -3.4 : 3.4;
        if (k >= 1) {
          scene.remove(f.sprite);
          (f.sprite.material as THREE.SpriteMaterial).dispose();
          flights.splice(i, 1);
          f.done();
        }
      }

      renderer.render(scene, camera);

      mctx.imageSmoothingEnabled = false;
      mctx.drawImage(miniBase, 0, 0);
      const { notes, mine, opened } = live.current;
      for (const n of notes) {
        mctx.fillStyle = mine.has(n.id) ? "#ff7ab8" : opened.has(n.id) ? "#c9a24a" : Math.floor(now / 400) % 2 ? "#ffffff" : "#ffe066";
        mctx.fillRect(n.gx - 1, n.gy - 1, 3, 3);
      }
      mctx.strokeStyle = "#ffffff";
      mctx.strokeRect(Math.round(target.x + HALF) - 7.5, Math.round(target.z + MAP_H / 2) - 7.5, 15, 15);
    };
    raf = requestAnimationFrame(frame);

    // Drag to move, pinch or wheel to zoom, tap to choose a building.
    const pts = new Map<number, { x: number; y: number }>();
    const ray = new THREE.Raycaster();
    let moved = 0;
    let pinch = 0;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      lastTouch = performance.now();
      if (pts.size === 1) moved = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        moved = 99;
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      lastTouch = performance.now();
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 6) {
          glide = null;
          const k = dist * 0.0017;
          target.x -= (Math.cos(azim) * dx + Math.sin(azim) * dy * 1.5) * k;
          target.z -= (-Math.sin(azim) * dx + Math.cos(azim) * dy * 1.5) * k;
        }
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) wantDist = Math.max(16, Math.min(190, wantDist * (pinch / d)));
        pinch = d;
      }
    };
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId);
      if (!had || pts.size > 0 || moved > 6) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects([city, ground], false)[0];
      if (!hit) return;
      if (hit.object === city && hit.instanceId !== undefined) {
        const b = towers[hit.instanceId];
        live.current.onTap(b.gx, b.gy);
      } else {
        const gx = Math.floor(hit.point.x + HALF);
        const gy = Math.floor(hit.point.z + MAP_H / 2);
        if (gx >= 0 && gy >= 0 && gx < MAP_W && gy < MAP_H) live.current.onTap(gx, gy);
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      lastTouch = performance.now();
      wantDist = Math.max(16, Math.min(190, wantDist * (e.deltaY < 0 ? 0.9 : 1.11)));
    };
    const miniTap = (e: PointerEvent) => {
      const r = mini.getBoundingClientRect();
      glide = new THREE.Vector3(((e.clientX - r.left) / r.width) * MAP_W - HALF, 0, ((e.clientY - r.top) / r.height) * MAP_H - MAP_H / 2);
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    mini.addEventListener("pointerdown", miniTap);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
      mini.removeEventListener("pointerdown", miniTap);
      renderer.dispose();
      api.current = null;
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        style={{ imageRendering: "pixelated", touchAction: "none" }}
      />
      <canvas
        ref={miniRef}
        width={MAP_W}
        height={MAP_H}
        aria-label="Minimap of New York. Tap to jump there."
        className="absolute right-3 top-[92px] h-[88px] w-[88px] cursor-pointer border-4 border-white shadow-[4px_4px_0_#000] sm:top-auto sm:bottom-4 sm:right-4 sm:h-[168px] sm:w-[168px]"
        style={{ imageRendering: "pixelated", touchAction: "none" }}
      />
    </>
  );
});

export default City3D;
