"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MAP_H, MAP_ROWS, MAP_W } from "@/lib/nycmap";
import { supabase } from "@/lib/supabase";

type Kind = "tree" | "rink" | "market" | "lights" | "menorah" | "show";
type Ev = {
  id: number;
  name: string;
  kind: Kind;
  borough: string;
  place: string;
  when_text: string | null;
  starts: string | null;
  ends: string | null;
  blurb: string | null;
  lat: number | null;
  lon: number | null;
  source: string;
  featured: boolean;
  going: number;
};

const KINDS: { id: Kind; label: string; color: string }[] = [
  { id: "tree", label: "Trees", color: "#1f4d3a" },
  { id: "rink", label: "Ice rinks", color: "#2c6e9b" },
  { id: "market", label: "Markets", color: "#9b2c2c" },
  { id: "lights", label: "Lights", color: "#b7791f" },
  { id: "menorah", label: "Menorahs", color: "#4c51a8" },
  { id: "show", label: "Shows and events", color: "#7a3b69" },
];
const kindOf = (k: Kind) => KINDS.find((x) => x.id === k)!;
const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];

const LON0 = -74.262;
const LON1 = -73.698;
const LAT0 = 40.492;
const LAT1 = 40.92;

const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
function when(e: Ev) {
  if (e.when_text) return e.when_text;
  if (!e.starts) return "";
  return e.ends && e.ends !== e.starts ? `${fmt(e.starts)} to ${fmt(e.ends)}` : fmt(e.starts);
}

function deviceId() {
  let id = localStorage.getItem("december-device");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("december-device", id);
  }
  return id;
}

function CityMap({ events, active, onPick }: { events: Ev[]; active: number | null; onPick: (id: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current!;
    const S = 6;
    cv.width = MAP_W * S;
    cv.height = MAP_H * S;
    const g = cv.getContext("2d")!;
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++) {
        const ch = MAP_ROWS[y][x];
        if (ch === ".") continue;
        g.fillStyle = ch === ch.toLowerCase() ? "#cfd8c4" : "#e6dfd0";
        g.fillRect(x * S, y * S, S, S);
      }
  }, []);
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-[var(--line)] bg-[#eef1f2]">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {events.map((e) =>
        e.lat == null || e.lon == null ? null : (
          <button
            key={e.id}
            aria-label={e.name}
            title={e.name}
            onClick={() => onPick(e.id)}
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white transition-transform"
            style={{
              left: `${((e.lon - LON0) / (LON1 - LON0)) * 100}%`,
              top: `${((LAT1 - e.lat) / (LAT1 - LAT0)) * 100}%`,
              width: active === e.id ? 18 : 11,
              height: active === e.id ? 18 : 11,
              background: kindOf(e.kind).color,
              zIndex: active === e.id ? 2 : 1,
              boxShadow: active === e.id ? "0 0 0 4px rgba(28,27,25,.18)" : "none",
            }}
          />
        ),
      )}
    </div>
  );
}

