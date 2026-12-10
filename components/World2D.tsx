"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { MAP_H, MAP_W } from "@/lib/nycmap";
import { supabase } from "@/lib/supabase";
import { cell, type CityMapHandle, hash, heightAt, type MapNote, MIDTOWN, paintMini } from "./CityMap";

// A walkable New York. One engine, two skins:
//   "rpg"     bright handheld-RPG overworld
//   "streets" night streets seen from directly above
type Props = {
  theme: "rpg" | "streets";
  notes: MapNote[];
  mine: Set<string>;
  opened: Set<string>;
  pin: [number, number] | null;
  onTap: (gx: number, gy: number) => void;
};

const T = 16;
type Kind = "water" | "park" | "road" | "building";
function kind(gx: number, gy: number): Kind {
  const ch = cell(gx, gy);
  if (ch === ".") return "water";
  if (ch === ch.toLowerCase()) return "park";
  if (gx % 3 === 0 || gy % 3 === 0) return "road";
  return "building";
}
const walkable = (x: number, y: number) => kind(Math.floor(x / T), Math.floor(y / T)) !== "building";

const ROOF: Record<string, string> = { M: "#e2574c", K: "#3f8fd8", Q: "#e8963f", X: "#a86ad8", S: "#2fae8a" };
const TOP: Record<string, string[]> = {
  M: ["#4a3f5c", "#56486a", "#3f3a58"],
  K: ["#3f4f5c", "#465866", "#384652"],
  Q: ["#5c4a3f", "#66523f", "#52423a"],
  X: ["#5c3f4f", "#664658", "#523846"],
  S: ["#3f5c52", "#46665a", "#385248"],
};
const SHIRTS = ["#ff5a5a", "#3f8fd8", "#ffd21f", "#2fae8a", "#ff7ab8", "#a86ad8", "#ff9a3c", "#e8e8f0"];
const BIRD = [
  ["...DD.....", "..DDD.....", ".BBBBBBE..", "BBBBBBBBOO", ".BBBBBB...", "..W......."],
  ["..........", "..........", ".BBBBBBE..", "BDDDBBBBOO", ".DDDBBB...", "..DW......"],
];
const BIRD_COLORS: Record<string, string> = { B: "#e4e4f2", D: "#8585a0", O: "#ff9a3c", E: "#10101c", W: "#fff7c2" };

type Flight = { from: [number, number]; to: [number, number]; start: number; ms: number; done: () => void };
type Walker = { x: number; y: number; tx: number; ty: number; c: number; seen: number; moving: boolean };

