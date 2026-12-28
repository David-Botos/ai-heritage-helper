-- Editing by hand: birthdays, deaths, names and relatives, told by someone in the family.
-- A gap is filled at once. What the family told us before is replaced. What a record says is never overwritten:
-- both answers are kept, and the owner is asked which is right.

-- A source made when someone tells the app something. The documents page keeps these together.
alter table documents add column told_in_app boolean not null default false;
-- The life story was written before something in it changed. Rewriting the story clears this.
alter table people add column bio_stale boolean not null default false;
create function private.bio_rewritten() returns trigger language plpgsql set search_path = '' as $$
begin if new.bio_md is distinct from old.bio_md then new.bio_stale := false; end if; return new; end $$;
create trigger bio_rewritten before update on people for each row execute function private.bio_rewritten();

create table family_questions(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('which','wrong')),
  person_id uuid not null references people,
  question text not null,
  said text not null,           -- what the family member told us
  was text,                     -- what the tree says, for 'which'
  event_id uuid references events,
  claim_id uuid references claims,   -- what they told us, as a claim
  proposed jsonb,               -- the event's columns if their answer is taken
  seen jsonb,                   -- those columns when they were asked
  log_id uuid not null references research_log,
  asked_by uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  answer text check (answer in ('kept','taken','done')),
  check (kind <> 'which' or (was is not null and event_id is not null and claim_id is not null and proposed is not null and seen is not null))
);
create index on family_questions(person_id); create index on family_questions(event_id); create index on family_questions(claim_id); create index on family_questions(log_id); create index on family_questions(asked_by);
alter table family_questions enable row level security;
revoke all on family_questions from anon, authenticated, service_role;
grant select on family_questions to authenticated, service_role;
create policy asked_read on family_questions for select to authenticated using (
  (select private.has_role(array['owner'])) or (asked_by = (select auth.uid()) and (select private.has_role(array['editor']))));

create function private.must_edit() returns void language plpgsql security definer set search_path = '' as $$
begin if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if; end $$;
create function private.no(p_message text) returns void language plpgsql set search_path = '' as $$ begin raise exception using errcode = 'FT002', message = p_message; end $$;

