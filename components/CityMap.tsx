"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { MAP_H, MAP_ROWS, MAP_W, PLACES } from "@/lib/nycmap";

export type MapNote = { id: string; gx: number; gy: number; starter: boolean };
export type CityMapHandle = {
  /** Fly a pigeon between two map cells. Resolves when it lands. */
  fly: (from: [number, number], to: [number, number], ms: number) => Promise<void>;
  /** Glide the camera to a cell. */
  focus: (gx: number, gy: number) => void;
  zoomBy: (factor: number) => void;
  /** Walkable worlds only: the cell the player is standing on. */
  me?: () => [number, number];
};
type Props = {
  notes: MapNote[];
  mine: Set<string>;
  opened: Set<string>;
  pin: [number, number] | null;
  onTap: (gx: number, gy: number) => void;
};

const T = 16; // world pixels per city block
const WORLD_W = MAP_W * T;
const WORLD_H = MAP_H * T;
const WATER = "#0a1030";

export const hash = (x: number, y: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
export const cell = (x: number, y: number) => (y < 0 || y >= MAP_H || x < 0 || x >= MAP_W ? "." : MAP_ROWS[y][x]);
const place = (name: string): [number, number] => {
  const p = PLACES.find((q) => q[0] === name)!;
  return [p[1], p[2]];
};

export const MIDTOWN = place("Midtown");
export const FIDI = place("FiDi");
const LIC = place("Long Island City");
const BKH = place("Brooklyn Heights");
export const DUMBO = place("DUMBO");
export const CHRYSLER: [number, number] = [MIDTOWN[0] + 2, MIDTOWN[1]];
export const LIBERTY: [number, number] = [FIDI[0] - 5, FIDI[1] + 6];

// Where the skyline rises: [cell, extra height, radius in blocks].
const PEAKS: [[number, number], number, number][] = [
  [MIDTOWN, 40, 7],
  [FIDI, 36, 4],
  [LIC, 18, 3],
  [BKH, 18, 3],
];
export function heightAt(x: number, y: number) {
  const ch = cell(x, y);
  if (ch === "." || ch === ch.toLowerCase()) return 0;
  const h = hash(x, y);
  if (h % 17 === 0) return 0; // an empty lot now and then
  let extra = 0;
  for (const [[cx, cy], w, r] of PEAKS) extra += w * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (r * r)));
  const base = ch === "S" ? 4 + (h % 3) : 5 + (h % 6);
  return Math.round(base + extra * (0.45 + (((h >>> 5) % 100) / 100) * 0.75));
}
export function landmarkHeight(x: number, y: number) {
  if (x === MIDTOWN[0] && y === MIDTOWN[1]) return 76;
  if (x === FIDI[0] && y === FIDI[1]) return 82;
  if (x === CHRYSLER[0] && y === CHRYSLER[1]) return 62;
  return 0;
}
/** How high above the street a note should float at this block. */
export const roofAt = (x: number, y: number) => landmarkHeight(x, y) || heightAt(x, y);

