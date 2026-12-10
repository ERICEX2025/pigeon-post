-- Starter notes so the first pigeon always has something to bring back. Shown as starter notes in the app.
with s (place, tag, body, gx, gy) as (values
  ('Astoria', 'new', 'You''ll find your people here. It took me eight months and one very bad trivia team.', 76, 46),
  ('Flushing', 'lonely', 'Go get soup dumplings alone. Nobody is looking, and they are better hot.', 98, 46),
  ('Williamsburg', 'heartbroken', 'I cried on a bench right here in 2024. I''m fine now. You will be too.', 69, 63),
  ('East Village', 'falling', 'Take them to the place with the bad lighting and the good pierogi. Trust me.', 63, 58),
  ('Midtown', 'grinding', 'The job is not your whole life. Look up, the Chrysler Building is right there.', 63, 49),
  ('Harlem', 'starting-over', 'New apartment, new keys, same you. That''s good news.', 71, 32),
  ('Park Slope', 'lonely', 'Sit on a stoop for ten minutes. Someone''s dog will come say hi.', 63, 74),
  ('Coney Island', 'heartbroken', 'Ride the Cyclone and scream. It''s cheaper than therapy and it works for an hour.', 63, 103),
  ('Bushwick', 'new', 'Say yes to the weird rooftop thing. That''s where I met everyone I love.', 77, 67),
  ('Long Island City', 'grinding', 'Close the laptop. The skyline from the pier is free tonight.', 71, 52),
  ('Central Park', 'starting-over', 'I restarted at 34. I walked this loop every morning until it felt like mine.', 67, 41),
  ('St. George', 'new', 'The ferry is free and the view is the whole reason you moved here.', 42, 82),
  ('Fordham', 'grinding', 'Your first year here counts double. You''re doing better than you think.', 84, 17),
  ('Jackson Heights', 'lonely', 'Order the momos and ask the person next to you what''s good. That''s a conversation.', 86, 49),
  ('West Village', 'falling', 'Walk them home the long way. This part doesn''t come back.', 58, 55),
  ('Bed-Stuy', 'heartbroken', 'You don''t have to be good company yet. Let your friends feed you.', 72, 69),
  ('Chinatown', 'new', 'Cash only, no menu you can read, point at something. Welcome to New York.', 60, 61),
  ('Washington Heights', 'starting-over', 'The city doesn''t know who you used to be. Use that.', 73, 23),
  ('DUMBO', 'falling', 'If they''ll wait for the F train with you at 1am, keep them.', 62, 64),
  ('Mott Haven', 'grinding', 'Rent is due and you''re still here. That counts as winning.', 77, 33),
  ('Upper West Side', 'lonely', 'The bookstore is open late. Nobody there is in a hurry either.', 65, 39),
  ('Rockaway Beach', 'starting-over', 'Take the A all the way out. The ocean is very good at perspective.', 101, 99),
  ('Greenpoint', 'heartbroken', 'Take a different route home for a while. The city gets big again.', 70, 56),
  ('Sunset Park', 'new', 'Find your one bodega. Once they know your order, you live here.', 57, 82)
), ins as (
  insert into public.notes (gx, gy, place, tag, starter)
  select gx, gy, place, tag, true from s
  returning id, place
)
insert into public.note_bodies (note_id, body)
select ins.id, s.body from ins join s on s.place = ins.place;
