"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { MAP_H, MAP_ROWS, MAP_W } from "@/lib/nycmap";

export type MapNote = { id: string; gx: number; gy: number; starter: boolean };
export type CityMapHandle = {
  /** Fly a pigeon between two map cells. Resolves when it lands. */
  fly: (from: [number, number], to: [number, number], ms: number) => Promise<void>;
};
type Props = {
  notes: MapNote[];
  mine: Set<string>;
  opened: Set<string>;
  pin: [number, number] | null;
  onTap: (gx: number, gy: number) => void;
};

const SC = 4; // canvas pixels per map cell
const PALETTE: Record<string, string[]> = {
  M: ["#6a4fb0", "#5b429c", "#7459bd"],
  K: ["#2f7fa3", "#286f90", "#3a8cb1"],
  Q: ["#b8703f", "#a46236", "#c57d4a"],
  X: ["#b0486a", "#9c3e5d", "#bd5577"],
  S: ["#3f9c7a", "#36896b", "#4aa987"],
};
const PARK = ["#7bd651", "#6cc445", "#8ce063"];
const WATER = "#0b1230";

// Two flap frames, facing right. B body, D wing, O beak, E eye, W the note it carries.
const PIGEON = [
  ["...DD.....", "..DDD.....", ".BBBBBBE..", "BBBBBBBBOO", ".BBBBBB...", "..W......."],
  ["..........", "..........", ".BBBBBBE..", "BDDDBBBBOO", ".DDDBBB...", "..DW......"],
];
const PIGEON_COLORS: Record<string, string> = { B: "#d7d7e6", D: "#8585a0", O: "#ff9a3c", E: "#10101c", W: "#fff7c2" };