export const GROUND: Record<string, string> = { M: "#2a2440", K: "#1f2a3c", Q: "#2e2a2a", X: "#33222c", S: "#1f3030" };
export const LOW: Record<string, string[]> = {
  M: ["#6a5a9c", "#7a6ab0", "#8a5a7a", "#5a5a8a"],
  K: ["#9a5244", "#8a4638", "#a86a4c", "#7a5a4a"],
  Q: ["#b08050", "#a07048", "#c0905a", "#8a7a5a"],
  X: ["#a0506a", "#8a4660", "#b06a78", "#7a4a58"],
  S: ["#4a8a70", "#3f7a64", "#5a9a7a", "#6a8a5a"],
};
export const GLASS = ["#3f6ea8", "#4a8ab8", "#5560b0", "#2f8f9f", "#7a6ac0", "#4878c8"];
export const FLAT: Record<string, string> = { M: "#6a4fb0", K: "#2f7fa3", Q: "#b8703f", X: "#b0486a", S: "#3f9c7a" };

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Paint the whole city once. Two variants differ only in which windows are lit, so swapping them makes it twinkle. */
function paintCity(variant: number) {
  const cv = document.createElement("canvas");
  cv.width = WORLD_W;
  cv.height = WORLD_H;
  const g = cv.getContext("2d")!;
  g.fillStyle = WATER;
  g.fillRect(0, 0, WORLD_W, WORLD_H);

  // Water and ground.
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      const h = hash(x, y);
      const px = x * T;
      const py = y * T;
      if (ch === ".") {
        const shore = cell(x, y - 1) !== "." || cell(x - 1, y) !== "." || cell(x + 1, y) !== "." || cell(x, y + 1) !== ".";
        if (shore) {
          g.fillStyle = "#121c48";
          g.fillRect(px, py, T, T);
        }
        if ((h + variant * 3) % 5 === 0) {
          g.fillStyle = shore ? "#2b4aa0" : "#1a2a66";
          g.fillRect(px + (h % 9), py + ((h >>> 4) % 12), 4, 1);
        }
        continue;
      }
      const park = ch === ch.toLowerCase();
      if (park) {
        g.fillStyle = h % 2 ? "#2f7d3a" : "#2a7235";
        g.fillRect(px, py, T, T);
        g.fillStyle = "#3d9648";
        g.fillRect(px + (h % 11), py + ((h >>> 3) % 11), 2, 1);
      } else {
        g.fillStyle = GROUND[ch];
        g.fillRect(px, py, T, T);
        // Street markings.
        if (h % 4 === 0) {
          g.fillStyle = "rgba(255,224,102,0.35)";
          g.fillRect(px + 4, py + T - 1, 3, 1);
        }
      }
      if (cell(x, y + 1) === ".") {
        g.fillStyle = "rgba(0,0,0,0.5)";
        g.fillRect(px, py + T - 2, T, 2);
        g.fillStyle = "rgba(160,190,255,0.25)";
        g.fillRect(px, py + T, T, 1);
      }
    }
  }

  // The Brooklyn Bridge, before buildings so towers stand in front of it.
  {
    const [x1, y1] = [(FIDI[0] + 2) * T, (FIDI[1] - 1) * T + 8];
    const [x2, y2] = [DUMBO[0] * T + 4, DUMBO[1] * T + 8];
    const steps = Math.hypot(x2 - x1, y2 - y1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bx = Math.round(x1 + (x2 - x1) * t);
      const by = Math.round(y1 + (y2 - y1) * t);
      g.fillStyle = "#3a2c28";
      g.fillRect(bx, by + 2, 2, 2);
      g.fillStyle = "#c9a07a";
      g.fillRect(bx, by, 2, 2);
      // Sagging cables between the two towers.
      const sag = Math.round(10 - 9 * Math.abs(Math.sin(Math.PI * (t * 3 - 0.5))));
      if (i % 2 === 0) {
        g.fillStyle = "rgba(230,220,200,0.6)";
        g.fillRect(bx, by - sag, 1, 1);
      }
    }
    for (const t of [0.33, 0.66]) {
      const bx = Math.round(x1 + (x2 - x1) * t);
      const by = Math.round(y1 + (y2 - y1) * t);
      g.fillStyle = "#8a6a52";
      g.fillRect(bx - 2, by - 14, 6, 18);
      g.fillStyle = "#0a1030";
      g.fillRect(bx, by - 8, 2, 6);
    }
  }
  // Liberty Island.
  {
    const lx = LIBERTY[0] * T;
    const ly = LIBERTY[1] * T;
    g.fillStyle = "#3a5a4a";
    g.fillRect(lx + 1, ly + 9, 14, 6);
    g.fillRect(lx + 3, ly + 7, 10, 2);
    g.fillStyle = "#8a8f9a";
    g.fillRect(lx + 5, ly + 3, 6, 6);
    g.fillStyle = "#6fd0a8";
    g.fillRect(lx + 6, ly - 9, 4, 12);
    g.fillRect(lx + 6, ly - 12, 4, 3);
    g.fillRect(lx + 10, ly - 14, 2, 9);
    g.fillStyle = "#4fae8a";
    g.fillRect(lx + 6, ly - 5, 4, 1);
    g.fillStyle = variant ? "#ffe066" : "#fff7c2";
    g.fillRect(lx + 10, ly - 17, 2, 3);
  }

  const windows = (bx: number, top: number, bw: number, H: number, seed: number, face: string, litPct: number) => {
    for (let wy = top + 2; wy < top + H - 2; wy += 3) {
      for (let wx = bx + 1; wx < bx + bw - 3; wx += 3) {
        const wh = hash(seed + wx * 31, wy * 17);
        let lit = wh % 100 < litPct;
        if (wh % 9 === 0 && variant) lit = !lit;
        g.fillStyle = lit ? (wh % 3 === 0 ? "#fff3b0" : "#ffd76a") : shade(face, 0.55);
        g.fillRect(wx, wy, 2, 2);
      }
    }
  };

  // Buildings, back row first so nearer ones stand in front.
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      if (ch === ".") continue;
      const h = hash(x, y);
      const px = x * T;
      const base = y * T + T - 2;

      if (ch === ch.toLowerCase()) {
        // Trees.
        for (let i = 0; i < 2; i++) {
          const th = hash(x * 7 + i, y * 13);
          if (th % 3 === 0) continue;
          const tx = px + 2 + (th % 9);
          const ty = y * T + 3 + ((th >>> 4) % 8);
          g.fillStyle = "#5a3a2a";
          g.fillRect(tx + 2, ty + 4, 1, 3);
          g.fillStyle = "#1f6a2c";
          g.fillRect(tx, ty, 5, 5);
          g.fillStyle = "#3fae4c";
          g.fillRect(tx + 1, ty, 3, 3);
          g.fillStyle = "#7bd651";
          g.fillRect(tx + 1, ty + 1, 1, 1);
        }
        continue;
      }

      const lm = landmarkHeight(x, y);
      if (lm) {
        const cx = px + T / 2;
        if (x === MIDTOWN[0] && y === MIDTOWN[1]) {
          // Empire State: stepped stone with a spire.
          const f = "#9aa0b8";
          g.fillStyle = shade(f, 0.7);
          g.fillRect(cx - 6, base - 34, 12, 34);
          g.fillStyle = f;
          g.fillRect(cx - 6, base - 34, 10, 34);
          windows(cx - 6, base - 34, 12, 34, h, f, 60);
          g.fillStyle = f;
          g.fillRect(cx - 4, base - 54, 8, 20);
          windows(cx - 4, base - 54, 9, 20, h + 1, f, 60);
          g.fillStyle = shade(f, 1.15);
          g.fillRect(cx - 2, base - 64, 4, 10);
          g.fillRect(cx - 1, base - 76, 1, 12);
          g.fillStyle = variant ? "#ff5a5a" : "#ffb0b0";
          g.fillRect(cx - 1, base - 77, 1, 1);
        } else if (x === FIDI[0] && y === FIDI[1]) {
          // One World Trade: tapered glass.
          const f = "#6fb4e8";
          for (let i = 0; i < 70; i++) {
            const w = Math.max(4, Math.round(12 - (i / 70) * 6));
            g.fillStyle = i % 4 < 2 ? f : shade(f, 0.82);
            g.fillRect(cx - w / 2, base - i - 1, w, 1);
            if (i % 3 === 0 && hash(i + variant, h) % 3 === 0) {
              g.fillStyle = "#fff3b0";
              g.fillRect(cx - w / 2 + 1 + (hash(i, 9) % Math.max(1, w - 2)), base - i - 1, 1, 1);
            }
          }
          g.fillStyle = "#e8f0ff";
          g.fillRect(cx, base - 82, 1, 12);
        } else {
          // Chrysler: silver crown.
          const f = "#aab4c8";
          g.fillStyle = f;
          g.fillRect(cx - 4, base - 42, 8, 42);
          windows(cx - 4, base - 42, 9, 42, h, f, 55);
          g.fillStyle = "#e0e6f2";
          for (let i = 0; i < 12; i++) {
            const w = Math.max(1, 8 - Math.floor((i * 8) / 12));
            g.fillRect(cx - w / 2, base - 43 - i, w, 1);
          }
          g.fillRect(cx, base - 62, 1, 8);
        }
        continue;
      }

      const H = heightAt(x, y);
      if (!H) {
        // An empty lot becomes a little plaza with a street lamp.
        g.fillStyle = "#3a3f5c";
        g.fillRect(px + 3, y * T + 4, T - 6, T - 8);
        g.fillStyle = "#ffe066";
        g.fillRect(px + 7, y * T + 6, 1, 1);
        continue;
      }
      const tower = H > 24;
      const face = tower ? GLASS[h % GLASS.length] : LOW[ch][(h >>> 3) % 4];
      const bx = px + 1 + (h % 2);
      const bw = T - 3 - ((h >>> 2) % 2);
      const top = base - H;

      if (ch === "S") {
        // Staten Island: little houses with pitched roofs.
        const hw = 9;
        const hx = px + 3 + (h % 3);
        g.fillStyle = face;
        g.fillRect(hx, base - 5, hw, 5);
        g.fillStyle = shade(face, 0.6);
        for (let i = 0; i < 4; i++) g.fillRect(hx - 1 + i, base - 6 - i, hw + 2 - i * 2, 1);
        g.fillStyle = (h + variant) % 3 ? "#ffd76a" : "#1a1c30";
        g.fillRect(hx + 2, base - 4, 2, 2);
        g.fillStyle = "#3a2a22";
        g.fillRect(hx + 6, base - 3, 2, 3);
        continue;
      }

      // Roof, front face, shaded side.
      g.fillStyle = shade(face, 1.3);
      g.fillRect(bx, top - 4, bw, 4);
      g.fillStyle = shade(face, 1.5);
      g.fillRect(bx, top - 4, bw, 1);
      g.fillStyle = face;
      g.fillRect(bx, top, bw, H);
      g.fillStyle = shade(face, 0.7);
      g.fillRect(bx + bw - 2, top, 2, H);
      windows(bx, top, bw, H, h, face, tower ? 58 : 42);
      // Rooftop clutter: water tanks on low roofs, antennas on towers.
      if (tower && h % 3 === 0) {
        g.fillStyle = "#c8d0e8";
        g.fillRect(bx + (bw >> 1), top - 10, 1, 6);
        g.fillStyle = variant ? "#ff5a5a" : "#8a2a2a";
        g.fillRect(bx + (bw >> 1), top - 11, 1, 1);
      } else if (!tower && h % 4 === 1) {
        g.fillStyle = "#5a4636";
        g.fillRect(bx + 2, top - 7, 4, 4);
        g.fillStyle = "#3a2c22";
        g.fillRect(bx + 2, top - 8, 4, 1);
      }
      // Front door.
      if (!tower) {
        g.fillStyle = "#1a1420";
        g.fillRect(bx + 2 + (h % 5), base - 3, 2, 3);
      }
    }
  }
  return cv;
}

