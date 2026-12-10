"use client";

import { useEffect, useRef } from "react";

// Art style gallery: the same little city scene drawn eleven ways, so we can pick a direction.

const W = 200;
const H = 150;
const hash = (x: number, y: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

type Pal = {
  sky: [string, string];
  ground: string;
  street: string;
  faces: string[];
  winLit: string[];
  winDark: string;
  beam: string;
  snow: string;
  snowN: number;
  outline?: string;
  whiteRoof?: boolean;
  sun?: boolean;
};
const PALS: Record<string, Pal> = {
  midnight: { sky: ["#070a1e", "#141a44"], ground: "#141833", street: "#232846", faces: ["#6a5a9c", "#3f6ea8", "#9a5244", "#2f8f9f", "#7a6ac0", "#b08050"], winLit: ["#ffd76a", "#fff3b0"], winDark: "#0d1030", beam: "255,214,90", snow: "#ffffff", snowN: 40 },
  golden: { sky: ["#ffb38a", "#ffe9c9"], ground: "#e9c9a2", street: "#d8b48c", faces: ["#f29e8e", "#f7c59f", "#9ad1d4", "#c3a6e0", "#f6e7a1", "#8fd3a8"], winLit: ["#5a7aa8", "#7a9ac8"], winDark: "#46618c", beam: "255,255,255", snow: "#ffffff", snowN: 0 },
  snow: { sky: ["#8fa6cf", "#c4d3ee"], ground: "#e8f0ff", street: "#c9d6f0", faces: ["#8a5a50", "#6a7a9a", "#9a6a5a", "#5a7a8a", "#7a6a8a"], winLit: ["#ffd76a", "#ffe9a0"], winDark: "#3a4460", beam: "255,224,102", snow: "#ffffff", snowN: 160, whiteRoof: true },
  synth: { sky: ["#14042e", "#ff3d9a"], ground: "#1a0633", street: "#ff3df0", faces: ["#2a0f52", "#3a1466", "#22104a", "#30125c"], winLit: ["#00f0ff", "#ff3df0"], winDark: "#12021f", beam: "0,240,255", snow: "#ff9ae0", snowN: 0, sun: true },
  blueprint: { sky: ["#021030", "#04205a"], ground: "#03163f", street: "#0a2a6a", faces: ["#04163f"], winLit: ["#6fe0ff"], winDark: "#04163f", beam: "255,255,255", snow: "#6fe0ff", snowN: 20, outline: "#6fe0ff" },
};

function heightOf(gx: number, gy: number) {
  const d = Math.hypot(gx - 4, gy - 4);
  return Math.round(8 + (hash(gx, gy) % 10) + 34 * Math.exp(-(d * d) / 7));
}

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

const BIRD = [
  ["..DD....", ".BBBBE..", "BBBBBBOO", ".BBBB..."],
  ["........", ".BBBBE..", "BDDBBBOO", ".DDBB..."],
];
function bird(g: CanvasRenderingContext2D, x: number, y: number, t: number, light = "#e4e4f2", dark = "#8585a0") {
  const f = BIRD[Math.floor(t / 140) % 2];
  f.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (ch === ".") return;
      g.fillStyle = ch === "B" ? light : ch === "D" ? dark : ch === "O" ? "#ff9a3c" : "#10101c";
      g.fillRect(Math.round(x) + c, Math.round(y) + r, 1, 1);
    }),
  );
}

