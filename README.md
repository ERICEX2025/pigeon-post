# Pigeon Post

Send a kind note out into New York. A pigeon brings one back from a stranger.

Built from scratch in 90 minutes at Supabase Builder Day NYC, 10 December 2026.

## How it works

1. Tap anywhere on the pixel map of the five boroughs and write something kind for a stranger.
2. Pick who it's for: someone new here, heartbroken, grinding, lonely tonight, falling in love or starting over.
3. A pigeon carries it off and a window lights up at that spot, on every open screen.
4. The pigeon comes back and asks how you are. It lands with a note someone left for a person like you.
5. Send thanks. The writer sees it arrive live.

No sign-up. Each device gets an anonymous id.

## Supabase

- **Database.** `notes` holds where each note sits and how far it has travelled. The words live in `note_bodies`,
  which has no read policy, so a note can only be read through a pigeon.
- **Database functions.** `send_note`, `fetch_note`, `open_note`, `thank_note`, `report_note`, `my_mail`, `city_stats`.
  The rule "send one before you can read one" is enforced in `fetch_note` and `open_note`, not in the UI.
- **Realtime.** Every screen listens to `notes`. New notes fly in, and thanks reach the writer as they happen.
  Presence counts who is here now.
- **Row level security** on every table.

## The map

`lib/nycmap.ts` is a 128 by 128 grid rasterized during the event from public NYC borough outlines.
The city, the lit windows and the pigeons are drawn on one canvas.

## Run

```bash
npm install
npm run dev
```