export function paintMini() {
  const cv = document.createElement("canvas");
  cv.width = MAP_W;
  cv.height = MAP_H;
  const g = cv.getContext("2d")!;
  g.fillStyle = WATER;
  g.fillRect(0, 0, MAP_W, MAP_H);
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      const ch = cell(x, y);
      if (ch === ".") continue;
      g.fillStyle = ch === ch.toLowerCase() ? "#7bd651" : FLAT[ch];
      g.fillRect(x, y, 1, 1);
    }
  return cv;
}

// Two flap frames, facing right. B body, D wing, O beak, E eye, W the note it carries.
const PIGEON = [
  ["...DD.....", "..DDD.....", ".BBBBBBE..", "BBBBBBBBOO", ".BBBBBB...", "..W......."],
  ["..........", "..........", ".BBBBBBE..", "BDDDBBBBOO", ".DDDBBB...", "..DW......"],
];
const PIGEON_COLORS: Record<string, string> = { B: "#e4e4f2", D: "#8585a0", O: "#ff9a3c", E: "#10101c", W: "#fff7c2" };
const ENVELOPE = ["KKKKKKKKK", "KWWWWWWWK", "KWKWWWKWK", "KWWKSKWWK", "KWWWWWWWK", "KKKKKKKKK"];

type Flight = { from: [number, number]; to: [number, number]; start: number; ms: number; done: () => void };
type Cam = { x: number; y: number; z: number };

