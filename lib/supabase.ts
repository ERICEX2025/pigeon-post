import { createClient } from "@supabase/supabase-js";

// Public project URL and publishable key. Safe in the browser: every write goes
// through database functions and row level security.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://bjmilbvefhtnydvstmxt.supabase.co";
const key =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_G3_-GtyWwZIMWv8xn9EtfQ_-HKfLdHn";

export const supabase = createClient(url, key, {
  auth: { persistSession: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

export const TAGS: { id: string; label: string }[] = [
  { id: "new", label: "new here" },
  { id: "heartbroken", label: "heartbroken" },
  { id: "grinding", label: "grinding" },
  { id: "lonely", label: "lonely tonight" },
  { id: "falling", label: "falling in love" },
  { id: "starting-over", label: "starting over" },
];
export const tagLabel = (id: string) => TAGS.find((t) => t.id === id)?.label ?? id;
