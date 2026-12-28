-- Photos, papers and memories added in the app, who is in them, and the research helper's questions.

alter table documents
  add column uploaded_by uuid references auth.users on delete set null,
  -- Waiting for Claude to read it. This says nothing about whether it's ours: review_status does.
  add column to_read boolean not null default false,
  -- A memory in someone's own words (the transcript), and who told it.
  add column memory_by text;
create index on documents(uploaded_by);
create index on documents(to_read) where to_read;

-- What only family knows about a document or a person. Asked of whoever added it, or of anyone who can edit when asked_of is empty.
create table helper_questions(
  id uuid primary key default gen_random_uuid(),
  document_id uuid references documents,
  person_id uuid references people,
  question text not null check (length(question) between 5 and 300),
  topic text,                                -- 'birth' is answered with the birthday form, and goes away once a date is saved
  made_with text not null default 'claude' check (made_with in ('app','claude')),
  asked_of uuid references auth.users on delete set null,
  passed uuid[] not null default '{}',       -- those who said to ask someone else
  state text check (state in ('answered','unknown')),
  answer text,
  answered_by uuid references auth.users on delete set null,
  answer_document_id uuid references documents,
  used boolean not null default false,       -- Claude has taken the answer into account
  sort int not null default 0,               -- among those asked together
  created_at timestamptz not null default now(),
  check (state is distinct from 'answered' or (answer is not null and answer_document_id is not null)),
  check (topic is distinct from 'birth' or person_id is not null)
);
create index on helper_questions(document_id); create index on helper_questions(person_id); create index on helper_questions(asked_of); create index on helper_questions(answered_by); create index on helper_questions(answer_document_id);
alter table helper_questions enable row level security;
revoke all on helper_questions from anon, authenticated, service_role;
grant select on helper_questions to authenticated, service_role;
create policy editors_read on helper_questions for select to authenticated using ((select private.has_role(array['editor','owner'])));

-- A question Claude has about an upload goes to whoever added it first.
create function private.ask_uploader() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.made_with = 'claude' and new.asked_of is null and new.passed = '{}' and new.state is null then select uploaded_by into new.asked_of from public.documents where id = new.document_id; end if;
  return new;
end $$;
create trigger ask_uploader before insert on helper_questions for each row execute function private.ask_uploader();

-- What the person signed in could answer now, oldest first.
create function public.open_questions() returns setof public.helper_questions language sql stable security invoker set search_path = '' as $$
  select * from public.helper_questions q where q.state is null and (q.asked_of is null or q.asked_of = (select auth.uid())) and not coalesce((select auth.uid()) = any(q.passed), false)
    and not (q.topic is not distinct from 'birth' and exists(select 1 from public.event_people ep join public.events e on e.id = ep.event_id where ep.person_id = q.person_id and ep.role = 'subject' and e.kind = 'birth' and e.date_text is not null))
  order by q.created_at, q.sort, q.id $$;

create function private.read_date(p_year int, p_month int, p_day int, p_about boolean, out said text, out first date, out last date) language plpgsql stable set search_path = '' as $$
begin
  if p_year is null and p_month is null and p_day is null then return; end if;
  if p_year is null then perform private.no('Give the year too, or leave the date empty.'); end if;
  if p_year not between 1000 and 2200 or p_month not between 1 and 12 or p_day not between 1 and 31 or (p_day is not null and p_month is null) then perform private.no('That isn’t a real date.'); end if;
  begin
    first := make_date(p_year, coalesce(p_month, 1), coalesce(p_day, 1));
  exception when others then perform private.no('That isn’t a real date.'); end;
  last := case when p_day is not null then first when p_month is not null then (first + interval '1 month - 1 day')::date else make_date(p_year, 12, 31) end;
  if first > (now() at time zone 'utc')::date + 1 then perform private.no('That date hasn’t happened yet.'); end if;
  said := concat_ws(' ', case when p_about then 'about' end, p_day, case when p_month is not null then to_char(first, 'FMMonth') end, p_year);
end $$;