const World2D = forwardRef<CityMapHandle, Props>(function World2D(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const flights = useRef<Flight[]>([]);
  const me = useRef({ x: 0, y: 0, face: 1, moving: false, target: null as null | { x: number; y: number } });

  useEffect(() => {
    live.current = props;
  });

  useImperativeHandle(ref, () => ({
    fly: (from, to, ms) =>
      new Promise<void>((done) => {
        flights.current.push({ from, to, start: performance.now(), ms, done });
      }),
    focus: () => {},
    zoomBy: () => {},
    me: () => [Math.floor(me.current.x / T), Math.floor(me.current.y / T)],
  }));

  useEffect(() => {
    const canvas = canvasRef.current!;
    const g = canvas.getContext("2d")!;
    const mini = miniRef.current!;
    const mg = mini.getContext("2d")!;
    const miniBase = paintMini();
    const rpg = live.current.theme === "rpg";

    // Start on a street near Midtown.
    {
      let best = [MIDTOWN[0], MIDTOWN[1] + 6];
      let bd = 1e9;
      for (let y = MIDTOWN[1] - 4; y < MIDTOWN[1] + 12; y++)
        for (let x = MIDTOWN[0] - 6; x < MIDTOWN[0] + 8; x++)
          if (kind(x, y) === "road") {
            const d = (x - MIDTOWN[0] - 1) ** 2 + (y - MIDTOWN[1] - 5) ** 2;
            if (d < bd) {
              bd = d;
              best = [x, y];
            }
          }
      me.current.x = best[0] * T + 8;
      me.current.y = best[1] * T + 10;
    }

    let zoom = 3;
    const resize = () => {
      zoom = canvas.clientWidth < 700 ? 2 : 3;
      canvas.width = Math.ceil(canvas.clientWidth / zoom);
      canvas.height = Math.ceil(canvas.clientHeight / zoom);
    };
    resize();
    window.addEventListener("resize", resize);

    // Everyone else walking around, over Supabase Realtime broadcast.
    const myId = Math.random().toString(36).slice(2, 10);
    const myColor = hash(myId.charCodeAt(0) * 31 + myId.charCodeAt(1), myId.charCodeAt(2)) % SHIRTS.length;
    const others = new Map<string, Walker>();
    const channel = supabase
      .channel("walkers-" + live.current.theme, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "pos" }, ({ payload }) => {
        const p = payload as { id: string; x: number; y: number; c: number; m: boolean };
        const o = others.get(p.id);
        if (o) Object.assign(o, { tx: p.x, ty: p.y, seen: performance.now(), moving: p.m });
        else others.set(p.id, { x: p.x, y: p.y, tx: p.x, ty: p.y, c: p.c, seen: performance.now(), moving: p.m });
      })
      .subscribe();
    let lastSent = 0;
    let sentX = 0;
    let sentY = 0;

    const keys = new Set<string>();
    const kd = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        keys.add(k);
        me.current.target = null;
        e.preventDefault();
      }
      if (k === " " || k === "enter") {
        e.preventDefault();
        live.current.onTap(Math.floor(me.current.x / T), Math.floor(me.current.y / T));
      }
    };
    const ku = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);

    const cars = Array.from({ length: 140 }, (_, i) => {
      const h = hash(i, 91);
      return { line: (h % 42) * 3, pos: (h >>> 6) % (MAP_W * T), v: (0.6 + ((h >>> 9) % 10) / 12) * (i % 2 ? 1 : -1), horiz: i % 3 !== 0, c: ["#e2574c", "#ffd21f", "#3f8fd8", "#e8e8f0", "#2fae8a", "#ffd21f"][h % 6] };
    });

    const person = (x: number, y: number, shirt: string, face: number, moving: boolean, now: number, boat: boolean, isMe: boolean) => {
      x = Math.round(x);
      y = Math.round(y);
      if (boat) {
        g.fillStyle = "#7a4a2a";
        g.fillRect(x - 8, y + 1, 16, 4);
        g.fillStyle = "#5a3418";
        g.fillRect(x - 6, y + 5, 12, 2);
        g.fillStyle = "rgba(255,255,255,0.5)";
        g.fillRect(x - 10, y + 6 + (Math.floor(now / 300) % 2), 4, 1);
        g.fillRect(x + 7, y + 6 + (Math.floor(now / 300 + 1) % 2), 4, 1);
      }
      if (rpg) {
        const step = moving ? Math.floor(now / 160) % 2 : 0;
        if (!boat) {
          g.fillStyle = "rgba(0,0,0,0.25)";
          g.fillRect(x - 4, y + 2, 8, 2);
          g.fillStyle = "#2a3a8a";
          g.fillRect(x - 3 + step, y - 1, 2, 3);
          g.fillRect(x + 1 - step, y - 1, 2, 3);
        }
        g.fillStyle = shirt;
        g.fillRect(x - 4, y - 6, 8, 5);
        g.fillStyle = "#ffd0a8";
        g.fillRect(x - 3, y - 10, 6, 4);
        g.fillStyle = "#3a2a22";
        g.fillRect(x - 4, y - 13, 8, 4);
        g.fillStyle = "#10101c";
        g.fillRect(face > 0 ? x + 1 : x - 2, y - 9, 1, 1);
      } else {
        g.fillStyle = "rgba(0,0,0,0.4)";
        g.fillRect(x - 3, y - 1, 7, 4);
        g.fillStyle = shirt;
        g.fillRect(x - 3, y - 4, 6, 4);
        g.fillStyle = "#ffd0a8";
        g.fillRect(x - 1, y - 5, 3, 3);
      }
      if (isMe) {
        const bob = Math.floor(now / 250) % 2;
        g.fillStyle = "#7bd651";
        g.fillRect(x - 2, y - (rpg ? 20 : 12) + bob, 5, 2);
        g.fillRect(x - 1, y - (rpg ? 18 : 10) + bob, 3, 1);
        g.fillRect(x, y - (rpg ? 17 : 9) + bob, 1, 1);
      }
    };

    let raf = 0;
    let prev = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(50, now - prev);
      if (dt < 28) return;
      prev = now;
      const tick = Math.floor(now / 100);
      const p = me.current;
      const { notes, mine, opened, pin } = live.current;

      // Move.
      let vx = (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
      let vy = (keys.has("arrowdown") || keys.has("s") ? 1 : 0) - (keys.has("arrowup") || keys.has("w") ? 1 : 0);
      if (!vx && !vy && p.target) {
        const dx = p.target.x - p.x;
        const dy = p.target.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 3) p.target = null;
        else {
          vx = dx / d;
          vy = dy / d;
        }
      }
      const len = Math.hypot(vx, vy);
      p.moving = len > 0;
      if (len > 0) {
        const sp = (0.095 * dt) / len;
        const nx = p.x + vx * sp;
        const ny = p.y + vy * sp;
        let moved = false;
        if (walkable(nx, p.y) && nx > 4 && nx < MAP_W * T - 4) {
          p.x = nx;
          moved = true;
        }
        if (walkable(p.x, ny) && ny > 4 && ny < MAP_H * T - 4) {
          p.y = ny;
          moved = true;
        }
        if (!moved) p.target = null;
        if (Math.abs(vx) > 0.2) p.face = vx > 0 ? 1 : -1;
      }
      if (now - lastSent > (p.moving ? 140 : 2500) && (p.moving || now - lastSent > 2500 || sentX !== p.x || sentY !== p.y)) {
        lastSent = now;
        sentX = p.x;
        sentY = p.y;
        channel.send({ type: "broadcast", event: "pos", payload: { id: myId, x: Math.round(p.x), y: Math.round(p.y), c: myColor, m: p.moving } });
      }

      const W = canvas.width;
      const H = canvas.height;
      const camX = Math.round(p.x - W / 2);
      const camY = Math.round(p.y - H * 0.42);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = rpg ? "#4aa8f0" : "#0a1030";
      g.fillRect(0, 0, W, H);
      g.setTransform(1, 0, 0, 1, -camX, -camY);
      const x0 = Math.floor(camX / T) - 1;
      const x1 = Math.ceil((camX + W) / T) + 1;
      const y0 = Math.floor(camY / T) - 1;
      const y1 = Math.ceil((camY + H) / T) + 6;

      // Ground.
      for (let gy = y0; gy <= y1; gy++)
        for (let gx = x0; gx <= x1; gx++) {
          const k = kind(gx, gy);
          const h = hash(gx, gy);
          const sx = gx * T;
          const sy = gy * T;
          if (k === "water") {
            if (rpg) {
              if ((h + (tick >> 3)) % 6 === 0) {
                g.fillStyle = "#b8e4ff";
                g.fillRect(sx + (h % 9), sy + ((h >>> 4) % 12), 5, 1);
              }
            } else if ((h + (tick >> 3)) % 5 === 0) {
              g.fillStyle = h % 3 ? "#1b2a66" : "#ffd76a55";
              g.fillRect(sx + (h % 9), sy + ((h >>> 4) % 12), 4, 1);
            }
            continue;
          }
          if (rpg) {
            if (k === "road") {
              g.fillStyle = (gx + gy) % 2 ? "#e8cf96" : "#e0c488";
              g.fillRect(sx, sy, T, T);
              if (h % 7 === 0) {
                g.fillStyle = "#cdb078";
                g.fillRect(sx + 4 + (h % 6), sy + 6, 2, 1);
              }
            } else {
              g.fillStyle = k === "park" ? ((gx + gy) % 2 ? "#58b84a" : "#52b044") : (gx + gy) % 2 ? "#6fcf5a" : "#67c653";
              g.fillRect(sx, sy, T, T);
              if (h % 4 === 0) {
                g.fillStyle = "#4fae44";
                g.fillRect(sx + 3, sy + 9, 1, 2);
                g.fillRect(sx + 5, sy + 8, 1, 3);
              }
              if (k === "park" && h % 5 === 1) {
                const up = Math.floor(now / 400 + gx) % 2;
                g.fillStyle = h % 2 ? "#ff7ab8" : "#ffe066";
                g.fillRect(sx + 10, sy + 4 - up, 2, 2);
              }
            }
            if (cell(gx, gy + 1) === ".") {
              g.fillStyle = "#d8c088";
              g.fillRect(sx, sy + T - 2, T, 2);
              g.fillStyle = "#b8e4ff";
              g.fillRect(sx, sy + T, T, 1);
            }
          } else {
            if (k === "road") {
              g.fillStyle = "#22242e";
              g.fillRect(sx, sy, T, T);
              g.fillStyle = "#ffd21f";
              const ix = gx % 3 === 0;
              const iy = gy % 3 === 0;
              if (ix && !iy) g.fillRect(sx + 7, sy + 2, 1, 5), g.fillRect(sx + 7, sy + 10, 1, 5);
              if (iy && !ix) g.fillRect(sx + 2, sy + 7, 5, 1), g.fillRect(sx + 10, sy + 7, 5, 1);
              if (ix && iy) {
                g.fillStyle = "rgba(255,214,120,0.10)";
                g.fillRect(sx - 6, sy - 6, 28, 28);
                g.fillStyle = "rgba(255,214,120,0.16)";
                g.fillRect(sx, sy, T, T);
                g.fillStyle = "#ffe9a0";
                g.fillRect(sx + 1, sy + 1, 2, 2);
              }
            } else if (k === "park") {
              g.fillStyle = h % 2 ? "#143a24" : "#123420";
              g.fillRect(sx, sy, T, T);
              if (h % 3) {
                g.fillStyle = "#0c2416";
                g.fillRect(sx + 4, sy + 5, 9, 9);
                g.fillStyle = "#1f6a2c";
                g.fillRect(sx + 3, sy + 3, 9, 9);
                g.fillStyle = "#2f8a3a";
                g.fillRect(sx + 4, sy + 4, 4, 4);
              }
            } else {
              const ch = cell(gx, gy);
              g.fillStyle = "#30323e";
              g.fillRect(sx, sy, T, T);
              g.fillStyle = "rgba(0,0,0,0.45)";
              g.fillRect(sx + 3, sy + 3, T - 2, T - 2);
              g.fillStyle = TOP[ch][h % 3];
              g.fillRect(sx + 1, sy + 1, T - 3, T - 3);
              g.fillStyle = "rgba(255,255,255,0.14)";
              g.fillRect(sx + 1, sy + 1, T - 3, 1);
              g.fillStyle = "#8a8f9a";
              g.fillRect(sx + 3 + (h % 6), sy + 4 + ((h >>> 4) % 5), 4, 3);
              if (heightAt(gx, gy) > 24) {
                g.fillStyle = "#6fb4e8";
                g.fillRect(sx + 3, sy + 3, T - 7, T - 7);
                g.fillStyle = Math.floor(now / 600 + h) % 2 ? "#ff3030" : "#5a1010";
                g.fillRect(sx + 7, sy + 7, 2, 2);
              }
              if (h % 4 === 0) {
                const on = Math.floor(now / (300 + (h % 400))) % 6 !== 0;
                g.fillStyle = on ? (h % 8 ? "#ff3df0" : "#00f0ff") : "#3a2a4a";
                g.fillRect(sx + 2, sy + T - 3, 9, 2);
              }
            }
          }
        }

      // Traffic on the night streets.
      if (!rpg)
        for (const c of cars) {
          c.pos = (c.pos + c.v * (dt / 16) + MAP_W * T) % (MAP_W * T);
          const cx = c.horiz ? c.pos : c.line * T + (c.v > 0 ? 9 : 2);
          const cy = c.horiz ? c.line * T + (c.v > 0 ? 2 : 9) : c.pos;
          if (cx < camX - 20 || cx > camX + W + 20 || cy < camY - 20 || cy > camY + H + 20) continue;
          if (kind(Math.floor(cx / T), Math.floor(cy / T)) !== "road") continue;
          const w = c.horiz ? 9 : 5;
          const hh = c.horiz ? 5 : 9;
          g.fillStyle = "rgba(255,240,180,0.2)";
          if (c.horiz) g.fillRect(c.v > 0 ? cx + 9 : cx - 12, cy - 1, 12, 7);
          else g.fillRect(cx - 1, c.v > 0 ? cy + 9 : cy - 12, 7, 12);
          g.fillStyle = c.c;
          g.fillRect(Math.round(cx), Math.round(cy), w, hh);
          g.fillStyle = "#10101c";
          g.fillRect(Math.round(cx) + (c.horiz ? 2 : 1), Math.round(cy) + (c.horiz ? 1 : 2), c.horiz ? 5 : 3, c.horiz ? 3 : 5);
        }

      // Things that stand up, back row first: houses, trees, notes, people.
      const people: [number, number, string, number, boolean, boolean][] = [[p.x, p.y, SHIRTS[myColor], p.face, p.moving, true]];
      others.forEach((o, id) => {
        if (now - o.seen > 7000) return void others.delete(id);
        const fx = o.tx > o.x + 0.5 ? 1 : o.tx < o.x - 0.5 ? -1 : 1;
        o.x += (o.tx - o.x) * 0.25;
        o.y += (o.ty - o.y) * 0.25;
        people.push([o.x, o.y, SHIRTS[o.c % SHIRTS.length], fx, o.moving, false]);
      });
      let nearNote = false;
      for (let gy = y0; gy <= y1; gy++) {
        if (rpg)
          for (let gx = x0; gx <= x1; gx++) {
            const k = kind(gx, gy);
            const h = hash(gx, gy);
            const sx = gx * T;
            const sy = gy * T;
            if (k === "park" && h % 3 !== 1) {
              g.fillStyle = "#1f6a2c";
              g.fillRect(sx + 2, sy - 4, 12, 10);
              g.fillRect(sx + 4, sy - 6, 8, 14);
              g.fillStyle = "#3fae4c";
              g.fillRect(sx + 4, sy - 5, 7, 6);
              g.fillStyle = "#8ae070";
              g.fillRect(sx + 5, sy - 4, 2, 2);
              g.fillStyle = "#6a4426";
              g.fillRect(sx + 7, sy + 8, 2, 4);
            } else if (k === "building") {
              const ch = cell(gx, gy);
              const floors = Math.max(1, Math.min(7, Math.round(heightAt(gx, gy) / 9)));
              const wallH = floors * 7 + 2;
              const base = sy + T - 1;
              const top = base - wallH;
              g.fillStyle = "#3a2a22";
              g.fillRect(sx, top - 1, T, wallH + 2);
              g.fillStyle = floors > 3 ? ["#dfe8f5", "#e8e0f0", "#f0e8d8"][h % 3] : "#fff1d6";
              g.fillRect(sx + 1, top, T - 2, wallH);
              for (let f = 0; f < floors; f++) {
                const wy = top + 2 + f * 7;
                g.fillStyle = (h + f + Math.floor(now / 2000)) % 5 === 0 ? "#ffe9a0" : "#7ad0ff";
                if (f < floors - 1 || floors > 1) {
                  g.fillRect(sx + 3, wy, 3, 3);
                  g.fillRect(sx + 10, wy, 3, 3);
                }
              }
              g.fillStyle = "#7a4a2a";
              g.fillRect(sx + 6, base - 6, 4, 6);
              const roof = ROOF[ch];
              g.fillStyle = roof;
              g.fillRect(sx - 1, top - 6, T + 2, 6);
              g.fillStyle = "rgba(255,255,255,0.35)";
              g.fillRect(sx, top - 6, T, 1);
              g.fillStyle = "rgba(0,0,0,0.25)";
              g.fillRect(sx - 1, top - 2, T + 2, 2);
            }
          }
        // Notes on this row.
        for (const n of notes) {
          if (n.gy !== gy || n.gx < x0 || n.gx > x1) continue;
          const isMine = mine.has(n.id);
          const read = opened.has(n.id) && !isMine;
          const cx = n.gx * T + 8;
          const by = n.gy * T + 14;
          const bob = Math.round(Math.sin(now / 300 + (hash(n.gx, n.gy) % 9)) * 2);
          if (Math.hypot(cx - p.x, by - p.y) < T * 2.2) nearNote = true;
          if (rpg) {
            g.fillStyle = "#3a2a22";
            g.fillRect(cx - 1, by - 8, 2, 8);
            g.fillStyle = isMine ? "#ff7ab8" : read ? "#8a8fa8" : "#3f6fd8";
            g.fillRect(cx - 4, by - 14, 8, 7);
            g.fillStyle = "#fff7c2";
            g.fillRect(cx - 2, by - 12, 4, 2);
            if (!read) {
              g.fillStyle = "#ff5a5a";
              g.fillRect(cx + 4, by - 16, 1, 5);
              g.fillRect(cx + 5, by - 16, 2, 2);
            }
          } else {
            const glow = isMine ? "255,122,184" : read ? "140,140,170" : "255,224,102";
            g.fillStyle = `rgba(${glow},${tick % 8 < 4 ? 0.3 : 0.16})`;
            g.fillRect(cx - 9, by - 15, 18, 16);
          }
          if (!read || !rpg) {
            const ey = by - (rpg ? 26 : 12) + bob;
            g.fillStyle = "#10101c";
            g.fillRect(cx - 5, ey, 10, 7);
            g.fillStyle = isMine ? "#ffd0e6" : read ? "#9a9ab0" : "#fff7c2";
            g.fillRect(cx - 4, ey + 1, 8, 5);
            g.fillStyle = isMine ? "#ff7ab8" : "#ff5a5a";
            g.fillRect(cx - 1, ey + 3, 2, 2);
          }
        }
        for (const [px, py, shirt, face, moving, isMe] of people)
          if (Math.floor(py / T) === gy) person(px, py, shirt, face, moving, now, kind(Math.floor(px / T), Math.floor(py / T)) === "water", isMe);
      }

      if (nearNote) {
        const bx = Math.round(p.x) + 6;
        const by = Math.round(p.y) - (rpg ? 28 : 18);
        g.fillStyle = "#10101c";
        g.fillRect(bx - 1, by - 1, 9, 11);
        g.fillStyle = "#ffffff";
        g.fillRect(bx, by, 7, 9);
        g.fillStyle = "#ff5a5a";
        g.fillRect(bx + 3, by + 1, 1, 4);
        g.fillRect(bx + 3, by + 6, 1, 1);
      }
      if (pin) {
        const bob = tick % 6 < 3 ? 0 : 2;
        const px = pin[0] * T + 8;
        const py = pin[1] * T - 12 - bob;
        g.fillStyle = "#10101c";
        g.fillRect(px - 5, py - 9, 10, 9);
        g.fillRect(px - 2, py, 4, 3);
        g.fillStyle = "#ff7ab8";
        g.fillRect(px - 4, py - 8, 8, 7);
        g.fillRect(px - 1, py - 1, 2, 3);
      }

      flights.current = flights.current.filter((f) => {
        const t = Math.min(1, (now - f.start) / f.ms);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const x = (f.from[0] + (f.to[0] - f.from[0]) * e) * T + 8;
        const gy = (f.from[1] + (f.to[1] - f.from[1]) * e) * T + 8;
        const y = gy - Math.sin(Math.PI * t) * 60 - 18;
        const fr = BIRD[Math.floor(now / 140) % 2];
        const left = f.to[0] < f.from[0];
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.fillRect(Math.round(x) - 7, Math.round(gy), 14, 3);
        for (let r = 0; r < fr.length; r++)
          for (let k = 0; k < 10; k++) {
            const ch = fr[r][left ? 9 - k : k];
            if (ch === ".") continue;
            g.fillStyle = BIRD_COLORS[ch];
            g.fillRect(Math.round(x) - 10 + k * 2, Math.round(y) - 6 + r * 2, 2, 2);
          }
        if (t >= 1) {
          f.done();
          return false;
        }
        return true;
      });

      // Weather, in screen space.
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!rpg) {
        g.fillStyle = "rgba(180,200,255,0.3)";
        for (let i = 0; i < 70; i++) {
          const h = hash(i, 7);
          g.fillRect((h % W) - ((now * 0.05) % 10), ((h >>> 8) + now * 0.25) % H, 1, 3);
        }
      }

      mg.imageSmoothingEnabled = false;
      mg.drawImage(miniBase, 0, 0);
      for (const n of notes) {
        mg.fillStyle = mine.has(n.id) ? "#ff7ab8" : opened.has(n.id) ? "#c9a24a" : "#ffe066";
        mg.fillRect(n.gx - 1, n.gy - 1, 3, 3);
      }
      others.forEach((o) => {
        mg.fillStyle = "#ffffff";
        mg.fillRect(Math.floor(o.x / T) - 1, Math.floor(o.y / T) - 1, 3, 3);
      });
      mg.fillStyle = tick % 6 < 3 ? "#7bd651" : "#ffffff";
      mg.fillRect(Math.floor(p.x / T) - 2, Math.floor(p.y / T) - 2, 5, 5);
    };
    raf = requestAnimationFrame(frame);

    // Tap somewhere to walk there. Tap yourself to leave or read a note.
    const up = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const wxp = (e.clientX - r.left) / zoom + Math.round(me.current.x - canvas.width / 2);
      const wyp = (e.clientY - r.top) / zoom + Math.round(me.current.y - canvas.height * 0.42);
      if (Math.hypot(wxp - me.current.x, wyp - me.current.y + 6) < 12) {
        live.current.onTap(Math.floor(me.current.x / T), Math.floor(me.current.y / T));
        return;
      }
      me.current.target = { x: wxp, y: wyp };
    };
    const miniTap = (e: PointerEvent) => {
      // Fast travel: hop to the nearest street or park to where you tapped.
      const r = mini.getBoundingClientRect();
      const tx = Math.floor(((e.clientX - r.left) / r.width) * MAP_W);
      const ty = Math.floor(((e.clientY - r.top) / r.height) * MAP_H);
      for (let rad = 0; rad < 6; rad++)
        for (let y = ty - rad; y <= ty + rad; y++)
          for (let x = tx - rad; x <= tx + rad; x++)
            if (kind(x, y) === "road" || kind(x, y) === "park") {
              me.current.x = x * T + 8;
              me.current.y = y * T + 10;
              me.current.target = null;
              return;
            }
    };
    canvas.addEventListener("pointerup", up);
    mini.addEventListener("pointerdown", miniTap);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      canvas.removeEventListener("pointerup", up);
      mini.removeEventListener("pointerdown", miniTap);
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ imageRendering: "pixelated", touchAction: "none" }} />
      <canvas
        ref={miniRef}
        width={MAP_W}
        height={MAP_H}
        aria-label="Minimap of New York. Tap to travel there."
        className="absolute right-3 top-[92px] h-[88px] w-[88px] cursor-pointer border-4 border-white shadow-[4px_4px_0_#000] sm:top-auto sm:bottom-4 sm:right-4 sm:h-[168px] sm:w-[168px]"
        style={{ imageRendering: "pixelated", touchAction: "none" }}
      />
    </>
  );
});

export default World2D;