const CityMap = forwardRef<CityMapHandle, Props>(function CityMap(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const flights = useRef<Flight[]>([]);
  const cam = useRef<Cam>({ x: 66 * T, y: 54 * T, z: 1 });
  const glide = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    live.current = props;
  });

  useImperativeHandle(ref, () => ({
    fly: (from, to, ms) =>
      new Promise<void>((done) => {
        flights.current.push({ from, to, start: performance.now(), ms, done });
      }),
    focus: (gx, gy) => {
      glide.current = { x: gx * T + T / 2, y: gy * T - 20 };
    },
    zoomBy: (f) => {
      cam.current.z = Math.max(0.25, Math.min(4, cam.current.z * f));
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const mini = miniRef.current!;
    const mctx = mini.getContext("2d")!;
    const city = [paintCity(0), paintCity(1)];
    const miniBase = paintMini();

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    // Open on a view about 30 blocks across, wherever you are.
    cam.current.z = Math.max(0.5, Math.min(3, Math.round((Math.min(canvas.width, canvas.height) / (26 * T)) * 2) / 2));
    window.addEventListener("resize", resize);

    // Taxis: little yellow cars that drive east and west.
    const taxis = Array.from({ length: 90 }, (_, i) => {
      const h = hash(i, 77);
      return { row: 10 + (h % (MAP_H - 30)), x: h % WORLD_W, v: (0.4 + ((h >>> 8) % 10) / 14) * (i % 2 ? 1 : -1) };
    });

    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 33) return;
      last = now;
      const tick = Math.floor(now / 90);
      const { notes, mine, opened, pin } = live.current;
      const c = cam.current;
      if (glide.current) {
        c.x += (glide.current.x - c.x) * 0.12;
        c.y += (glide.current.y - c.y) * 0.12;
        if (Math.abs(glide.current.x - c.x) + Math.abs(glide.current.y - c.y) < 2) glide.current = null;
      }
      c.x = Math.max(0, Math.min(WORLD_W, c.x));
      c.y = Math.max(0, Math.min(WORLD_H, c.y));
      const W = canvas.width;
      const H = canvas.height;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = WATER;
      ctx.fillRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = false;
      ctx.setTransform(c.z, 0, 0, c.z, Math.round(W / 2 - c.x * c.z), Math.round(H / 2 - c.y * c.z));
      ctx.drawImage(city[(tick >> 4) % 2], 0, 0);

      for (const t of taxis) {
        t.x = (t.x + t.v + WORLD_W) % WORLD_W;
        const gx = Math.floor(t.x / T);
        const ch = cell(gx, t.row);
        if (ch === "." || ch === ch.toLowerCase() || ch === "S") continue;
        const ty = t.row * T + T - 1;
        ctx.fillStyle = "#ffd21f";
        ctx.fillRect(Math.round(t.x), ty - 1, 3, 2);
        ctx.fillStyle = t.v > 0 ? "#fff7c2" : "#ff5a5a";
        ctx.fillRect(Math.round(t.x) + (t.v > 0 ? 3 : -1), ty, 1, 1);
      }

      // Notes: a beam of light and an envelope floating over the building.
      for (const n of notes) {
        const isMine = mine.has(n.id);
        const read = opened.has(n.id) && !isMine;
        const cx = n.gx * T + T / 2;
        const roof = n.gy * T + T - 2 - roofAt(n.gx, n.gy) - 4;
        const bob = Math.round(Math.sin((tick + (hash(n.gx, n.gy) % 20)) / 3) * 2);
        const ey = roof - 16 + bob;
        const glow = isMine ? "255,122,184" : "255,224,102";
        if (!read) {
          ctx.fillStyle = `rgba(${glow},0.16)`;
          ctx.fillRect(cx - 3, ey + 6, 6, roof - ey - 6);
          ctx.fillStyle = `rgba(${glow},${tick % 8 < 4 ? 0.3 : 0.18})`;
          ctx.fillRect(cx - 8, ey - 4, 16, 14);
        }
        for (let r = 0; r < ENVELOPE.length; r++)
          for (let k = 0; k < 9; k++) {
            const ch = ENVELOPE[r][k];
            ctx.fillStyle = ch === "K" ? "#10101c" : ch === "S" ? (isMine ? "#ff7ab8" : "#ff5a5a") : read ? "#9a9ab0" : isMine ? "#ffd0e6" : "#fff7c2";
            ctx.fillRect(cx - 4 + k, ey + r, 1, 1);
          }
      }

      if (pin) {
        const bob = tick % 6 < 3 ? 0 : 2;
        const px = pin[0] * T + T / 2;
        const py = pin[1] * T + T - 2 - roofAt(pin[0], pin[1]) - 26 - bob;
        ctx.fillStyle = "#10101c";
        ctx.fillRect(px - 5, py - 9, 10, 9);
        ctx.fillRect(px - 3, py, 6, 2);
        ctx.fillRect(px - 1, py + 2, 2, 2);
        ctx.fillStyle = "#ff7ab8";
        ctx.fillRect(px - 4, py - 8, 8, 7);
        ctx.fillRect(px - 2, py - 1, 4, 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(px - 2, py - 6, 3, 3);
      }

      flights.current = flights.current.filter((f) => {
        const t = Math.min(1, (now - f.start) / f.ms);
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const lift = Math.sin(Math.PI * t) * 70 + 22;
        const x = (f.from[0] + (f.to[0] - f.from[0]) * ease) * T + T / 2;
        const gy = (f.from[1] + (f.to[1] - f.from[1]) * ease) * T + T / 2;
        const y = gy - lift;
        const frame = PIGEON[(tick >> 1) % 2];
        const left = f.to[0] < f.from[0];
        const P = 2;
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.fillRect(Math.round(x) - 7, Math.round(gy), 14, 3);
        for (let r = 0; r < frame.length; r++)
          for (let k = 0; k < 10; k++) {
            const ch = frame[r][left ? 9 - k : k];
            if (ch === ".") continue;
            ctx.fillStyle = PIGEON_COLORS[ch];
            ctx.fillRect(Math.round(x) - 10 + k * P, Math.round(y) - 6 + r * P, P, P);
          }
        if (t >= 1) {
          f.done();
          return false;
        }
        return true;
      });

      // Minimap.
      mctx.imageSmoothingEnabled = false;
      mctx.drawImage(miniBase, 0, 0);
      for (const n of notes) {
        mctx.fillStyle = mine.has(n.id) ? "#ff7ab8" : opened.has(n.id) ? "#c9a24a" : tick % 8 < 4 ? "#ffffff" : "#ffe066";
        mctx.fillRect(n.gx - 1, n.gy - 1, 3, 3);
      }
      mctx.strokeStyle = "#ffffff";
      mctx.lineWidth = 1;
      const vw = W / c.z / T;
      const vh = H / c.z / T;
      mctx.strokeRect(Math.round(c.x / T - vw / 2) + 0.5, Math.round(c.y / T - vh / 2) + 0.5, Math.round(vw), Math.round(vh));
    };
    raf = requestAnimationFrame(draw);

    // Drag to move, pinch or wheel to zoom, tap to choose a building.
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    const toWorld = (sx: number, sy: number) => {
      const c = cam.current;
      return [(sx - canvas.width / 2) / c.z + c.x, (sy - canvas.height / 2) / c.z + c.y];
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 6) {
          glide.current = null;
          cam.current.x -= dx / cam.current.z;
          cam.current.y -= dy / cam.current.z;
        }
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) cam.current.z = Math.max(0.25, Math.min(4, cam.current.z * (d / pinch)));
        pinch = d;
      }
    };
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId);
      if (!had || pts.size > 0 || moved > 6) return;
      const r = canvas.getBoundingClientRect();
      const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
      // An envelope is easier to hit than the building under it.
      let hit: MapNote | null = null;
      let best = 14;
      for (const n of live.current.notes) {
        const ex = n.gx * T + T / 2;
        const ey = n.gy * T + T - 2 - roofAt(n.gx, n.gy) - 17;
        const d = Math.hypot(wx - ex, wy - ey);
        if (d < best) {
          best = d;
          hit = n;
        }
      }
      if (hit) return live.current.onTap(hit.gx, hit.gy);
      const gx = Math.floor(wx / T);
      const gy = Math.floor(wy / T);
      if (gx >= 0 && gy >= 0 && gx < MAP_W && gy < MAP_H) live.current.onTap(gx, gy);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
      const c = cam.current;
      const z = Math.max(0.25, Math.min(4, c.z * (e.deltaY < 0 ? 1.12 : 0.89)));
      // Keep the block under the cursor where it is.
      c.x = wx - (e.clientX - r.left - canvas.width / 2) / z;
      c.y = wy - (e.clientY - r.top - canvas.height / 2) / z;
      c.z = z;
    };
    const miniTap = (e: PointerEvent) => {
      const r = mini.getBoundingClientRect();
      glide.current = { x: ((e.clientX - r.left) / r.width) * WORLD_W, y: ((e.clientY - r.top) / r.height) * WORLD_H };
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

export default CityMap;
