# December in New York

Every holiday thing happening in the five boroughs this December, on one page: trees, ice rinks, markets, light displays, menorahs, shows, and the neighbourhood tree lightings the city has permitted between now and New Year.

Live: https://pigeon-post-nyc.vercel.app

Built in 90 minutes at Supabase Builder Day NYC (Dec 10 2026). The project started the evening as a pixel-city note game called Pigeon Post and was reworked into this guide; the history is in the commits.

## How it uses Supabase

- **Database**: an `events` table holds every listing (name, kind, borough, place, dates, coordinates, source). The page reads it directly with the publishable key under row level security.
- **Database functions**: `toggle_going` and `my_going` record "I'm going" per device. The `event_going` table has RLS on and no policies, so it is only reachable through those functions.
- **Realtime**: the page subscribes to updates on `events`, so the going counts change live for everyone.

## Data

- Headline spots: organisers' published 2026 dates.
- Neighbourhood events: NYC Open Data, "NYC Permitted Event Information", filtered to holiday events from Dec 10 to Jan 1.

## Stack

Next.js, Tailwind, Supabase, Vercel.