-- Add or change one record, and record it.
create function private.add_row(p_set bigint, p_table text, p_row jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cols text; done jsonb;
begin
  select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(p_row) k;
  execute format('insert into public.%1$I as t (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) returning to_jsonb(t) - ''search''', p_table, cols) into done using p_row;
  insert into public.changes(set_id, action, table_name, after) values (p_set, 'add', p_table, done);
  return done;
end $$;
create function private.edit_row(p_set bigint, p_table text, p_id uuid, p_values jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare cols text; was jsonb; done jsonb;
begin
  select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(p_values) k;
  execute format('select to_jsonb(t) - ''search'' from public.%I t where id = $1 for update', p_table) into was using p_id;
  execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where id = $2 returning to_jsonb(t) - ''search''', p_table, cols) into done using p_values, p_id;
  if done is distinct from was then insert into public.changes(set_id, action, table_name, before, after) values (p_set, 'edit', p_table, was, done); end if;
end $$;

create function private.teller() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.display_name from public.members m join public.people p on p.id = m.person_id where m.user_id = auth.uid()), 'Someone in the family') $$;
create function private.today() returns text language sql stable set search_path = '' as $$ select to_char(now() at time zone 'utc', 'FMDD FMMonth YYYY') $$;
create function private.because(p_how text) returns text language sql stable security definer set search_path = '' as $$
  select private.teller() || ' told us in the app on ' || private.today() || '.' || coalesce(' How they know: ' || nullif(btrim(p_how), '') || '.', '') || ' No record checked yet.' $$;
-- The source for what someone told us, linked to the people it's about.
create function private.told(p_set bigint, p_about text, p_words text, p_how text, p_people uuid[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare who text := private.teller(); doc uuid; p uuid;
begin
  doc := (private.add_row(p_set, 'documents', jsonb_build_object('kind', 'interview', 'title', 'What ' || who || ' told us about ' || p_about, 'date_text', private.today(),
    'date_from', (now() at time zone 'utc')::date, 'date_to', (now() at time zone 'utc')::date, 'citation', who || ', family knowledge, told in the app on ' || private.today() || '.', 'originality', 'authored narrative',
    'independence_group', 'FAMILY-' || upper(split_part(who, ' ', 1)), 'rights', 'Family; private', 'transcript', p_words || coalesce(E'\n\nHow they know: ' || nullif(btrim(p_how), ''), ''), 'review_status', 'accepted', 'told_in_app', true))->>'id')::uuid;
  foreach p in array p_people loop perform private.add_row(p_set, 'document_people', jsonb_build_object('document_id', doc, 'person_id', p, 'role', 'subject')); end loop;
  return doc;
end $$;
create function private.new_claim(p_set bigint, p_doc uuid, p_statement text, p_grade text, p_how text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  c := (private.add_row(p_set, 'claims', jsonb_build_object('statement', p_statement, 'grade', p_grade, 'rationale', private.because(p_how)))->>'id')::uuid;
  perform private.add_row(p_set, 'claim_evidence', jsonb_build_object('claim_id', c, 'document_id', p_doc, 'stance', 'supports', 'directness', 'direct', 'quote', p_statement));
  return c;
end $$;
-- Does this rest on anything more than family memory?
create function private.on_record(p_claim uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.claims c where c.id = p_claim and (c.grade = 'proven' or exists(
    select 1 from public.claim_evidence e join public.documents d on d.id = e.document_id where e.claim_id = c.id and e.stance = 'supports' and d.kind <> 'interview'))) $$;
create function private.only_for_event(p_claim uuid, p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_claim is not null and not exists(select 1 from public.events where claim_id = p_claim and id <> p_event) and not exists(select 1 from public.parent_child where claim_id = p_claim) and not exists(select 1 from public.partnerships where claim_id = p_claim)
    and not exists(select 1 from public.person_names where claim_id = p_claim) and not exists(select 1 from public.person_facts where claim_id = p_claim) and not exists(select 1 from public.close_ties where claim_id = p_claim) $$;
create function private.life_words(p_name text, p_kind text, p_date text, p_place uuid) returns text language sql stable security definer set search_path = '' as $$
  select p_name || case p_kind when 'birth' then ' was born' else case when p_date is null and p_place is null then ' has died' else ' died' end end
    || coalesce(case when p_date ~ '^\d{1,2} [A-Z]' then ' on ' when p_date ~ '^(\d{4}|[A-Z])' then ' in ' else ' ' end || p_date, '') || coalesce((select ' in ' || name from public.places where id = p_place), '') $$;
create function private.ask(p_set bigint, p_kind text, p_person uuid, p_question text, p_said text, p_more jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare log uuid;
begin
  log := (private.add_row(p_set, 'research_log', jsonb_build_object('person_id', p_person, 'question', p_question, 'query', 'Told in the app', 'outcome', private.teller() || ' says: ' || p_said || coalesce('. The tree says: ' || (p_more->>'was'), ''),
    'next_step', case p_kind when 'which' then 'The owner can settle this under What changed. A record that decides it would be better still' else 'Find out what is right, then correct it' end))->>'id')::uuid;
  perform private.add_row(p_set, 'family_questions', coalesce(p_more, '{}') || jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'kind', p_kind, 'person_id', p_person, 'question', p_question, 'said', p_said, 'log_id', log, 'asked_by', auth.uid()));
end $$;
create function private.stale(p_set bigint, p_person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin if exists(select 1 from public.people where id = p_person and bio_md is not null and not bio_stale) then perform private.edit_row(p_set, 'people', p_person, '{"bio_stale":true}'); end if; end $$;

-- A birth or a death. Any part of the date may be missing. p_seen is what the page showed: the event's id, date_text and place_id.
-- Gives back the number of the save, and whether the owner has to settle it. The save is null if the tree says that already.
create function public.save_life_event(p_person uuid, p_kind text, p_year int, p_month int, p_day int, p_about boolean, p_place uuid, p_place_name text, p_how text, p_seen jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who public.people; e public.events; set_no bigint; doc uuid; claim uuid; ntext text; nfrom date; nto date; efrom date; eto date; place uuid := p_place; place_text text := nullif(btrim(p_place_name), '');
  dated boolean := p_year is not null or p_month is not null; backed boolean; known_date boolean; inside boolean; overlap boolean;
  date_new boolean; date_ask boolean; place_new boolean; place_ask boolean; replaced boolean; vals jsonb := '{}'; words text; other date; what text;
begin
  perform private.must_edit();
  if p_kind is null or p_kind not in ('birth','death') then raise exception 'A birth or a death'; end if;
  select * into who from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if length(p_how) > 500 or length(place_text) > 120 then perform private.no('That’s too long.'); end if;

  if (p_year is not null and p_year not between 1000 and 2200) or p_month not between 1 and 12 or p_day not between 1 and 31 or (p_day is not null and p_month is null) then perform private.no('That isn’t a real date.'); end if;
  if dated then
    begin
      if p_day is not null then nfrom := make_date(coalesce(p_year, 2000), p_month, p_day); nto := nfrom;
      elsif p_month is not null then nfrom := make_date(coalesce(p_year, 2000), p_month, 1); nto := (nfrom + interval '1 month - 1 day')::date;
      else nfrom := make_date(p_year, 1, 1); nto := make_date(p_year, 12, 31); end if;
    exception when others then perform private.no('That isn’t a real date.'); end;
    ntext := concat_ws(' ', case when p_about then 'about' end, p_day, case when p_month is not null then to_char(nfrom, 'FMMonth') end, p_year);
    if p_year is null then nfrom := null; nto := null; end if;
    if nfrom > (now() at time zone 'utc')::date + 1 then perform private.no('That date hasn’t happened yet.'); end if;
    select case p_kind when 'death' then x.date_from else coalesce(x.date_to, x.date_from) end into other from public.event_people ep join public.events x on x.id = ep.event_id
      where ep.person_id = p_person and ep.role = 'subject' and x.kind = case p_kind when 'birth' then 'death' else 'birth' end and x.date_from is not null limit 1;
    if (p_kind = 'death' and nto < other) or (p_kind = 'birth' and nfrom > other) then perform private.no('That would put the death before the birth. Check the year.'); end if;
  end if;

  select x.* into e from public.event_people ep join public.events x on x.id = ep.event_id where ep.person_id = p_person and ep.role = 'subject' and x.kind = p_kind order by x.date_from is null, x.id limit 1;
  if e.id::text is distinct from p_seen->>'id' or e.date_text is distinct from p_seen->>'date_text' or e.place_id::text is distinct from p_seen->>'place_id' then
    perform private.no('Someone changed this while you had it open. Close this and look at what it says now.');
  end if;
  if p_kind = 'birth' and not dated and place is null and place_text is null then perform private.no('Give at least a year, a month or a place.'); end if;
  if place is not null and not exists(select 1 from public.places where id = place) then raise exception 'No such place'; end if;
  if place is null and place_text is not null then select id into place from public.places where lower(name) = lower(place_text) order by lat is null limit 1; end if;

  -- What is new, and does any of it go against a record?
  backed := private.on_record(e.claim_id);
  known_date := e.date_text is not null or e.date_from is not null;
  efrom := e.date_from; eto := coalesce(e.date_to, case when e.date_text ~ '\d{4}$' and e.date_text !~ '^\d{1,2} ' and extract(day from e.date_from) = 1 then (e.date_from + case when e.date_text ~ '[A-Z][a-z]+ \d{4}$' then interval '1 month' else interval '1 year' end - interval '1 day')::date end, e.date_from);
  inside := coalesce(nfrom >= efrom and nto <= eto, false); overlap := coalesce(nfrom <= eto and nto >= efrom, false);
  date_new := dated and (ntext is distinct from e.date_text);
  -- Beside a record, a vaguer or overlapping date agrees with it, and only a sharper one adds anything.
  if backed and known_date and overlap and (not inside or (nfrom = efrom and nto = eto)) then date_new := false; end if;
  date_ask := date_new and backed and known_date and not inside;
  place_new := (place is not null or place_text is not null) and (place is null or place is distinct from e.place_id);
  place_ask := place_new and backed and e.place_id is not null;
  if e.id is not null and not date_new and not place_new then return jsonb_build_object('save', null, 'asked', false); end if;
  replaced := e.id is not null and ((date_new and not date_ask and known_date and not inside) or (place_new and not place_ask and e.place_id is not null));

  what := case p_kind when 'birth' then 'birth' else 'death' end;
  set_no := private.start_change(case when date_ask or place_ask then private.teller() || ' has another answer for the ' || what || ' of ' || who.display_name when e.id is null then 'Added the ' || what || ' of ' || who.display_name else 'Changed the ' || what || ' of ' || who.display_name end);
  if place is null and place_text is not null then place := (private.add_row(set_no, 'places', jsonb_build_object('name', place_text))->>'id')::uuid; end if;
  words := private.life_words(who.display_name, p_kind, ntext, place);
  doc := private.told(set_no, who.display_name || '’s ' || what, words, p_how, array[p_person]);

  if e.id is null then
    claim := private.new_claim(set_no, doc, words, 'probable', p_how);
    e.id := (private.add_row(set_no, 'events', jsonb_build_object('kind', p_kind, 'date_text', ntext, 'date_from', nfrom, 'date_to', nto, 'place_id', place, 'claim_id', claim))->>'id')::uuid;
    perform private.add_row(set_no, 'event_people', jsonb_build_object('event_id', e.id, 'person_id', p_person, 'role', 'subject'));
  else
    if date_new and not date_ask then vals := vals || jsonb_build_object('date_text', ntext, 'date_from', nfrom, 'date_to', nto); end if;
    if place_new and not place_ask then vals := vals || jsonb_build_object('place_id', place); end if;
    if vals <> '{}' then
      words := private.life_words(who.display_name, p_kind, coalesce(vals->>'date_text', e.date_text), coalesce((vals->>'place_id')::uuid, e.place_id));
      if e.claim_id is null or (replaced and not backed) then
        claim := private.new_claim(set_no, doc, words, 'probable', p_how);
        vals := vals || jsonb_build_object('claim_id', claim);
        if private.only_for_event(e.claim_id, e.id) then perform private.edit_row(set_no, 'claims', e.claim_id, '{"grade":"disproven"}'); end if;
      else
        if not (date_ask or place_ask) then perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', e.claim_id, 'document_id', doc, 'stance', 'supports', 'directness', 'direct', 'quote', private.life_words(who.display_name, p_kind, ntext, place))); end if;
        if not backed and private.only_for_event(e.claim_id, e.id) then perform private.edit_row(set_no, 'claims', e.claim_id, jsonb_build_object('statement', words)); end if;
      end if;
      perform private.edit_row(set_no, 'events', e.id, vals);
    end if;
    if date_ask or place_ask then
      words := private.life_words(who.display_name, p_kind, case when date_ask then ntext end, case when place_ask then place end);
      claim := private.new_claim(set_no, doc, words, 'possible', p_how);
      perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', e.claim_id, 'document_id', doc, 'stance', 'contradicts', 'directness', 'direct', 'quote', words));
      select x.* into e from public.events x where x.id = e.id;
      perform private.ask(set_no, 'which', p_person, case p_kind when 'birth' then case when date_ask then 'When' else 'Where' end || ' was ' || who.display_name || ' born?' else case when date_ask then 'When' else 'Where' end || ' did ' || who.display_name || ' die?' end, words,
        jsonb_build_object('was', private.life_words(who.display_name, p_kind, e.date_text, e.place_id), 'event_id', e.id, 'claim_id', claim,
          'proposed', case when date_ask then jsonb_build_object('date_text', ntext, 'date_from', nfrom, 'date_to', nto) else '{}' end || case when place_ask then jsonb_build_object('place_id', place) else '{}' end,
          'seen', jsonb_build_object('date_text', e.date_text, 'place_id', e.place_id)));
    end if;
  end if;
  if p_kind = 'death' and who.living_status <> 'deceased' then perform private.edit_row(set_no, 'people', p_person, '{"living_status":"deceased"}'); perform private.stale(set_no, p_person);
  elsif replaced then perform private.stale(set_no, p_person); end if;
  return jsonb_build_object('save', set_no, 'asked', date_ask or place_ask);
end $$;

-- The name the tree shows. The old one is kept, so a search still finds it.
create function public.rename_person(p_person uuid, p_name text, p_seen text) returns bigint language plpgsql security definer set search_path = '' as $$
declare who public.people; set_no bigint; name text := regexp_replace(btrim(p_name), '\s+', ' ', 'g');
begin
  perform private.must_edit();
  select * into who from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if who.display_name is distinct from p_seen then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
  if name is null or length(name) not between 1 and 120 then perform private.no('Give a name, up to 120 letters.'); end if;
  if name = who.display_name then return null; end if;
  set_no := private.start_change('Changed the name ' || who.display_name || ' to ' || name);
  perform private.edit_row(set_no, 'people', p_person, jsonb_build_object('display_name', name));
  if not exists(select 1 from public.person_names n where n.person_id = p_person and n.as_written = who.display_name) then
    perform private.add_row(set_no, 'person_names', jsonb_build_object('person_id', p_person, 'kind', 'variant', 'as_written', who.display_name));
  end if;
  perform private.stale(set_no, p_person);
  return set_no;
end $$;

-- Another name for someone. A second answer for the name at birth goes to the owner if a record gave the first.
create function public.add_name(p_person uuid, p_kind text, p_name text, p_surname text, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who public.people; had public.person_names; set_no bigint; doc uuid; claim uuid; name text := regexp_replace(btrim(p_name), '\s+', ' ', 'g'); words text; vals jsonb; ask boolean := false;
begin
  perform private.must_edit();
  if p_kind is null or p_kind not in ('known as','birth','variant','also known as') then raise exception 'No such kind of name'; end if;
  select * into who from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if name is null or length(name) not between 1 and 120 or length(p_surname) > 60 or length(p_how) > 500 then perform private.no('Give a name, up to 120 letters.'); end if;
  if exists(select 1 from public.person_names n where n.person_id = p_person and lower(n.as_written) = lower(name) and (n.kind = p_kind or p_kind <> 'birth')) or (p_kind <> 'birth' and lower(name) = lower(who.display_name)) then perform private.no('That name is already here.'); end if;
  if p_kind = 'birth' then select * into had from public.person_names n where n.person_id = p_person and n.kind = 'birth' order by n.id limit 1; end if;
  words := case p_kind when 'birth' then who.display_name || ' was born ' || name when 'variant' then who.display_name || '’s name is also written ' || name else who.display_name || ' is also known as ' || name end;
  ask := had.id is not null and private.on_record(had.claim_id);
  set_no := private.start_change(case when ask then private.teller() || ' has another answer for the birth name of ' || who.display_name else 'Added a name for ' || who.display_name || ': ' || name end);
  if ask then
    perform private.ask(set_no, 'wrong', p_person, 'What was ' || who.display_name || '’s name at birth?', words || '. A record gives ' || coalesce(had.as_written, concat_ws(' ', had.given, had.surname)), null);
  else
    doc := private.told(set_no, who.display_name || '’s names', words, p_how, array[p_person]);
    claim := private.new_claim(set_no, doc, words, 'probable', p_how);
    vals := jsonb_build_object('person_id', p_person, 'kind', p_kind, 'as_written', name, 'surname', case when p_kind = 'birth' then nullif(btrim(p_surname), '') end, 'claim_id', claim);
    if had.id is null then perform private.add_row(set_no, 'person_names', vals); else perform private.edit_row(set_no, 'person_names', had.id, (vals || jsonb_build_object('given', null)) - 'person_id'); end if;
  end if;
  return jsonb_build_object('save', set_no, 'asked', ask);
end $$;

-- A parent, sibling, partner or child: someone already in the tree (p_existing) or someone new (p_name).
-- p_with: for a sibling, the parents they share. For a child, their other parent if known.
create function public.add_relative(p_person uuid, p_relation text, p_existing uuid, p_name text, p_living text, p_with uuid[], p_kind text, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who public.people; them uuid := p_existing; their text; name text := regexp_replace(btrim(p_name), '\s+', ' ', 'g'); set_no bigint; doc uuid; links jsonb := '[]'; l record; withs uuid[] := coalesce(p_with, '{}'); words text; n text; bond text;
begin
  perform private.must_edit();
  if p_relation is null or p_relation not in ('parent','sibling','partner','child') then raise exception 'No such relation'; end if;
  if p_relation = 'partner' and (p_kind is null or p_kind not in ('marriage','divorced','partner')) then raise exception 'No such kind of couple'; end if;
  select * into who from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if length(p_how) > 500 then perform private.no('That’s too long.'); end if;
  if them = p_person then perform private.no('That’s the same person.'); end if;
  if them is not null then select display_name into their from public.people where id = them for update; if not found then raise exception 'No such person'; end if;
  elsif name is null or length(name) not between 1 and 120 then perform private.no('Give a name, or a few words such as “Rosa’s sister”.');
  elsif p_living is null or p_living not in ('living','deceased','unknown') then raise exception 'Living, deceased or unknown';
  else their := name; end if;

  if p_relation = 'sibling' then
    if cardinality(withs) = 0 then perform private.no('Choose at least one parent they share.'); end if;
    if exists(select 1 from unnest(withs) w where not exists(select 1 from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id = p_person and pc.parent_id = w and c.grade <> 'disproven')) then raise exception 'Not a parent of theirs'; end if;
  elsif p_relation = 'child' then
    if cardinality(withs) > 1 or p_person = any(withs) or exists(select 1 from unnest(withs) w where not exists(select 1 from public.partnerships where (person_a = p_person and person_b = w) or (person_b = p_person and person_a = w))) then raise exception 'Not their partner'; end if;
    withs := array[p_person] || withs;
  elsif cardinality(withs) > 0 then raise exception 'Nobody else is part of that'; end if;

  -- Add only what isn't linked yet, never a third parent, and never someone as their own ancestor.
  for l in select w.parent, w.child from (select them as parent, p_person as child where p_relation = 'parent' union all select x, them from unnest(withs) x where p_relation in ('sibling','child')) w loop
    if l.parent is not null and l.child is not null then
      if exists(select 1 from public.parent_child where parent_id = l.parent and child_id = l.child) then continue; end if;
      if l.parent = l.child or exists(with recursive up(id) as (select l.parent union select pc.parent_id from public.parent_child pc join up on pc.child_id = up.id) select 1 from up where id = l.child) then perform private.no('That would make someone their own ancestor.'); end if;
    end if;
    links := links || jsonb_build_object('parent', l.parent, 'child', l.child);
  end loop;
  for l in select x->>'child' as child, count(*) as adding from jsonb_array_elements(links) x group by 1 loop
    if l.child is not null and l.adding + (select count(*) from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id = l.child::uuid and c.grade <> 'disproven') > 2 then
      perform private.no((select display_name from public.people where id = l.child::uuid) || ' already has two parents here. If one is wrong, use “Something’s not right”.');
    end if;
  end loop;
  if (p_relation <> 'partner' and jsonb_array_length(links) = 0) or (p_relation = 'partner' and them is not null and exists(select 1 from public.partnerships where person_a = least(p_person, them) and person_b = greatest(p_person, them))) then perform private.no('They’re already linked that way.'); end if;

  set_no := private.start_change(case when p_existing is null then 'Added ' else 'Linked ' end || their || case p_relation when 'parent' then ', a parent of ' when 'sibling' then ', a brother or sister of ' when 'partner' then ', a partner of ' else ', a child of ' end || who.display_name);
  if them is null then them := (private.add_row(set_no, 'people', jsonb_build_object('id', gen_random_uuid(), 'display_name', name, 'living_status', p_living, 'created_at', now(), 'bio_stale', false))->>'id')::uuid; end if;
  bond := case p_kind when 'marriage' then their || ' and ' || who.display_name || ' married' when 'divorced' then their || ' and ' || who.display_name || ' were married, and have divorced' else their || ' and ' || who.display_name || ' are a couple' end;
  words := case p_relation when 'parent' then their || ' is a parent of ' || who.display_name when 'sibling' then their || ' is a brother or sister of ' || who.display_name when 'partner' then bond else their || ' is a child of ' || who.display_name end;
  doc := private.told(set_no, who.display_name || '’s family', words, p_how, array[p_person, them]);
  if p_relation = 'partner' then
    perform private.add_row(set_no, 'partnerships', jsonb_build_object('id', gen_random_uuid(), 'person_a', least(p_person, them), 'person_b', greatest(p_person, them), 'kind', p_kind, 'claim_id', private.new_claim(set_no, doc, bond, 'probable', p_how)));
  else
    for l in select coalesce((x->>'parent')::uuid, them) as parent, coalesce((x->>'child')::uuid, them) as child from jsonb_array_elements(links) x loop
      select a.display_name || ' is a parent of ' || b.display_name into n from public.people a, public.people b where a.id = l.parent and b.id = l.child;
      perform private.add_row(set_no, 'parent_child', jsonb_build_object('parent_id', l.parent, 'child_id', l.child, 'kind', 'biological', 'claim_id', private.new_claim(set_no, doc, n, 'probable', p_how)));
    end loop;
  end if;
  return jsonb_build_object('save', set_no, 'person', them);
end $$;

-- “Something’s not right”, for when they don't know what is.
create function public.say_wrong(p_person uuid, p_text text) returns bigint language plpgsql security definer set search_path = '' as $$
declare who text; set_no bigint;
begin
  perform private.must_edit();
  select display_name into who from public.people where id = p_person;
  if not found then raise exception 'No such person'; end if;
  if nullif(btrim(p_text), '') is null or length(p_text) > 1000 then perform private.no('Write what’s wrong, up to 1,000 letters.'); end if;
  set_no := private.start_change('Said something’s not right about ' || who);
  perform private.ask(set_no, 'wrong', p_person, 'What’s not right about ' || who || '?', btrim(p_text), null);
  return set_no;
end $$;

-- The owner settles a question. Taking the family's answer keeps the record beside it as evidence against.
create function public.settle_question(p_question uuid, p_answer text) returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.family_questions; e public.events; set_no bigint; x record; name text; full_words text;
begin
  if not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'Only the owner can settle this'; end if;
  select * into q from public.family_questions where id = p_question for update;
  if not found then raise exception 'No such question'; end if;
  if q.answer is not null then perform private.no('This has already been settled.'); end if;
  if p_answer is null or (q.kind = 'which' and p_answer not in ('kept','taken')) or (q.kind = 'wrong' and p_answer <> 'done') then raise exception 'No such answer'; end if;
  set_no := private.start_change(case p_answer when 'taken' then 'Took the family’s answer: ' || q.said when 'kept' then 'Kept what the record says: ' || q.was else 'Dealt with: ' || q.question end);
  if q.kind = 'which' and p_answer = 'taken' then
    select * into e from public.events where id = q.event_id for update;
    if exists(select 1 from jsonb_object_keys(q.proposed) k where k in ('date_text','place_id') and to_jsonb(e)->k is distinct from q.seen->k) then perform private.no('This has changed since. Look at what the tree says now.'); end if;
    select display_name into name from public.people where id = q.person_id;
    full_words := private.life_words(name, e.kind, coalesce(q.proposed->>'date_text', e.date_text), coalesce((q.proposed->>'place_id')::uuid, e.place_id));
    perform private.edit_row(set_no, 'claims', q.claim_id, jsonb_build_object('statement', full_words, 'grade', 'probable', 'rationale', (select rationale from public.claims where id = q.claim_id) || ' ' || private.teller() || ' chose this over the record on ' || private.today() || '.'));
    for x in select document_id, directness, quote from public.claim_evidence where claim_id = e.claim_id and stance = 'supports' and document_id not in (select document_id from public.claim_evidence where claim_id = q.claim_id) loop
      perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', q.claim_id, 'document_id', x.document_id, 'stance', 'contradicts', 'directness', x.directness, 'quote', x.quote));
    end loop;
    if private.only_for_event(e.claim_id, e.id) then perform private.edit_row(set_no, 'claims', e.claim_id, '{"grade":"unresolved"}'); end if;
    perform private.edit_row(set_no, 'events', e.id, q.proposed || jsonb_build_object('claim_id', q.claim_id));
    perform private.stale(set_no, q.person_id);
  elsif q.kind = 'which' then perform private.edit_row(set_no, 'claims', q.claim_id, '{"grade":"unresolved"}');
  end if;
  perform private.edit_row(set_no, 'research_log', q.log_id, jsonb_build_object('next_step', null, 'outcome', (select outcome from public.research_log where id = q.log_id) || '. Settled by ' || private.teller() || ' on ' || private.today() || case p_answer when 'taken' then ': the family’s answer' when 'kept' then ': the record' else '' end));
  perform private.edit_row(set_no, 'family_questions', q.id, jsonb_build_object('answer', p_answer));
  return set_no;
end $$;

-- Only the last six can be called from outside.
do $$ declare f text; begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bio_rewritten','must_edit','no','add_row','edit_row','teller','today','because','told','new_claim','on_record','only_for_event','life_words','ask','stale') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f); end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('save_life_event','rename_person','add_name','add_relative','say_wrong','settle_question') loop
    execute format('revoke all on function %s from public, anon, service_role', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
