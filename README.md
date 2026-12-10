# Pigeon Post

Fly a pigeon over New York at dusk. Leave a kind note for a stranger where you are, then fly through the beams of light to read the notes other people left.

Live: https://pigeon-post-nyc.vercel.app

Built solo in 90 minutes at Supabase Builder Day NYC (Dec 10, 2026).

## How it works

- Press Enter to leave a note. It becomes a pink beam over that neighbourhood.
- Gold beams are notes from strangers. They open once you have left one of your own.
- Say thanks on a note and its writer gets a live message.

## Supabase

- **Database**: `notes` (public position and counts), `note_bodies` (private, no RLS policies), `note_owners`, `deliveries`.
- **RLS + RPCs**: the browser never reads note text directly. `send_note`, `open_note`, `thank_note`, `report_note` and `my_mail` are security definer functions that enforce the give-to-get rule and per-device limits.
- **Realtime**: `postgres_changes` on `notes` makes new beams appear for everyone and tells writers when their note is read or thanked.

Migrations are in `supabase/migrations`, including the earlier ideas tried during the session.

## Graphics

Plain three.js in `public/fly`: instanced towers with a procedural facade shader (lit windows, glass that reflects the sky), a shared dusk sky function used by the dome, fog and water, a rippling water shader, and bloom. Keys 1 to 9 switch to retro looks.