const hash = (x: number, y: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
const cell = (x: number, y: number) => (y < 0 || y >= MAP_H || x < 0 || x >= MAP_W ? "." : MAP_ROWS[y][x]);

type Flight = { from: [number, number]; to: [number, number]; start: number; ms: number; done: () => void };

const CityMap = forwardRef<CityMapHandle, Props>(function CityMap(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const flights = useRef<Flight[]>([]);

  useEffect(() => {
    live.current = props;
  });

  useImperativeHandle(ref, () => ({
    fly: (from, to, ms) =>
      new Promise<void>((done) => {
        flights.current.push({ from, to, start: performance.now(), ms, done });
      }),
  }));

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;

    // The city itself never changes, so paint it once.
    const base = document.createElement("canvas");
    base.width = MAP_W * SC;
    base.height = MAP_H * SC;
    const b = base.getContext("2d")!;
    b.fillStyle = WATER;
    b.fillRect(0, 0, base.width, base.height);
    const windows: [number, number, number][] = [];
    const waves: [number, number, number][] = [];
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const ch = cell(x, y);
        const h = hash(x, y);
        if (ch === ".") {
          if (h % 9 === 0) waves.push([x, y, h]);
          // Lighter water hugging the shore.
          if (cell(x, y - 1) !== "." || cell(x - 1, y) !== "." || cell(x + 1, y) !== "." || cell(x, y + 1) !== ".") {
            b.fillStyle = "#14204a";
            b.fillRect(x * SC, y * SC, SC, SC);
          }
          continue;
        }
        const park = ch === ch.toLowerCase();
        const tones = park ? PARK : PALETTE[ch];
        b.fillStyle = tones[h % 3];
        b.fillRect(x * SC, y * SC, SC, SC);
        if (cell(x, y + 1) === ".") {
          b.fillStyle = "rgba(0,0,0,0.45)";
          b.fillRect(x * SC, y * SC + SC - 1, SC, 1);
        }
        if (cell(x, y - 1) === ".") {
          b.fillStyle = "rgba(255,255,255,0.28)";
          b.fillRect(x * SC, y * SC, SC, 1);
        }
        if (!park && h % 5 === 0) windows.push([x, y, h]);
      }
    }

    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 80) return; // about 12 frames a second, like an old handheld
      last = now;
      const tick = Math.floor(now / 80);
      const { notes, mine, opened, pin } = live.current;
      ctx.drawImage(base, 0, 0);

      for (const [x, y, h] of waves) {
        const phase = (h + (tick >> 3)) % 6;
        if (phase === 0) {
          ctx.fillStyle = "#2b4aa0";
          ctx.fillRect(x * SC, y * SC + 1, 2, 1);
        } else if (phase === 1) {
          ctx.fillStyle = "#1b2a5e";
          ctx.fillRect(x * SC + 1, y * SC + 1, 2, 1);
        }
      }
      // Ordinary apartment windows, flickering.
      ctx.fillStyle = "rgba(255,215,106,0.55)";
      for (const [x, y, h] of windows) {
        if ((h + (tick >> 2)) % 11 < 7) ctx.fillRect(x * SC + (h % 3), y * SC + ((h >> 3) % 3), 1, 1);
      }
      // Every note is a lit window.
      for (const n of notes) {
        const x = n.gx * SC;
        const y = n.gy * SC;
        const isMine = mine.has(n.id);
        const read = opened.has(n.id);
        const pulse = (tick + (hash(n.gx, n.gy) % 8)) % 8 < 4;
        if (!read || isMine) {
          ctx.fillStyle = isMine ? "rgba(255,122,184,0.28)" : "rgba(255,224,102,0.26)";
          const r = pulse ? 2 : 1;
          ctx.fillRect(x - SC * r, y - SC * r, SC * (2 * r + 1), SC * (2 * r + 1));
        }
        ctx.fillStyle = isMine ? "#ff7ab8" : read ? "#c9a24a" : "#ffe066";
        ctx.fillRect(x - 1, y - 1, SC + 2, SC + 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + 1, y + 1, 2, 2);
      }
      if (pin) {
        const bob = tick % 6 < 3 ? 0 : 2;
        const px = pin[0] * SC + SC / 2;
        const py = pin[1] * SC - 4 - bob;
        ctx.fillStyle = "#10101c";
        ctx.fillRect(px - 8, py - 15, 16, 12);
        ctx.fillRect(px - 4, py - 3, 8, 3);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(px - 6, py - 13, 12, 8);
        ctx.fillRect(px - 2, py - 5, 4, 3);
        ctx.fillStyle = "#ff7ab8";
        ctx.fillRect(px - 2, py - 11, 4, 4);
      }
      // Pigeons in flight.
      flights.current = flights.current.filter((f) => {
        const t = Math.min(1, (now - f.start) / f.ms);
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const x = (f.from[0] + (f.to[0] - f.from[0]) * ease) * SC;
        const y = (f.from[1] + (f.to[1] - f.from[1]) * ease) * SC - Math.sin(Math.PI * t) * 46;
        const frame = PIGEON[(tick >> 1) % 2];
        const left = f.to[0] < f.from[0];
        const P = 3;
        // Shadow on the ground below.
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(x - 9, y + Math.sin(Math.PI * t) * 46 + 4, 18, 3);
        for (let r = 0; r < frame.length; r++) {
          for (let c = 0; c < 10; c++) {
            const ch = frame[r][left ? 9 - c : c];
            if (ch === ".") continue;
            ctx.fillStyle = PIGEON_COLORS[ch];
            ctx.fillRect(Math.round(x) - 15 + c * P, Math.round(y) - 12 + r * P, P, P);
          }
        }
        if (t >= 1) {
          f.done();
          return false;
        }
        return true;
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="relative w-full select-none">
      <canvas
        ref={canvasRef}
        width={MAP_W * SC}
        height={MAP_H * SC}
        className="block w-full cursor-crosshair"
        style={{ imageRendering: "pixelated", touchAction: "manipulation" }}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const gx = Math.floor(((e.clientX - r.left) / r.width) * MAP_W);
          const gy = Math.floor(((e.clientY - r.top) / r.height) * MAP_H);
          props.onTap(gx, gy);
        }}
      />
      {(
        [
          ["THE BRONX", 78, 5],
          ["MANHATTAN", 22, 30],
          ["QUEENS", 80, 58],
          ["BROOKLYN", 46, 80],
          ["STATEN ISLAND", 8, 62],
        ] as [string, number, number][]
      ).map(([name, x, y]) => (
        <span
          key={name}
          className="px pointer-events-none absolute text-[7px] tracking-widest text-white/45 sm:text-[9px]"
          style={{ left: `${x}%`, top: `${y}%` }}
        >
          {name}
        </span>
      ))}
    </div>
  );
});

export default CityMap;
