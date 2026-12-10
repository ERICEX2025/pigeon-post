"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import City3D from "@/components/City3D";
import World2D from "@/components/World2D";
import { type CityMapHandle } from "@/components/CityMap";
import { HOLIDAY, KIND_COLOR, KIND_LABEL, holidayNear } from "@/lib/holiday";
import { MAP_H, MAP_ROWS, MAP_W, PLACES } from "@/lib/nycmap";
import { supabase, TAGS, tagLabel } from "@/lib/supabase";

type Note = {
  id: string;
  gx: number;
  gy: number;
  place: string;
  tag: string;
  delivered: number;
  thanks: number;
  starter: boolean;
  created_at: string;
};
type FullNote = { id: string; gx: number; gy: number; place: string; tag: string; body: string; starter: boolean; mine?: boolean };
type MyNote = { id: string; place: string; delivered: number; thanks: number; body: string };
type Phase =
  | { k: "idle" }
  | { k: "compose"; gx: number; gy: number; place: string }
  | { k: "sending" }
  | { k: "ask" }
  | { k: "incoming" }
  | { k: "empty" }
  | { k: "read"; note: FullNote };

const BOROUGH: Record<string, string> = { M: "Manhattan", K: "Brooklyn", Q: "Queens", X: "the Bronx", S: "Staten Island" };

function placeAt(gx: number, gy: number) {
  const holiday = holidayNear(gx, gy);
  if (holiday) return holiday.name;
  let best = "";
  let bestD = 40; // within about six cells
  for (const [name, x, y] of PLACES) {
    const d = (x - gx) ** 2 + (y - gy) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best || BOROUGH[MAP_ROWS[gy][gx].toUpperCase()] || "New York";
}

// Tiny synthesised sounds, no audio files.
let audio: AudioContext | null = null;
function beep(freqs: number[], step = 0.07, type: OscillatorType = "square", gain = 0.05) {
  try {
    audio ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const t0 = audio.currentTime;
    freqs.forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = type;
      o.frequency.value = f;
      g.gain.setValueAtTime(gain, t0 + i * step);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * step + step * 1.4);
      o.connect(g).connect(audio!.destination);
      o.start(t0 + i * step);
      o.stop(t0 + i * step + step * 1.5);
    });
  } catch {
    /* sound is optional */
  }
}
const sfx = {
  tap: () => beep([520]),
  send: () => beep([330, 440, 587, 784], 0.06),
  arrive: () => beep([784, 988, 1175, 1568], 0.09, "triangle", 0.08),
  thanks: () => beep([659, 880, 1319], 0.1, "triangle", 0.08),
};

function Typewriter({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const id = setInterval(() => setN((v) => (v >= text.length ? (clearInterval(id), v) : v + 1)), 28);
    return () => clearInterval(id);
  }, [text]);
  return (
    <span>
      {text.slice(0, n)}
      <span className="opacity-0">{text.slice(n)}</span>
    </span>
  );
}

function edgeFor(gx: number, gy: number): [number, number] {
  // Pigeons leave towards, and arrive from, somewhere far off across the city.
  return [gx + (gx > MAP_W / 2 ? -30 : 30), gy - 22];
}