/** Isometric pixel city, drawn column by column so every edge stays crisp. */
function iso(g: CanvasRenderingContext2D, p: Pal, t: number) {
  const bands = 10;
  for (let i = 0; i < bands; i++) {
    const k = i / (bands - 1);
    g.fillStyle = k < 0.5 ? p.sky[0] : p.sky[1];
    g.globalAlpha = 1;
    g.fillRect(0, (i * H) / bands, W, H / bands + 1);
    g.fillStyle = p.sky[1];
    g.globalAlpha = k;
    g.fillRect(0, (i * H) / bands, W, H / bands + 1);
  }
  g.globalAlpha = 1;
  if (p.sun) {
    for (let y = 0; y < 44; y++) {
      if (y > 20 && y % 6 < 2) continue;
      const hw = Math.sqrt(Math.max(0, 22 * 22 - (y - 22) * (y - 22)));
      g.fillStyle = y < 22 ? "#ffe066" : "#ff7a3d";
      g.fillRect(100 - hw, 18 + y, hw * 2, 1);
    }
  }
  const ox = 100;
  const oy = 52;
  const TW = 10;
  const TH = 5;
  const bw = 8;
  const bh = 4;
  const N = 9;
  // Ground slab.
  for (let x = -N * TW; x < N * TW; x++) {
    const hh = N * TH - Math.abs(x) * 0.5;
    g.fillStyle = p.ground;
    g.fillRect(ox + x, oy + N * TH - hh, 1, hh * 2);
  }
  if (p.sun || p.outline) {
    g.fillStyle = p.street;
    g.globalAlpha = 0.5;
    for (let i = 0; i <= N; i++)
      for (let k = 0; k < N * TW; k++) {
        g.fillRect(ox + (i * TW - k), oy + (i * TH + k * 0.5), 1, 1);
        g.fillRect(ox - (i * TW - k), oy + (i * TH + k * 0.5), 1, 1);
      }
    g.globalAlpha = 1;
  }
  const beamAt: [number, number] = [5, 3];
  for (let gy = 0; gy < N; gy++)
    for (let gx = 0; gx < N; gx++) {
      const h = hash(gx, gy);
      const Hh = heightOf(gx, gy);
      const sx = ox + (gx - gy) * TW;
      const sy = oy + (gx + gy) * TH;
      const face = p.faces[h % p.faces.length];
      const top = p.whiteRoof ? "#ffffff" : shade(face, 1.35);
      for (let i = 0; i < bw; i++) {
        // Left face.
        const lx = sx - bw + i;
        const ly = sy + TH - Hh + i * 0.5;
        g.fillStyle = shade(face, 0.72);
        g.fillRect(lx, ly, 1, Hh);
        // Right face.
        const rx = sx + i;
        const ry = sy + TH + bh - Hh - i * 0.5;
        g.fillStyle = face;
        g.fillRect(rx, ry, 1, Hh);
        if (p.outline) {
          g.fillStyle = p.outline;
          g.fillRect(lx, ly, 1, 1);
          g.fillRect(rx, ry, 1, 1);
          g.fillRect(lx, ly + Hh - 1, 1, 1);
          g.fillRect(rx, ry + Hh - 1, 1, 1);
          if (i === 0) g.fillRect(lx, ly, 1, Hh);
          if (i === bw - 1) g.fillRect(rx, ry, 1, Hh);
        }
        // Windows.
        if (i % 3 === 1)
          for (let j = 3; j < Hh - 2; j += 4) {
            const wl = hash(gx * 31 + i, gy * 17 + j);
            const litL = (wl + Math.floor(t / 900 + (wl % 7))) % 5 < 2;
            g.fillStyle = litL ? p.winLit[wl % p.winLit.length] : p.winDark;
            if (!p.outline || litL) g.fillRect(lx, ly + j, 1, 2);
            const wr = hash(gx * 13 + i + 9, gy * 29 + j);
            const litR = (wr + Math.floor(t / 1100 + (wr % 5))) % 5 < 2;
            g.fillStyle = litR ? p.winLit[wr % p.winLit.length] : p.winDark;
            if (!p.outline || litR) g.fillRect(rx, ry + j, 1, 2);
          }
      }
      // Roof.
      for (let x = -bw; x < bw; x++) {
        const hh = bh - Math.abs(x) * 0.5;
        g.fillStyle = top;
        g.fillRect(sx + x, sy + TH - Hh - hh, 1, hh * 2);
        if (p.outline) {
          g.fillStyle = p.outline;
          g.fillRect(sx + x, sy + TH - Hh - hh, 1, 1);
          g.fillRect(sx + x, sy + TH - Hh + hh - 1, 1, 1);
        }
      }
      if (gx === beamAt[0] && gy === beamAt[1]) {
        const a = 0.35 + Math.sin(t / 400) * 0.1;
        g.fillStyle = `rgba(${p.beam},${a})`;
        g.fillRect(sx - 2, 0, 4, sy + TH - Hh);
        g.fillStyle = `rgba(${p.beam},${a + 0.3})`;
        g.fillRect(sx - 1, 0, 2, sy + TH - Hh);
        const ey = sy + TH - Hh - 14 + Math.round(Math.sin(t / 300) * 2);
        g.fillStyle = "#10101c";
        g.fillRect(sx - 5, ey, 10, 7);
        g.fillStyle = "#fff7c2";
        g.fillRect(sx - 4, ey + 1, 8, 5);
        g.fillStyle = "#ff5a5a";
        g.fillRect(sx - 1, ey + 3, 2, 2);
      }
    }
  const a = t / 1600;
  bird(g, 100 + Math.cos(a) * 70, 40 + Math.sin(a * 2) * 14, t, p.outline ? p.outline : undefined, p.outline ? "#2a7aa0" : undefined);
  g.fillStyle = p.snow;
  for (let i = 0; i < p.snowN; i++) {
    const h = hash(i, 5);
    g.fillRect((h % W) + Math.sin(t / 700 + i) * 2, ((h >>> 8) + t * (0.02 + (i % 4) * 0.008)) % H, 1, 1);
  }
}