export default function Home() {
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<Kind | "all">("all");
  const [borough, setBorough] = useState("all");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState<Set<number>>(new Set());
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    supabase
      .from("events")
      .select("*")
      .order("featured", { ascending: false })
      .order("starts", { ascending: true, nullsFirst: true })
      .order("id")
      .then(({ data, error }) => {
        if (error || !data) setFailed(true);
        else setEvents(data as Ev[]);
      });
    supabase.rpc("my_going", { p_device: deviceId() }).then(({ data }) => {
      if (data) setMine(new Set(data as number[]));
    });
    const ch = supabase
      .channel("events")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "events" }, (p) => {
        const row = p.new as Ev;
        setEvents((list) => list && list.map((e) => (e.id === row.id ? { ...e, going: row.going } : e)));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (events ?? []).filter(
      (e) =>
        (kind === "all" || e.kind === kind) &&
        (borough === "all" || e.borough === borough) &&
        (!needle || `${e.name} ${e.place} ${e.blurb ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [events, kind, borough, q]);
  const featured = shown.filter((e) => e.featured);
  const local = shown.filter((e) => !e.featured);

  async function toggle(e: Ev) {
    const on = mine.has(e.id);
    setMine((s) => {
      const n = new Set(s);
      if (on) n.delete(e.id);
      else n.add(e.id);
      return n;
    });
    const { data, error } = await supabase.rpc("toggle_going", { p_device: deviceId(), p_event: e.id });
    if (error) {
      setMine((s) => {
        const n = new Set(s);
        if (on) n.add(e.id);
        else n.delete(e.id);
        return n;
      });
      return;
    }
    setEvents((list) => list && list.map((x) => (x.id === e.id ? { ...x, going: data as number } : x)));
  }

  function pick(id: number) {
    setActive(id);
    document.getElementById(`ev-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition-colors ${
      on ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]" : "border-[var(--line)] bg-white/60 text-[var(--ink)] hover:border-[var(--ink)]"
    }`;

  const Row = ({ e }: { e: Ev }) => (
    <li
      id={`ev-${e.id}`}
      onMouseEnter={() => e.lat != null && setActive(e.id)}
      className={`flex gap-4 border-b border-[var(--line)] py-4 ${active === e.id ? "bg-white/70" : ""} -mx-3 rounded-md px-3`}
    >
      <div className="min-w-0 flex-1">
        <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs uppercase tracking-wider text-[var(--muted)]">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: kindOf(e.kind).color }} />
          <span style={{ color: kindOf(e.kind).color }}>{kindOf(e.kind).label}</span>
          <span>· {e.borough}</span>
        </p>
        <h3 className={`serif leading-snug ${e.featured ? "text-xl" : "text-lg"}`}>{e.name}</h3>
        {e.blurb && <p className="mt-1 text-[15px] leading-relaxed text-[#3b3832]">{e.blurb}</p>}
        <p className="mt-1 text-sm text-[var(--muted)]">
          {when(e)}
          {!e.featured && e.place ? ` · ${e.place}` : ""}
        </p>
      </div>
      <button
        onClick={() => toggle(e)}
        aria-pressed={mine.has(e.id)}
        className={`h-fit shrink-0 rounded-md border px-3 py-2 text-sm ${
          mine.has(e.id) ? "border-[var(--pine)] bg-[var(--pine)] text-white" : "border-[var(--line)] bg-white/60 hover:border-[var(--pine)]"
        }`}
      >
        {mine.has(e.id) ? "Going" : "I'm going"}
        {e.going > 0 && <span className="ml-2 tabular-nums opacity-80">{e.going}</span>}
      </button>
    </li>
  );

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 pt-10 sm:px-8 sm:pt-16">
      <header className="mb-8 max-w-3xl">
        <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[var(--berry)]">The 2026 season · all five boroughs</p>
        <h1 className="serif text-5xl leading-[1.05] sm:text-7xl">December in New York</h1>
        <p className="mt-4 text-lg leading-relaxed text-[#3b3832]">
          Every tree, rink, market and light display worth a trip, plus the neighbourhood tree lightings and menorahs the city has
          permitted between now and New Year.
        </p>
      </header>

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <button className={chip(kind === "all")} onClick={() => setKind("all")}>
          Everything
        </button>
        {KINDS.map((k) => (
          <button key={k.id} className={chip(kind === k.id)} onClick={() => setKind(k.id)}>
            {k.label}
          </button>
        ))}
      </div>
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <select
          value={borough}
          onChange={(e) => setBorough(e.target.value)}
          aria-label="Borough"
          className="rounded-md border border-[var(--line)] bg-white/60 px-3 py-2 text-sm"
        >
          <option value="all">All boroughs</option>
          {BOROUGHS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a place or event"
          aria-label="Search"
          className="min-w-0 flex-1 rounded-md border border-[var(--line)] bg-white/60 px-3 py-2 text-sm sm:max-w-xs"
        />
        <span className="text-sm text-[var(--muted)]">{events ? `${shown.length} of ${events.length}` : ""}</span>
      </div>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <CityMap events={featured} active={active} onPick={pick} />
          <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
            Dots are the headline spots. Neighbourhood events come from NYC Open Data permit records, which list a park or street
            but no coordinates.
          </p>
        </aside>

        <section>
          {failed && <p className="text-[var(--berry)]">The list didn't load. Refresh to try again.</p>}
          {!events && !failed && <p className="text-[var(--muted)]">Loading the season…</p>}
          {events && shown.length === 0 && <p className="text-[var(--muted)]">Nothing matches. Clear a filter.</p>}

          {featured.length > 0 && (
            <>
              <h2 className="mb-1 border-b border-[var(--ink)] pb-2 text-xs uppercase tracking-[0.2em]">Worth the trip</h2>
              <ul>
                {featured.map((e) => (
                  <Row key={e.id} e={e} />
                ))}
              </ul>
            </>
          )}
          {local.length > 0 && (
            <>
              <h2 className="mb-1 mt-12 border-b border-[var(--ink)] pb-2 text-xs uppercase tracking-[0.2em]">
                In the neighbourhoods
              </h2>
              <ul>
                {local.map((e) => (
                  <Row key={e.id} e={e} />
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <footer className="mt-16 border-t border-[var(--line)] pt-6 text-xs leading-relaxed text-[var(--muted)]">
        Dates are for the 2026 season and can change, so check with the organiser before you go. Sources: organisers' published
        dates and NYC Open Data, NYC Permitted Event Information. Counts update live.
      </footer>
    </main>
  );
}
