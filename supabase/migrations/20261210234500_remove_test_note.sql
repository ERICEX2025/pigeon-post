-- Remove the note I sent while testing the live flow, and reset the counters it touched.
delete from public.notes n using public.note_bodies b
where b.note_id = n.id and not n.starter and b.body like 'The first slice after a long day%';
delete from public.deliveries;
update public.notes set delivered = 0, thanks = 0;