/** Side-on skyline with parallax, like the background of a platformer. */
function skyline(g: CanvasRenderingContext2D, sunset: boolean, t: number) {
  const top = sunset ? ["#2a1a5e", "#b8407a", "#ff8a5a", "#ffd27a"] : ["#050818", "#0a1030", "#141a44", "#1d2a66"];
  top.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(0, (i * 100) / top.length, W, 100 / top.length + 1);
  });
  // Moon or sun.
  for (let y = -12; y < 12; y++) {
    const hw = Math.sqrt(144 - y * y);
    g.fillStyle = sunset ? "#fff0b0" : "#e8ecff";
    g.fillRect(150 - hw, (sunset ? 78 : 26) + y, hw * 2, 1);
  }
  if (!sunset)
    for (let i = 0; i < 40; i++) {
      const h = hash(i, 3);
      g.fillStyle = (h + Math.floor(t / 500)) % 4 ? "#ffffff" : "#6a78b0";
      g.fillRect(h % W, (h >>> 8) % 70, 1, 1);
    }
  const layer = (speed: number, base: number, color: string, lit: boolean, seed: number, maxH: number) => {
    const off = (t * speed) % 400;
    for (let b = -1; b < 24; b++) {
      const idx = b + Math.floor(off / 14);
      const h = hash(idx, seed);
      const bx = b * 14 - (off % 14);
      const bH = 14 + (h % maxH);
      const bw = 9 + (h % 5);
      g.fillStyle = color;
      g.fillRect(Math.round(bx), base - bH, bw, bH);
      if (h % 5 === 0) g.fillRect(Math.round(bx) + (bw >> 1), base - bH - 8, 1, 8);
      if (lit)
        for (let wy = base - bH + 3; wy < base - 2; wy += 4)
          for (let wx = 2; wx < bw - 2; wx += 3) {
            const wh = hash(idx * 7 + wx, wy + seed);
            if ((wh + Math.floor(t / 1000 + (wh % 5))) % 3 === 0) {
              g.fillStyle = sunset ? "#ffe9a0" : wh % 4 ? "#ffd76a" : "#9ae0ff";
              g.fillRect(Math.round(bx) + wx, wy, 1, 2);
            }
          }
    }
  };
  layer(0.004, 104, sunset ? "#7a2f6a" : "#141a44", false, 11, 38);
  layer(0.012, 108, sunset ? "#3a1848" : "#0b0f2a", true, 23, 58);
  // Note beam from one rooftop.
  g.fillStyle = `rgba(255,224,102,${0.3 + Math.sin(t / 400) * 0.1})`;
  g.fillRect(58, 0, 4, 70);
  // Water with reflections.
  g.fillStyle = sunset ? "#3a1848" : "#070a1e";
  g.fillRect(0, 108, W, H - 108);
  for (let i = 0; i < 90; i++) {
    const h = hash(i, 41);
    g.fillStyle = sunset ? (i % 3 ? "#ff8a5a" : "#ffd27a") : i % 3 ? "#1d2a66" : "#ffd76a";
    g.globalAlpha = 0.6;
    g.fillRect((h % W) + Math.sin(t / 600 + i) * 2, 110 + ((h >>> 8) % 38), 2 + (h % 4), 1);
  }
  g.globalAlpha = 1;
  for (let i = 0; i < 5; i++) bird(g, ((t * 0.03 + i * 46) % (W + 20)) - 10, 34 + i * 7 + Math.sin(t / 300 + i) * 3, t + i * 60, sunset ? "#2a1238" : undefined, sunset ? "#1a0a28" : undefined);
}

/** A city made of text, like a terminal. */
function ascii(g: CanvasRenderingContext2D, t: number) {
  g.fillStyle = "#020a04";
  g.fillRect(0, 0, W, H);
  g.font = "8px monospace";
  g.textBaseline = "top";
  const cols = 40;
  const rows = 18;
  for (let c = 0; c < cols; c++) {
    const h = hash(Math.floor(c / 3), 9);
    const bh = 4 + (h % 11);
    for (let r = 0; r < rows; r++) {
      const fromBottom = rows - 1 - r;
      let ch = " ";
      if (fromBottom < bh) {
        const wh = hash(c, r);
        ch = c % 3 === 2 ? " " : (wh + Math.floor(t / 800 + (wh % 5))) % 4 === 0 ? "#" : c % 3 === 0 ? "[" : "]";
      } else if (fromBottom === bh && c % 3 !== 2) ch = "_";
      else if (c === 16 && fromBottom > bh) ch = "|";
      else if (hash(c, r + Math.floor(t / 300)) % 60 === 0) ch = "*";
      g.fillStyle = ch === "#" ? "#eaffea" : ch === "|" ? "#ffe066" : ch === "*" ? "#5fae6a" : "#2fd45a";
      g.fillText(ch, c * 5, r * 8);
    }
  }
  g.fillStyle = "#eaffea";
  g.fillText(Math.floor(t / 300) % 2 ? "~v~" : "~^~", ((t * 0.03) % 220) - 10, 14);
}

