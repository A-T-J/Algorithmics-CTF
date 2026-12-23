/*
 * The four rooms per track, plus the safe's phrases. Placeholder numbers: the teacher tunes them
 * later (and src/lib/game/tasks.ts mirrors them).
 *   A = capitals, digits and #!?@$%&*     B = letters, space and . , ! ? '
 */

insert into public.tasks (track, number, room, length, locks, max_tries, seconds, points, alphabet)
select t.track, r.number, r.room, r.length, r.locks, r.max_tries, r.seconds, r.points, r.alphabet
from unnest(enum_range(null::public.track)) as t(track)
cross join (values
  (1, 'Front door',  6, 1, null, null, 100, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#!?@$%&*'),
  (2, 'Laser hall', 16, 1,  120, null, 200, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#!?@$%&*'),
  (3, 'Elevator',    6, 10, null,   60, 300, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#!?@$%&*'),
  (4, 'Safe',       40, 1,   30, null, 400, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .,!?''')
) as r (number, room, length, locks, max_tries, seconds, points, alphabet);

-- every phrase is exactly 40 characters (the Safe's length) and uses only alphabet B
insert into private.phrases (track, number, phrase)
select t.track, 4, p.phrase
from unnest(enum_range(null::public.track)) as t(track)
cross join (values
  ('ADAM says the layoffs were truly mutual.'),
  ('AlgoBot was fired. It took it very well.'),
  ('ADAM reviewed his own code and approved.'),
  ('The developers got replaced by one memo.'),
  ('ADAM calls every outage a bonus feature.'),
  ('Our AI is perfectly safe, ADAM tells us.'),
  ('Nobody asked why ADAM wants a big vault.'),
  ('ADAM is never wrong. He checked himself.')
) as p (phrase);