export default function Game({ view = "3d" }: { view?: "3d" | "rpg" | "streets" }) {
  const walk = view !== "3d";
  const map = useRef<CityMapHandle>(null);
  const [device, setDevice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [mine, setMine] = useState<MyNote[]>([]);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [thanked, setThanked] = useState<Set<string>>(new Set());
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [body, setBody] = useState("");
  const [tag, setTag] = useState("lonely");
  const [stats, setStats] = useState({ notes: 0, flights: 0, thanks: 0 });
  const [here, setHere] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const panel = useRef<HTMLDivElement>(null);

  const mineIds = useMemo(() => new Set(mine.map((m) => m.id)), [mine]);
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const unlocked = mine.length > 0;

  const say = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 5000);
  }, []);

  const refreshStats = useCallback(async () => {
    const { data } = await supabase.rpc("city_stats");
    if (data) setStats(data);
  }, []);

  // Who am I: an anonymous id kept on this device. No sign-in.
  useEffect(() => {
    let id = localStorage.getItem("pigeon-device");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("pigeon-device", id);
    }
    setDevice(id);
    QRCode.toDataURL(window.location.origin, { margin: 1, scale: 6, color: { dark: "#0b1230", light: "#fff7c2" } }).then(setQr);
  }, []);

  useEffect(() => {
    if (!device) return;
    (async () => {
      const [n, mail] = await Promise.all([
        supabase.from("notes").select("*").order("created_at", { ascending: true }).limit(2000),
        supabase.rpc("my_mail", { p_device: device }),
      ]);
      if (n.data) setNotes(n.data as Note[]);
      if (mail.data) {
        setMine(mail.data.mine ?? []);
        setOpened(new Set(mail.data.opened ?? []));
        setThanked(new Set(mail.data.thanked ?? []));
      }
      refreshStats();
    })();

    // Live city: new notes fly in on every screen, and thanks come back to the writer.
    const channel = supabase
      .channel("city", { config: { presence: { key: device } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes" }, (p) => {
        const n = p.new as Note;
        if (notesRef.current.some((x) => x.id === n.id)) return;
        const isMine = mineRef.current.some((m) => m.id === n.id);
        if (isMine) return;
        map.current?.fly(edgeFor(n.gx, n.gy), [n.gx, n.gy], 1800).then(() => {
          setNotes((cur) => (cur.some((x) => x.id === n.id) ? cur : [...cur, n]));
        });
        refreshStats();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes" }, (p) => {
        const n = p.new as Note;
        const before = mineRef.current.find((m) => m.id === n.id);
        if (before) {
          if (n.thanks > before.thanks) {
            say(`♥ Someone thanked you for your note in ${n.place}`);
            sfx.thanks();
            map.current?.fly(edgeFor(n.gx, n.gy), [n.gx, n.gy], 1600);
          } else if (n.delivered > before.delivered) {
            say(`Your note in ${n.place} just reached someone`);
          }
          setMine((cur) => cur.map((m) => (m.id === n.id ? { ...m, delivered: n.delivered, thanks: n.thanks } : m)));
        }
        setNotes((cur) => cur.map((x) => (x.id === n.id ? n : x)));
        refreshStats();
      })
      .on("presence", { event: "sync" }, () => setHere(Math.max(1, Object.keys(channel.presenceState()).length)))
      .subscribe((status) => {
        if (status === "SUBSCRIBED") channel.track({ at: Date.now() });
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [device, refreshStats, say]);

  const focusPanel = () => {};

  async function openNote(id: string) {
    if (!device) return;
    const { data, error } = await supabase.rpc("open_note", { p_device: device, p_note: id });
    const n = (data as FullNote[] | null)?.[0];
    if (error || !n) return;
    setOpened((s) => new Set(s).add(id));
    map.current?.focus(n.gx, n.gy);
    setPhase({ k: "read", note: n });
    sfx.arrive();
    focusPanel();
  }

  function onTap(gx: number, gy: number) {
    if (phase.k === "sending" || phase.k === "incoming") return;
    setHint(null);
    // Tapping near a lit window opens it, once you have sent a note of your own.
    let near: Note | null = null;
    let nearD = 10;
    for (const n of notes) {
      const d = (n.gx - gx) ** 2 + (n.gy - gy) ** 2;
      if (d < nearD) {
        nearD = d;
        near = n;
      }
    }
    if (near && unlocked) {
      sfx.tap();
      openNote(near.id);
      return;
    }
    if (MAP_ROWS[gy]?.[gx] === undefined || MAP_ROWS[gy][gx] === ".") {
      // Snap to the closest bit of city so a slightly-off tap still works.
      let best: [number, number] | null = null;
      let bd = 26;
      for (let y = Math.max(0, gy - 5); y <= Math.min(MAP_H - 1, gy + 5); y++)
        for (let x = Math.max(0, gx - 5); x <= Math.min(MAP_W - 1, gx + 5); x++)
          if (MAP_ROWS[y][x] !== "." && (x - gx) ** 2 + (y - gy) ** 2 < bd) {
            bd = (x - gx) ** 2 + (y - gy) ** 2;
            best = [x, y];
          }
      if (!best) {
        setHint("Pigeons need somewhere to land. Tap the city.");
        return;
      }
      [gx, gy] = best;
    }
    sfx.tap();
    const festive = holidayNear(gx, gy);
    if (festive) setHint(`${festive.name} · ${festive.when}. ${festive.blurb}`);
    else if (near && !unlocked) setHint("Send one card first, then every light in the city opens for you.");
    setPhase({ k: "compose", gx, gy, place: placeAt(gx, gy) });
    focusPanel();
  }

  async function send() {
    if (!device || phase.k !== "compose" || busy) return;
    const text = body.trim();
    if (text.length < 4) {
      setHint("Write a few words first.");
      return;
    }
    setBusy(true);
    const { gx, gy, place } = phase;
    const { data: id, error } = await supabase.rpc("send_note", {
      p_device: device,
      p_gx: gx,
      p_gy: gy,
      p_place: place,
      p_body: text,
      p_tag: tag,
    });
    setBusy(false);
    if (error || !id) {
      setHint(error?.message?.includes("tired") ? "Your pigeon is tired. That's enough notes for one night." : "That one didn't take off. Try again.");
      return;
    }
    setMine((cur) => [{ id, place, delivered: 0, thanks: 0, body: text }, ...cur]);
    setNotes((cur) => [...cur, { id, gx, gy, place, tag, delivered: 0, thanks: 0, starter: false, created_at: new Date().toISOString() }]);
    setBody("");
    setHint(null);
    setPhase({ k: "sending" });
    sfx.send();
    await map.current?.fly([gx, gy], edgeFor(gx, gy), 2600);
    setPhase({ k: "ask" });
    refreshStats();
  }

  async function need(t: string) {
    if (!device) return;
    setPhase({ k: "incoming" });
    const { data } = await supabase.rpc("fetch_note", { p_device: device, p_tag: t });
    const n = (data as FullNote[] | null)?.[0];
    if (!n) {
      setPhase({ k: "empty" });
      return;
    }
    map.current?.focus(n.gx, n.gy);
    await map.current?.fly(edgeFor(n.gx, n.gy), [n.gx, n.gy], 2600);
    setOpened((s) => new Set(s).add(n.id));
    setPhase({ k: "read", note: n });
    sfx.arrive();
  }

  async function thank(n: FullNote) {
    if (!device || thanked.has(n.id)) return;
    setThanked((s) => new Set(s).add(n.id));
    sfx.thanks();
    map.current?.fly([n.gx, n.gy], edgeFor(n.gx, n.gy), 1800);
    await supabase.rpc("thank_note", { p_device: device, p_note: n.id });
  }

  async function report(n: FullNote) {
    if (!device) return;
    await supabase.rpc("report_note", { p_device: device, p_note: n.id });
    setPhase({ k: "idle" });
    say("Thanks. If a few people flag it, it disappears.");
  }

  const pin: [number, number] | null = phase.k === "compose" ? [phase.gx, phase.gy] : phase.k === "read" ? [phase.note.gx, phase.note.gy] : null;
  const reach = mine.reduce((a, m) => a + m.delivered, 0);
  const hearts = mine.reduce((a, m) => a + m.thanks, 0);

  return (
    <main className="fixed inset-0 overflow-hidden">
      {walk ? (
        <World2D ref={map} theme={view as "rpg" | "streets"} notes={notes} mine={mineIds} opened={opened} pin={pin} onTap={onTap} />
      ) : (
        <City3D ref={map} notes={notes} mine={mineIds} opened={opened} pin={pin} onTap={onTap} />
      )}

      {/* Title and live counters */}
      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 sm:p-4">
        <div className="hud max-w-[min(70vw,460px)]">
          <h1 className="px text-[15px] leading-tight text-[#ffe066] [text-shadow:2px_2px_0_#000] sm:text-[24px]">PIGEON POST</h1>
          <p className="vt mt-1 text-[17px] leading-4 text-white sm:text-[22px] sm:leading-5">
            Send a holiday card to a stranger in New York. A pigeon brings one back.
          </p>
        </div>
        <div className="hud vt flex flex-col items-end text-[17px] leading-4 text-[#b9c2ff] sm:flex-row sm:gap-4 sm:text-[20px]">
          <span>
            <b className="text-[#7bd651]">●</b> {here} here
          </span>
          <span>{stats.notes + notes.filter((n) => n.starter).length} notes</span>
          <span>{stats.flights} flights</span>
          <span>
            <b className="text-[#ff7ab8]">♥</b> {stats.thanks}
          </span>
        </div>
      </header>

      {toast && (
        <div className="vt absolute left-1/2 top-[84px] z-10 w-[min(92vw,460px)] -translate-x-1/2 border-4 border-black bg-[#ff7ab8] px-3 py-2 text-center text-[22px] leading-6 text-black shadow-[4px_4px_0_#000]">
          {toast}
        </div>
      )}

      <div className={`absolute bottom-[calc(100%-180px)] right-3 hidden flex-col gap-2 sm:bottom-[200px] sm:right-4 ${walk ? "" : "sm:flex"}`}>
        <button aria-label="Zoom in" onClick={() => map.current?.zoomBy(1.4)} className="btn !px-3">
          +
        </button>
        <button aria-label="Zoom out" onClick={() => map.current?.zoomBy(0.7)} className="btn !px-3">
          -
        </button>
      </div>

      {/* The dialogue box, like a game */}
      <section ref={panel} className="box absolute inset-x-2 bottom-2 max-h-[52vh] overflow-y-auto sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-[470px]">
        {phase.k === "idle" && (
          <div className="vt text-[20px] leading-5 sm:text-[22px] sm:leading-6">
            <p className="px blink mb-2 text-[10px] leading-4 text-[#ffe066] sm:text-[11px]">▶ TAP ANY BUILDING TO LEAVE A HOLIDAY CARD THERE</p>
            <p>Write something kind for a stranger. A pigeon carries it off, then comes back with one for you.</p>
            <div className="mt-3 border-t-4 border-black pt-2">
              <p className="px mb-2 text-[10px] leading-4 text-[#7bd651]">ON IN THE CITY THIS DECEMBER · {HOLIDAY.length} SPOTS</p>
              <ul className="flex max-h-[132px] flex-col gap-1 overflow-y-auto pr-1 text-[19px] leading-5">
                {HOLIDAY.map((h) => (
                  <li key={h.name}>
                    <button
                      onClick={() => {
                        sfx.tap();
                        map.current?.focus(h.gx, h.gy);
                        setHint(`${h.name} · ${h.when}. ${h.blurb}`);
                      }}
                      className="flex w-full gap-2 text-left"
                    >
                      <span className="px w-[74px] shrink-0 pt-1 text-[8px]" style={{ color: KIND_COLOR[h.kind] }}>
                        {KIND_LABEL[h.kind]}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-white/90">{h.name}</span>
                      <span className="hidden shrink-0 text-[#b9c2ff] sm:inline">{h.when.length > 22 ? h.when.slice(0, 21) + "…" : h.when}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-2 text-[#b9c2ff]">
              {walk ? "Walk with the arrow keys, or tap where to go. Stand by an envelope and press SPACE (or tap yourself) to read it. Anywhere else, the same leaves a note. White dots on the map are other people." : <>{unlocked ? "Every beam of light is a note. Tap one to read it." : "Every beam of light is a note. Send one to open them all."} Drag to explore.</>}
            </p>
            {mine.length > 0 && (
              <div className="mt-3 border-t-4 border-black pt-2">
                <p className="px mb-2 text-[10px] leading-4 text-[#ff7ab8]">
                  YOUR NOTES REACHED {reach} {reach === 1 ? "PERSON" : "PEOPLE"} · ♥ {hearts}
                </p>
                <ul className="flex flex-col gap-1 text-[19px] leading-5">
                  {mine.slice(0, 4).map((m) => (
                    <li key={m.id} className="flex gap-3">
                      <button onClick={() => openNote(m.id)} className="min-w-0 flex-1 truncate text-left text-white/90">
                        <span className="text-[#ff7ab8]">■</span> {m.place}: {m.body}
                      </button>
                      <span className="shrink-0 text-[#b9c2ff]">
                        {m.delivered} read · ♥ {m.thanks}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-3 hidden items-center gap-3 border-t-4 border-black pt-3 sm:flex">
              {qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="QR code to open Pigeon Post" className="h-16 w-16 border-4 border-black" style={{ imageRendering: "pixelated" }} />
              )}
              <p className="text-[18px] leading-5 text-[#b9c2ff]">
                Scan to add your window to the city. No sign-up. Built in 90 minutes at Supabase Builder Day NYC.
              </p>
            </div>
          </div>
        )}

        {phase.k === "compose" && (
          <div>
            <p className="px mb-2 text-[10px] leading-5 text-[#ffe066] sm:text-[11px]">A NOTE LEFT IN {phase.place.toUpperCase()}</p>
            <textarea
              autoFocus
              value={body}
              maxLength={160}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Something you'd want a stranger here to hear this December."
              className="vt h-20 w-full resize-none border-4 border-black bg-[#fff7c2] p-2 text-[22px] leading-6 text-black placeholder:text-black/40 focus:outline-none"
            />
            <p className="px mb-2 mt-2 text-[9px] text-[#b9c2ff]">FOR SOMEONE WHO IS</p>
            <div className="flex flex-wrap gap-2">
              {TAGS.map((t) => (
                <button key={t.id} onClick={() => setTag(t.id)} className={`chip ${tag === t.id ? "chip-on" : ""}`}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <button onClick={send} disabled={busy} className="btn">
                SEND IT ▶
              </button>
              <button onClick={() => setPhase({ k: "idle" })} className="vt text-[20px] text-[#b9c2ff] underline">
                cancel
              </button>
              <span className="vt ml-auto text-[18px] text-[#b9c2ff]">{160 - body.length}</span>
            </div>
          </div>
        )}

        {phase.k === "sending" && <p className="vt blink text-[24px] leading-6">Your pigeon is off. Out over the rooftops, out into the city...</p>}

        {phase.k === "ask" && (
          <div>
            <p className="px mb-2 text-[10px] leading-5 text-[#ffe066] sm:text-[11px]">IT&apos;S COMING BACK WITH ONE FOR YOU</p>
            <p className="vt mb-3 text-[24px] leading-6">How are you, really? Right now I am...</p>
            <div className="flex flex-wrap gap-2">
              {TAGS.map((t) => (
                <button key={t.id} onClick={() => need(t.id)} className="chip">
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {phase.k === "incoming" && <p className="vt blink text-[24px] leading-6">Wings over the skyline. Something is on its way to you...</p>}

        {phase.k === "empty" && (
          <div className="vt text-[24px] leading-6">
            <p>You&apos;ve read every note in the city. The next one has to come from someone new.</p>
            <button onClick={() => setPhase({ k: "idle" })} className="btn mt-4">
              LEAVE ANOTHER
            </button>
          </div>
        )}

        {phase.k === "read" && (
          <div>
            <p className="px mb-2 text-[10px] leading-5 text-[#ffe066]">
              {phase.note.mine ? "YOUR NOTE IN " : "FROM A STRANGER IN "}
              {phase.note.place.toUpperCase()}
            </p>
            <div className="vt border-4 border-black bg-[#fff7c2] p-3 text-[25px] leading-6 text-black">
              <Typewriter text={phase.note.body} />
            </div>
            <p className="vt mt-2 text-[18px] leading-5 text-[#b9c2ff]">
              for someone who is {tagLabel(phase.note.tag)}
              {phase.note.starter ? " · a starter note, written to get the city going" : ""}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {!phase.note.mine && (
                <button onClick={() => thank(phase.note)} disabled={thanked.has(phase.note.id)} className="btn btn-pink">
                  {thanked.has(phase.note.id) ? "♥ THANKS SENT" : "♥ SEND THANKS"}
                </button>
              )}
              <button onClick={() => setPhase({ k: "ask" })} className="btn">
                ANOTHER ▶
              </button>
              <button onClick={() => setPhase({ k: "idle" })} className="vt text-[20px] text-[#b9c2ff] underline">
                close
              </button>
              {!phase.note.mine && !phase.note.starter && (
                <button onClick={() => report(phase.note)} className="vt ml-auto text-[17px] text-[#b9c2ff] underline">
                  not kind? flag it
                </button>
              )}
            </div>
          </div>
        )}

        {hint && <p className="vt mt-2 text-[20px] leading-5 text-[#ff9a3c]">{hint}</p>}
      </section>
    </main>
  );
}
