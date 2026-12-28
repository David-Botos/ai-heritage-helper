-- Recognising people in photos: only adults who’ve said yes, and a person always confirms.
--
-- A face is turned into 128 numbers on the phone (lib/face-print.ts). They’re kept here, where nobody can read them through the app, not even the owner: the two functions that use them give back names, never numbers.
-- They aren’t written to `changes`, because a copy there would outlive the original. Deleting them deletes them.

-- Who has said yes. Saying no again deletes this, and everything kept of their face goes with it.
create table private.face_yes(person_id uuid primary key references public.people on delete cascade, said_by uuid references auth.users on delete set null, said_at timestamptz not null default now());
-- One face, in one photo. It lasts as long as that person is marked in that photo.
create table private.faceprints(
  document_id uuid not null, person_id uuid not null references private.face_yes on delete cascade, print real[] not null check (cardinality(print) = 128), age int, made_at timestamptz not null default now(),
  primary key(document_id, person_id), foreign key(document_id, person_id) references public.document_people(document_id, person_id) on delete cascade);
create index on private.faceprints(person_id);
create index on private.face_yes(said_by);
alter table private.face_yes enable row level security;
alter table private.faceprints enable row level security;
revoke all on private.face_yes, private.faceprints from public, anon, authenticated, service_role;

-- A mark that moves, or a picture that’s replaced, means those numbers may be someone else’s.
create function private.forget_moved() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from private.faceprints where document_id = new.document_id and person_id = new.person_id; return null; end $$;
create trigger forget_moved after update of file_id, region on document_people for each row when (old.file_id is distinct from new.file_id or old.region is distinct from new.region) execute function private.forget_moved();

create function private.born(p_person uuid) returns table(first date, last date) language sql stable security definer set search_path = '' as $$
  select e.date_from, coalesce(e.date_to, e.date_from) from public.event_people ep join public.events e on e.id = ep.event_id where ep.person_id = p_person and ep.role = 'subject' and e.kind = 'birth' and e.date_from is not null order by e.id limit 1 $$;