create function private.name_list(p_people uuid[]) returns text language sql stable security definer set search_path = '' as $$
  select case when count(*) = 0 then null when count(*) = 1 then min(n) when count(*) <= 4 then string_agg(n, ', ' order by o) filter (where o < c) || ' and ' || min(n) filter (where o = c) else string_agg(n, ', ' order by o) filter (where o <= 3) || ' and others' end
  from (select p.display_name as n, row_number() over (order by u.o) as o, count(*) over () as c from unnest(p_people) with ordinality u(id, o) join public.people p on p.id = u.id) x $$;

create function private.ask_helper(p_set bigint, p_document uuid, p_person uuid, p_question text, p_topic text) returns void language sql security definer set search_path = '' as $$
  select private.add_row(p_set, 'helper_questions', jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'sort', (select count(*) from public.helper_questions where document_id = p_document), 'document_id', p_document, 'person_id', p_person, 'question', p_question, 'topic', p_topic,
    'made_with', 'app', 'asked_of', auth.uid(), 'passed', '{}'::uuid[], 'used', false)) $$;
-- One birthday question per document, for the first person in it without one. Nobody's birthday is asked about twice.
create function private.ask_birthday(p_set bigint, p_document uuid, p_people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare who record;
begin
  if exists(select 1 from public.helper_questions where document_id = p_document and topic = 'birth') then return; end if;
  select p.id, p.display_name into who from unnest(p_people) with ordinality u(id, o) join public.people p on p.id = u.id
    where not exists(select 1 from public.helper_questions h where h.person_id = p.id and h.topic = 'birth')
      and not exists(select 1 from public.event_people ep join public.events e on e.id = ep.event_id where ep.person_id = p.id and ep.role = 'subject' and e.kind = 'birth' and e.date_text is not null) order by u.o limit 1;
  if found then perform private.ask_helper(p_set, p_document, who.id, 'Do you know when ' || who.display_name || ' was born? Even the decade helps.', 'birth'); end if;
end $$;

create function private.these_people(p_people uuid[]) returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare list uuid[];
begin
  select coalesce(array_agg(id order by o), '{}') into list from (select id, min(o) as o from unnest(p_people) with ordinality u(id, o) group by id) x;
  if cardinality(list) > 40 or exists(select 1 from unnest(list) i where not exists(select 1 from public.people where id = i)) then raise exception 'No such person'; end if;
  return list;
end $$;

-- A photo or paper from someone's phone. The pictures follow, through add_page with this save's number, so one undo takes back all of it.
create function public.add_document(p_kind text, p_title text, p_year int, p_month int, p_day int, p_about boolean, p_place uuid, p_place_name text, p_people uuid[], p_unsure boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare set_no bigint; doc uuid; who text := private.teller(); d record; list uuid[]; place uuid := p_place; place_text text := nullif(btrim(p_place_name), ''); title text := nullif(regexp_replace(btrim(p_title), '\s+', ' ', 'g'), ''); i uuid; q text;
begin
  perform private.must_edit();
  if p_kind is null or p_kind not in ('photo','letter','certificate','newspaper','obituary','military','immigration','census','other') then raise exception 'No such kind'; end if;
  if length(title) > 200 or length(place_text) > 120 then perform private.no('That’s too long.'); end if;
  list := private.these_people(p_people);
  d := private.read_date(p_year, p_month, p_day, p_about);
  if place is not null and not exists(select 1 from public.places where id = place) then raise exception 'No such place'; end if;
  if place is null and place_text is not null then select id into place from public.places where lower(name) = lower(place_text) order by lat is null limit 1; end if;
  title := coalesce(title, initcap(case p_kind when 'other' then 'Paper' when 'newspaper' then 'Newspaper cutting' when 'military' then 'Military paper' when 'immigration' then 'Immigration paper' else p_kind end));
  if nullif(btrim(p_title), '') is null then title := upper(left(title, 1)) || lower(substr(title, 2)) || coalesce(case p_kind when 'photo' then ' of ' else ' about ' end || private.name_list(list), ' added by ' || who); end if;

  set_no := private.start_change('Added “' || title || '”');
  if place is null and place_text is not null then place := (private.add_row(set_no, 'places', jsonb_build_object('name', place_text))->>'id')::uuid; end if;
  doc := (private.add_row(set_no, 'documents', jsonb_build_object('id', gen_random_uuid(), 'kind', p_kind, 'title', title, 'date_text', d.said, 'date_from', d.first, 'date_to', d.last, 'place_id', place,
    'citation', case p_kind when 'photo' then 'Photo' else 'Paper' end || ' added in the app by ' || who || ', ' || private.today() || '.', 'originality', 'image supplied by family', 'independence_group', 'UPLOAD-' || upper(left(gen_random_uuid()::text, 8)),
    'rights', 'Family; private', 'review_status', case when p_unsure then 'lead' else 'accepted' end, 'told_in_app', false, 'uploaded_by', auth.uid(), 'to_read', true))->>'id')::uuid;
  foreach i in array list loop perform private.add_row(set_no, 'document_people', jsonb_build_object('document_id', doc, 'person_id', i, 'role', 'subject')); end loop;

  -- Three at a time are shown, so the most useful come first.
  foreach q in array case
    when p_kind = 'photo' then array['Is anything written on the back?', case when d.said is null and place is null then 'Do you know roughly when or where it was taken?' when d.said is null then 'Do you know roughly when it was taken?' when place is null then 'Do you know where it was taken?' end, 'Who took it, or whose album is it from?']
    when p_kind = 'letter' then array['Who wrote it, and to whom?', 'Which language is it in, if it isn’t English?', 'Who has the original?']
    when p_kind in ('newspaper','obituary') then array[case when d.said is null then 'Which newspaper is it from, and roughly when?' else 'Which newspaper is it from?' end, 'Who kept it?']
    when p_kind = 'other' then array['What is it, and where did it come from?', 'Who has the original?']
    else array['Who has the original?', 'Do you know anything about it that it doesn’t say?'] end loop
    if q is not null then perform private.ask_helper(set_no, doc, null, q, null); end if;
  end loop;
  perform private.ask_birthday(set_no, doc, list);
  return jsonb_build_object('save', set_no, 'document', doc);
end $$;

-- As before, and now: pages can follow a new document in the same save, and a page added to an older one puts it in the queue to be read.
create or replace function public.add_page(p_document uuid, p_page int, p_path text, p_mime text, p_sha256 text, p_width int, p_height int, p_set bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare doc public.documents; page public.document_files; set_no bigint := p_set;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document;
  if not found then raise exception 'No such document'; end if;
  -- A missing value makes the whole check unknown, which must count as a no.
  if (p_page between 1 and 1000 and p_sha256 ~ '^[0-9a-f]{64}$' and p_mime in ('image/jpeg','image/png','image/webp') and p_width > 0 and p_height > 0 and starts_with(p_path, p_document || '/')) is not true or not exists(select 1 from storage.objects where bucket_id = 'originals' and name = p_path) then
    raise exception 'That page isn''t stored';
  end if;
  if set_no is null then set_no := private.start_change('Added pages to “' || left(doc.title, 300) || '”');
  elsif not exists(select 1 from public.change_sets s where s.id = set_no and s.made_by = auth.uid() and s.undoes is null and s.undone_by is null and s.made_at > now() - interval '1 hour')
    or not exists(select 1 from public.changes c where c.set_id = set_no and ((c.table_name = 'document_files' and c.after->>'document_id' = p_document::text) or (c.table_name = 'documents' and c.action = 'add' and c.after->>'id' = p_document::text)))
    or exists(select 1 from public.changes c where c.set_id = set_no and c.table_name = 'document_files' and c.after->>'document_id' <> p_document::text) then
    raise exception 'Those pages don''t belong together';
  end if;
  perform set_config('family.recorded', 'yes', true);
  insert into public.document_files(document_id, page, bucket, object_path, mime, sha256, width, height) values (p_document, p_page, 'originals', p_path, p_mime, p_sha256, p_width, p_height) returning * into page;
  perform set_config('family.recorded', '', true);
  insert into public.changes(set_id, action, table_name, after) values (set_no, 'add', 'document_files', to_jsonb(page));
  if not doc.to_read then perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('to_read', true, 'uploaded_by', coalesce(doc.uploaded_by, auth.uid()))); end if;
  return set_no;
end $$;

-- Who is in it, and where on the page if they tapped a face: {"x":0.4,"y":0.3}, from the top left.
create function public.tag_person(p_document uuid, p_person uuid, p_page int, p_x float8, p_y float8) returns bigint language plpgsql security definer set search_path = '' as $$
declare called text; who text; was public.document_people; now_is public.document_people; file uuid; spot jsonb; set_no bigint;
begin
  perform private.must_edit();
  select title into called from public.documents where id = p_document for update;
  if not found then raise exception 'No such document'; end if;
  select display_name into who from public.people where id = p_person;
  if not found then raise exception 'No such person'; end if;
  if p_page is not null then
    if (p_x between 0 and 1 and p_y between 0 and 1) is not true then raise exception 'That spot isn''t on the page'; end if;
    select id into file from public.document_files where document_id = p_document and page = p_page;
    if not found then raise exception 'No such page'; end if;
    spot := jsonb_build_object('x', round(p_x::numeric, 4), 'y', round(p_y::numeric, 4));
  end if;
  select * into was from public.document_people where document_id = p_document and person_id = p_person for update;
  if found and (spot is null or (was.file_id is not distinct from file and was.region is not distinct from spot)) then return null; end if;
  set_no := private.start_change(case when was.person_id is null then 'Said ' || who || ' is in “' || called || '”' else 'Marked where ' || who || ' is in “' || called || '”' end);
  if was.person_id is null then
    perform private.add_row(set_no, 'document_people', jsonb_build_object('document_id', p_document, 'person_id', p_person, 'role', 'subject', 'file_id', file, 'region', spot));
    if exists(select 1 from public.documents where id = p_document and uploaded_by = auth.uid() and to_read) then perform private.ask_birthday(set_no, p_document, array[p_person]); end if;
  else
    update public.document_people set file_id = file, region = spot where document_id = p_document and person_id = p_person returning * into now_is;
    insert into public.changes(set_id, action, table_name, before, after) values (set_no, 'edit', 'document_people', to_jsonb(was), to_jsonb(now_is));
  end if;
  return set_no;
end $$;
-- “That isn't them”. The history keeps the link, so it can be put back.
create function public.untag_person(p_document uuid, p_person uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare was public.document_people; set_no bigint;
begin
  perform private.must_edit();
  delete from public.document_people where document_id = p_document and person_id = p_person returning * into was;
  if not found then return null; end if;
  set_no := private.start_change('Said ' || (select display_name from public.people where id = p_person) || ' isn’t in “' || (select title from public.documents where id = p_document) || '”');
  insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'document_people', to_jsonb(was));
  return set_no;
end $$;

-- A memory, kept in the words it was told in.
create function public.add_memory(p_people uuid[], p_text text, p_teller text) returns bigint language plpgsql security definer set search_path = '' as $$
declare list uuid[] := private.these_people(p_people); who text := private.teller(); teller text := coalesce(nullif(regexp_replace(btrim(p_teller), '\s+', ' ', 'g'), ''), private.teller()); set_no bigint; doc uuid; i uuid; title text;
begin
  perform private.must_edit();
  if cardinality(list) = 0 then perform private.no('Say who it’s about.'); end if;
  if nullif(btrim(p_text), '') is null then perform private.no('Write a few words first.'); end if;
  if length(p_text) > 10000 or length(teller) > 120 then perform private.no('That’s too long.'); end if;
  title := 'A memory of ' || private.name_list(list);
  set_no := private.start_change('Wrote down ' || lower(left(title, 1)) || substr(title, 2));
  doc := (private.add_row(set_no, 'documents', jsonb_build_object('id', gen_random_uuid(), 'kind', 'story', 'title', title, 'date_text', private.today(), 'date_from', (now() at time zone 'utc')::date, 'date_to', (now() at time zone 'utc')::date,
    'citation', teller || ', family memory' || case when teller <> who then ', written down by ' || who else '' end || ' in the app on ' || private.today() || '.', 'originality', 'authored narrative', 'independence_group', 'FAMILY-' || upper(split_part(teller, ' ', 1)),
    'rights', 'Family; private', 'transcript', btrim(p_text), 'review_status', 'accepted', 'told_in_app', false, 'uploaded_by', auth.uid(), 'to_read', true, 'memory_by', teller))->>'id')::uuid;
  foreach i in array list loop perform private.add_row(set_no, 'document_people', jsonb_build_object('document_id', doc, 'person_id', i, 'role', 'subject')); end loop;
  return set_no;
end $$;
-- Only whoever wrote it down, or the owner, may change its words.
create function public.edit_memory(p_document uuid, p_text text, p_seen text) returns bigint language plpgsql security definer set search_path = '' as $$
declare was public.documents; set_no bigint;
begin
  perform private.must_edit();
  select * into was from public.documents where id = p_document and memory_by is not null for update;
  if not found then raise exception 'No such memory'; end if;
  if was.uploaded_by is distinct from auth.uid() and not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'Only whoever wrote it down can change it'; end if;
  if was.transcript is distinct from p_seen then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
  if nullif(btrim(p_text), '') is null or length(p_text) > 10000 then perform private.no('Write a few words, up to 10,000 letters.'); end if;
  if btrim(p_text) = was.transcript then return null; end if;
  set_no := private.start_change('Changed the words of ' || lower(left(was.title, 1)) || substr(was.title, 2));
  perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('transcript', btrim(p_text), 'to_read', true));
  return set_no;
end $$;

-- An answer is a source like anything else family tell us. “I don't know” is an answer too, and it isn't asked again.
create function public.answer_question(p_question uuid, p_state text, p_text text) returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.helper_questions; set_no bigint; doc uuid; called text; about uuid[]; words text := btrim(p_text);
begin
  perform private.must_edit();
  select * into q from public.helper_questions where id = p_question for update;
  if not found then raise exception 'No such question'; end if;
  if q.state is not null then perform private.no('Someone has answered this already.'); end if;
  if q.asked_of is distinct from auth.uid() and q.asked_of is not null and not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'This question is for someone else'; end if;
  if p_state is null or p_state not in ('answered','unknown','passed') then raise exception 'No such answer'; end if;
  if p_state = 'answered' and (nullif(words, '') is null or length(words) > 2000) then perform private.no('Write an answer, up to 2,000 letters.'); end if;
  set_no := private.start_change(case p_state when 'answered' then 'Answered: ' when 'unknown' then 'Didn’t know: ' else 'Passed on: ' end || q.question);
  if p_state = 'answered' then
    select title into called from public.documents where id = q.document_id;
    select coalesce(array_agg(person_id), '{}') into about from public.document_people where document_id = q.document_id and q.person_id is null;
    if q.person_id is not null then about := array[q.person_id]; end if;
    doc := private.told(set_no, coalesce('“' || called || '”', (select display_name from public.people where id = q.person_id), 'the family'), q.question || E'\n' || words, null, about);
    perform private.edit_row(set_no, 'helper_questions', q.id, jsonb_build_object('state', 'answered', 'answer', words, 'answered_by', auth.uid(), 'answer_document_id', doc));
  elsif p_state = 'unknown' then perform private.edit_row(set_no, 'helper_questions', q.id, jsonb_build_object('state', 'unknown', 'answered_by', auth.uid()));
  else perform private.edit_row(set_no, 'helper_questions', q.id, jsonb_build_object('asked_of', null, 'passed', array_append(q.passed, auth.uid())));
  end if;
  return set_no;
end $$;

-- Claude can ask questions, and mark answers as used. Otherwise unchanged from 0010_close_ties.sql.
create or replace function public.save_family_changes(p_key uuid, p_note text, p_changes jsonb, p_check boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  open_tables constant text[] := array['people','places','repositories','documents','claims','claim_evidence','person_names','person_facts','parent_child','partnerships','close_ties','events','event_people','document_people','research_log','helper_questions'];
  closed_columns constant text[] := array['id','created_at','searched_at','portrait_path','portrait_document_id','file_id','region'];
  item jsonb; vals jsonb; k text; v jsonb; tbl text; cols text; pk text[]; matched int; n int := 0;
  before_row jsonb; after_row jsonb; refs jsonb := '{}'; results jsonb := '[]'; set_no bigint;
begin
  if not exists(select 1 from public.upload_keys u join public.members m on m.user_id = u.created_by and m.role = 'owner'
                where u.id = p_key and u.can_edit_data and u.revoked_at is null and u.expires_at > now()) then
    raise exception 'This key can''t change family data';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 200 then
    raise exception 'Send a list of 1 to 200 changes';
  end if;
  insert into public.change_sets(key_id, note) values (p_key, p_note) returning id into set_no;

  for item in select value from jsonb_array_elements(p_changes) loop
    n := n + 1;
    tbl := coalesce(item->>'add', item->>'edit');
    if (item ? 'add') = (item ? 'edit') or tbl is null or not tbl = any(open_tables) then
      raise exception 'Change %: say "add" or "edit" with one of: %', n, array_to_string(open_tables, ', ');
    end if;
    vals := case when item ? 'add' then item->'row' else item->'set' end;
    if jsonb_typeof(vals) is distinct from 'object' or vals = '{}' then raise exception 'Change %: there is nothing to save', n; end if;
    select array_agg(a.attname::text) into pk from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = format('public.%I', tbl)::regclass and i.indisprimary;

    for k, v in select key, value from jsonb_each(vals) loop
      if k = any(closed_columns) or (item ? 'edit' and k = any(pk)) or not exists(
        select 1 from pg_catalog.pg_attribute where attrelid = format('public.%I', tbl)::regclass and attname = k and attnum > 0 and not attisdropped and attgenerated = '') then
        raise exception 'Change %: "%" can''t be set on %', n, k, tbl;
      end if;
      if v #>> '{}' ~ '^\$[a-z0-9_]+$' then
        if not refs ? substr(v #>> '{}', 2) then raise exception 'Change %: % isn''t the name of an earlier record', n, v; end if;
        vals := jsonb_set(vals, array[k], refs->substr(v #>> '{}', 2));
      end if;
      if k in ('source_url','iiif_url','url') and jsonb_typeof(v) <> 'null' and v #>> '{}' !~ '^https://' then raise exception 'Change %: links must start with https://', n; end if;
    end loop;
    -- Couples are stored in id order.
    if tbl = 'partnerships' and vals ? 'person_a' and vals ? 'person_b' and (vals->>'person_a')::uuid > (vals->>'person_b')::uuid then
      vals := vals || jsonb_build_object('person_a', vals->'person_b', 'person_b', vals->'person_a');
    end if;
    select string_agg(format('%I', key), ', ') into cols from jsonb_object_keys(vals) key;

    if item ? 'add' then
      before_row := null;
      execute format('insert into public.%1$I as t (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) returning to_jsonb(t) - ''search''', tbl, cols) into after_row using vals;
      if item ? 'as' then
        if item->>'as' !~ '^[a-z0-9_]+$' or refs ? (item->>'as') or not after_row ? 'id' then raise exception 'Change %: "as" must be a new lowercase name, on a record that has an id', n; end if;
        refs := refs || jsonb_build_object(item->>'as', after_row->'id');
      end if;
    else
      if jsonb_typeof(item->'key') is distinct from 'object' or (select array_agg(x order by x) from jsonb_object_keys(item->'key') x) is distinct from (select array_agg(x order by x) from unnest(pk) x) then
        raise exception 'Change %: "key" must hold exactly: %', n, array_to_string(pk, ', ');
      end if;
      execute format('select to_jsonb(t) - ''search'' from public.%I t where to_jsonb(t) @> $1 for update', tbl) into before_row using item->'key';
      if before_row is null then raise exception 'Change %: no such record in %', n, tbl; end if;
      execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where to_jsonb(t) @> $2 returning to_jsonb(t) - ''search''', tbl, cols) into after_row using vals, item->'key';
      get diagnostics matched = row_count;
      if matched <> 1 then raise exception 'Change %: expected one record and found %', n, matched; end if;
    end if;
    insert into public.changes(set_id, action, table_name, before, after) values (set_no, case when item ? 'add' then 'add' else 'edit' end, tbl, before_row, after_row);
    results := results || jsonb_build_object('table', tbl, 'id', after_row->'id');
  end loop;

  if p_check then raise exception using errcode = 'FT001', message = 'These changes would work'; end if;
  return jsonb_build_object('saved', set_no, 'ids', refs, 'records', results);
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('ask_uploader','read_date','name_list','ask_helper','ask_birthday','these_people') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f); end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('open_questions','add_document','tag_person','untag_person','add_memory','edit_memory','answer_question') loop
    execute format('revoke all on function %s from public, anon, service_role', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