const b2 = (x: number, y: number) => {
  const v = x / 2 + y * y * 0.75;
  return v - Math.floor(v);
};
const bayer = (x: number, y: number) => b2(Math.floor(x / 2), Math.floor(y / 2)) * 0.25 + b2(x, y);
function post(g: CanvasRenderingContext2D, mode: "gb" | "ink") {
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  const GB = [
    [15, 56, 15],
    [48, 98, 48],
    [139, 172, 15],
    [155, 188, 15],
  ];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const lum = Math.pow((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, 0.7);
      const th = bayer(x, y);
      if (mode === "gb") {
        const c = GB[Math.max(0, Math.min(3, Math.floor(lum * 3 + th)))];
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
      } else {
        const on = lum + (th - 0.5) * 0.55 > 0.42;
        d[i] = on ? 236 : 18;
        d[i + 1] = on ? 232 : 18;
        d[i + 2] = on ? 208 : 26;
      }
    }
  g.putImageData(img, 0, 0);
}

type Style = { name: string; blurb: string; draw: (g: CanvasRenderingContext2D, t: number) => void };
const STYLES: Style[] = [
  { name: "1 · ISOMETRIC MIDNIGHT", blurb: "Classic city-builder angle. Warm windows, navy night, crisp pixels.", draw: (g, t) => iso(g, PALS.midnight, t) },
  { name: "2 · GOLDEN HOUR", blurb: "Daylight, peach sky, pastel blocks. Soft and optimistic.", draw: (g, t) => iso(g, PALS.golden, t) },
  { name: "3 · SNOW GLOBE", blurb: "White rooftops, pale blue air, heavy snowfall. Cosy and seasonal.", draw: (g, t) => iso(g, PALS.snow, t) },
  { name: "4 · SYNTHWAVE", blurb: "Striped sun, magenta grid, cyan and pink windows.", draw: (g, t) => iso(g, PALS.synth, t) },
  { name: "5 · BLUEPRINT", blurb: "Every building a glowing cyan outline, like a hologram of the city.", draw: (g, t) => iso(g, PALS.blueprint, t) },
  { name: "6 · GAME BOY", blurb: "Four shades of green with dithering, like a 1989 handheld.", draw: (g, t) => (iso(g, PALS.midnight, t), post(g, "gb")) },
  { name: "7 · INK", blurb: "Pure black and cream, one-bit dithered. The most graphic of the set.", draw: (g, t) => (iso(g, PALS.golden, t), post(g, "ink")) },
  { name: "8 · SKYLINE AT NIGHT", blurb: "Side-on, like a platformer. Parallax skyline, moon, reflections, a flock crossing.", draw: (g, t) => skyline(g, false, t) },
  { name: "9 · SKYLINE AT SUNSET", blurb: "The same side view in purple, pink and orange.", draw: (g, t) => skyline(g, true, t) },
  { name: "10 · TERMINAL", blurb: "The city typed in green text characters.", draw: (g, t) => ascii(g, t) },
];

function Tile({ s }: { s: Style }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current!.getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingEnabled = false;
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 90) return;
      last = now;
      s.draw(g, now);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [s]);
  return (
    <figure className="box !p-2">
      <canvas ref={ref} width={W} height={H} className="block w-full" style={{ imageRendering: "pixelated" }} />
      <figcaption className="mt-2">
        <p className="px text-[10px] leading-4 text-[#ffe066]">{s.name}</p>
        <p className="vt mt-1 text-[19px] leading-5 text-white">{s.blurb}</p>
      </figcaption>
    </figure>
  );
}

export default function Styles() {
  return (
    <main className="h-full overflow-y-auto p-4 sm:p-6">
      <h1 className="px text-[18px] text-[#ffe066] [text-shadow:2px_2px_0_#000] sm:text-[26px]">PIGEON POST · ART STYLES</h1>
      <p className="vt mt-2 max-w-3xl text-[22px] leading-6 text-white">
        The same little city, a note beam and a pigeon, drawn ten ways. All are live. Number 11 is the 3D version that is on the home page now.
      </p>
      <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {STYLES.map((s) => (
          <Tile key={s.name} s={s} />
        ))}
        <figure className="box !p-2">
          <iframe src="/" title="3D low-res city" className="block aspect-[4/3] w-full border-0" />
          <figcaption className="mt-2">
            <p className="px text-[10px] leading-4 text-[#ffe066]">11 · 3D LOW-RES (LIVE NOW)</p>
            <p className="vt mt-1 text-[19px] leading-5 text-white">Real 3D towers rendered chunky, orbiting camera, beams into the sky.</p>
          </figcaption>
        </figure>
      </div>
    </main>
  );
}