-- How old they were in a photo at the youngest. Null when either date isn’t known.
create function private.age_in(p_person uuid, p_from date) returns int language sql stable security definer set search_path = '' as $$ select extract(year from age(p_from, b.last))::int from private.born(p_person) b where p_from is not null $$;
-- Only the person themselves can say yes. For someone who doesn’t use the app, the owner can pass on their yes.
create function private.speaks_for(p_person uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when exists(select 1 from public.members where user_id = auth.uid() and person_id = p_person) then 'self' when private.has_role(array['owner']) then case when exists(select 1 from public.members where person_id = p_person) then 'owner' else 'for them' end end $$;
revoke all on function private.forget_moved(), private.born(uuid), private.age_in(uuid, date), private.speaks_for(uuid) from public;

-- What to show about someone: whether they said yes, from how many photos they’re known, and what the person asking may do.
create function public.face_choice(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare them public.people; said private.face_yes; may text := private.speaks_for(p_person); grown boolean;
begin
  if not private.has_role(array['viewer','editor','owner']) then raise exception using errcode = '42501', message = 'Members only'; end if;
  select * into them from public.people where id = p_person;
  if not found then return null; end if;
  select * into said from private.face_yes where person_id = p_person;
  -- Someone who may be under 18 is never asked.
  grown := coalesce((select b.last <= current_date - interval '18 years' from private.born(p_person) b), true);
  return jsonb_build_object('yes', said.person_id is not null, 'photos', (select count(*) from private.faceprints where person_id = p_person),
    'may', case when may = 'self' and grown or may = 'for them' and grown and them.living_status = 'living' then may end, 'stop', said.person_id is not null and may is not null);
end $$;

create function public.choose_faces(p_person uuid, p_yes boolean) returns void language plpgsql security definer set search_path = '' as $$
declare may jsonb;
begin
  if p_yes is null then raise exception 'Yes or no'; end if;
  may := public.face_choice(p_person);
  if may is null then raise exception 'No such person'; end if;
  if p_yes then
    if may->>'may' is null then raise exception using errcode = '42501', message = 'Only they can say yes'; end if;
    insert into private.face_yes(person_id, said_by) values (p_person, auth.uid()) on conflict do nothing;
  else
    if private.speaks_for(p_person) is null then raise exception using errcode = '42501', message = 'Only they or the owner can stop this'; end if;
    delete from private.face_yes where person_id = p_person;
  end if;
end $$;

-- Who can be recognised, and from how many photos. Without anyone, a phone never downloads what it takes.
create function public.known_faces() returns table(person_id uuid, photos int) language sql stable security definer set search_path = '' as $$
  select y.person_id, (select count(*)::int from private.faceprints f where f.person_id = y.person_id) from private.face_yes y where private.has_role(array['editor','owner']) or exists(select 1 from public.members m where m.user_id = auth.uid() and m.person_id = y.person_id) $$;

create function private.a_print(p_print jsonb) returns real[] language plpgsql immutable set search_path = '' as $$
declare v real[]; size float8;
begin
  if jsonb_typeof(p_print) is distinct from 'array' or jsonb_array_length(p_print) <> 128 then raise exception 'That isn''t a face'; end if;
  select array_agg(x::real order by n), sum(x::float8 ^ 2) into v, size from jsonb_array_elements_text(p_print) with ordinality e(x, n);
  if (size between 0.98 and 1.02) is not true then raise exception 'That isn''t a face'; end if;
  return v;
end $$;

-- Learn from a face someone has confirmed. True when it was kept. p_grown: a person said they’re an adult in it, which is only asked when the dates can’t tell.
create function public.remember_face(p_document uuid, p_person uuid, p_print jsonb, p_grown boolean) returns boolean language plpgsql security definer set search_path = '' as $$
declare v real[] := private.a_print(p_print); years int; self boolean := private.speaks_for(p_person) is not distinct from 'self';
begin
  if not self then perform private.must_edit(); end if;
  if not exists(select 1 from private.face_yes where person_id = p_person) then return false; end if;
  if not exists(select 1 from public.document_people dp join public.documents d on d.id = dp.document_id where dp.document_id = p_document and dp.person_id = p_person and dp.region is not null and dp.file_id is not null and d.kind = 'photo') then return false; end if;
  select private.age_in(p_person, d.date_from) into years from public.documents d where d.id = p_document;
  if years < 18 or (years is null and p_grown is not true) then
    delete from private.faceprints where document_id = p_document and person_id = p_person;
    return false;
  end if;
  insert into private.faceprints(document_id, person_id, print, age) values (p_document, p_person, v, years)
    on conflict (document_id, person_id) do update set print = excluded.print, age = excluded.age, made_at = now();
  -- People change, so a few from each ten years of their life are kept, the newest first.
  delete from private.faceprints f using (select document_id, row_number() over (partition by age / 10 order by made_at desc, document_id) n from private.faceprints where person_id = p_person) x
    where f.person_id = p_person and f.document_id = x.document_id and x.n > 5;
  return true;
end $$;

-- A date that’s added or corrected later can show that someone was a child in a photo.
create function private.forget_children() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.faceprints f using public.documents d where d.id = f.document_id and private.age_in(f.person_id, d.date_from) < 18
    and (new.table_name <> 'documents' or d.id::text = new.after->>'id');
  delete from private.face_yes y where exists(select 1 from private.born(y.person_id) b where b.last > current_date - interval '18 years');
  return null;
end $$;
create trigger forget_children after insert on changes for each row when (new.table_name in ('documents','events','event_people') and new.action <> 'remove') execute function private.forget_children();

-- Who these faces look like. p_faces is a list of faces from one photo, each 128 numbers. Nothing about them is kept.
-- For each that looks like someone: its place in the list, who, and whether it’s sure enough to put the name forward. Otherwise it’s only worth offering first.
-- The two limits come from trying it on the family’s own photos: the same person was 0.54 to 0.82, and two different people 0.37 at most.
create function public.who_looks_like(p_document uuid, p_faces jsonb, p_year int) returns table(face int, person_id uuid, sure boolean) language plpgsql stable security definer set search_path = '' as $$
declare taken date;
begin
  perform private.must_edit();
  if jsonb_typeof(p_faces) is distinct from 'array' or jsonb_array_length(p_faces) > 40 then raise exception 'Too many faces'; end if;
  select coalesce(d.date_from, case when p_year between 1800 and 2200 then make_date(p_year, 12, 31) end) into taken from public.documents d where d.id = p_document and d.kind = 'photo';
  if not found then raise exception 'No such photo'; end if;
  return query
    with asked as (select (n - 1)::int as i, private.a_print(f) as print from jsonb_array_elements(p_faces) with ordinality e(f, n) where jsonb_typeof(f) <> 'null'),
    alike as (select a.i, f.person_id as p, max((select sum(x::float8 * y::float8) from unnest(a.print, f.print) u(x, y))) as score from asked a cross join private.faceprints f
      where not exists(select 1 from public.document_people dp where dp.document_id = p_document and dp.person_id = f.person_id and dp.region is not null)
        -- Never a child, and nobody who wasn’t born yet.
        and coalesce(private.age_in(f.person_id, taken), 18) >= 18 group by 1, 2),
    placed as (select a.*, row_number() over (partition by a.i order by a.score desc, a.p) as best, row_number() over (partition by a.p order by a.score desc, a.i) as theirs, a.score - coalesce((select max(b.score) from alike b where b.i = a.i and b.p <> a.p), 0) as ahead from alike a)
    -- One face is one person, and one person is one face.
    select s.i, s.p, s.score >= 0.45 and s.ahead >= 0.1 from placed s where s.best = 1 and s.theirs = 1 and s.score >= 0.38 order by 1;
end $$;

revoke all on function private.a_print(jsonb), private.forget_children() from public;
revoke all on function public.face_choice(uuid), public.choose_faces(uuid, boolean), public.known_faces(), public.remember_face(uuid, uuid, jsonb, boolean), public.who_looks_like(uuid, jsonb, int) from public, anon, service_role;
grant execute on function public.face_choice(uuid), public.choose_faces(uuid, boolean), public.known_faces(), public.remember_face(uuid, uuid, jsonb, boolean), public.who_looks_like(uuid, jsonb, int) to authenticated;
