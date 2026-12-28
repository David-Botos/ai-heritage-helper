-- Going through a photo one face at a time: who is this, and when was it taken?

-- How old someone in the photo was, when that’s all anyone remembers. The year follows from it once their birthday is known.
alter table documents add column aged_person_id uuid references people, add column aged int check (aged between 0 and 120);
create index on documents(aged_person_id);
-- Which face a question is about: {"x":0.4,"y":0.3,"w":0.1,"h":0.1,"path":"…"}, from the top left. The path is the picture it was found in.
-- topic 'face' is answered by saying who it is, and 'taken' with a year or an age. Neither needs a document of its own to rest on.
alter table helper_questions add column spot jsonb;
alter table helper_questions drop constraint helper_questions_check;
alter table helper_questions add constraint helper_questions_answered check (state is distinct from 'answered' or (answer is not null and (answer_document_id is not null or topic in ('face','taken'))));
alter table helper_questions add constraint helper_questions_face check (topic is distinct from 'face' or (document_id is not null and page is not null and spot is not null));

-- Several answers in a row are one save, so one undo takes back all of them. Only the two functions below ask for this.
create or replace function private.start_change(p_note text) returns bigint language plpgsql security definer set search_path = '' as $$
declare set_no bigint := nullif(current_setting('family.join', true), '')::bigint;
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  if set_no is not null and exists(select 1 from public.change_sets s where s.id = set_no and s.made_by = auth.uid()) then return set_no; end if;
  insert into public.change_sets(note, made_with, made_by) values (left(p_note, 500), 'app', auth.uid()) returning id into set_no;
  return set_no;
end $$;
-- The save to carry on with, if it’s theirs, about this photo, and recent. Otherwise nothing, and a new one is started.
create function private.carry_on(p_set bigint, p_document uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select s.id from public.change_sets s where s.id = p_set and s.made_by = auth.uid() and s.made_with = 'app' and s.undoes is null and s.undone_by is null and s.made_at > now() - interval '1 hour'
    and exists(select 1 from public.changes c where c.set_id = s.id and (c.after->>'document_id' = p_document::text or (c.table_name = 'documents' and c.after->>'id' = p_document::text))) $$;

create function private.same_face(p_mark jsonb, p_spot jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(abs((p_mark->>'x')::float8 - (p_spot->>'x')::float8) < (p_spot->>'w')::float8 * 0.75 and abs((p_mark->>'y')::float8 - (p_spot->>'y')::float8) < (p_spot->>'h')::float8 * 0.75, false) $$;
revoke all on function private.start_change(text), private.carry_on(bigint, uuid), private.same_face(jsonb, jsonb) from public;
grant execute on function private.same_face(jsonb, jsonb) to authenticated;

-- A photo named by the app says who’s in it, so its name follows.
create function private.photo_title(p_document uuid) returns text language sql stable security definer set search_path = '' as $$
  select 'Photo of ' || private.name_list(array(select dp.person_id from public.document_people dp join public.people p on p.id = dp.person_id left join public.document_files f on f.id = dp.file_id
    where dp.document_id = p_document order by f.page, (dp.region->>'x')::float8, p.display_name)) $$;
revoke all on function private.photo_title(uuid) from public;

-- Someone with a name but no place on the tree gets a record of their own from the start: a friend who’s like family, or a relative nobody can place yet.
-- So there’s one of them, with their photos, whenever more is known. These two kinds only hold a place until the tree joins them.
create function private.holds_place(p_kind text) returns boolean language sql immutable set search_path = '' as $$ select p_kind in ('family, not placed yet','brother or sister, not placed yet') $$;
create function private.add_close(p_set bigint, p_near uuid, p_kind text, p_name text, p_living text) returns uuid language plpgsql security definer set search_path = '' as $$
declare near text; them uuid; words text; doc uuid;
begin
  if p_name is null then perform private.no('Give a name, or a few words such as “Rosa’s sister”.'); end if;
  if p_living is null or p_living not in ('living','deceased','unknown') then raise exception 'Living, deceased or unknown'; end if;
  select display_name into near from public.people where id = p_near;
  if not found then raise exception 'No such person'; end if;
  words := p_name || case p_kind when 'friend' then ' is a friend of ' when 'honorary aunt or uncle' then ' is like an aunt or uncle to ' when 'godparent' then ' is a godparent of ' when 'neighbour' then ' is a neighbour of '
    when 'brother or sister, not placed yet' then ' is a brother or sister of ' when 'family, not placed yet' then ' is family of ' end || near || case when p_kind = 'family, not placed yet' then ', but nobody has said how yet' else '' end;
  if words is null then raise exception 'No such relation'; end if;
  them := (private.add_row(p_set, 'people', jsonb_build_object('id', gen_random_uuid(), 'display_name', p_name, 'living_status', p_living, 'created_at', now(), 'bio_stale', false))->>'id')::uuid;
  doc := private.told(p_set, p_name, words, null, array[p_near, them]);
  perform private.add_row(p_set, 'close_ties', jsonb_build_object('person_id', them, 'close_to_id', p_near, 'kind', p_kind, 'claim_id', private.new_claim(p_set, doc, words, 'probable', null)));
  return them;
end $$;
create function private.now_placed() returns trigger language plpgsql security definer set search_path = '' as $$
declare tie public.close_ties;
begin
  -- An undo puts back exactly what was there.
  if exists(select 1 from public.change_sets where id = new.set_id and (note like 'Undid: %' or note like 'Put back: %')) then return null; end if;
  for tie in select * from public.close_ties c where private.holds_place(c.kind) and exists(
    with recursive kin(id) as (select c.person_id union select case when l.a = kin.id then l.b else l.a end from kin join (select parent_id as a, child_id as b from public.parent_child union all select person_a, person_b from public.partnerships) l on kin.id in (l.a, l.b))
    select 1 from kin where id = c.close_to_id) for update loop
    delete from public.close_ties where person_id = tie.person_id and close_to_id = tie.close_to_id;
    insert into public.changes(set_id, action, table_name, before) values (new.set_id, 'remove', 'close_ties', to_jsonb(tie));
  end loop;
  return null;
end $$;
create trigger now_placed after insert on changes for each row when (new.table_name in ('parent_child','partnerships') and new.action = 'add') execute function private.now_placed();
revoke all on function private.holds_place(text), private.add_close(bigint, uuid, text, text, text), private.now_placed() from public;

-- Who one face is. p_who: 'person' (p_person), 'new' (p_name, and who they are to p_near), 'other' (nobody we need to keep) or 'unknown', which asks the rest of the family.
-- p_spot is null when no face was found and someone is only said to be in the photo.
create function public.name_face(p_document uuid, p_page int, p_spot jsonb, p_who text, p_person uuid, p_name text, p_near uuid, p_relation text, p_with uuid[], p_kind text, p_living text, p_set bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare doc public.documents; file public.document_files; asked public.helper_questions; was public.document_people; set_no bigint; them uuid := p_person; name text := nullif(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ''); found_at jsonb; words text; named boolean; called text;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document and kind = 'photo' for update;
  if not found then raise exception 'No such photo'; end if;
  if p_who is null or p_who not in ('person','new','other','unknown') then raise exception 'No such answer'; end if;
  if length(name) > 120 then perform private.no('That’s too long.'); end if;
  if p_spot is not null then
    select * into file from public.document_files where document_id = p_document and page = p_page and mime like 'image/%';
    if not found then raise exception 'No such page'; end if;
    -- A missing value makes the whole check unknown, which must count as a no.
    if ((p_spot->>'x')::float8 between 0 and 1 and (p_spot->>'y')::float8 between 0 and 1 and (p_spot->>'w')::float8 between 0.001 and 1 and (p_spot->>'h')::float8 between 0.001 and 1) is not true then raise exception 'That spot isn''t on the page'; end if;
    select jsonb_object_agg(k, round((p_spot->>k)::numeric, 4)) || jsonb_build_object('path', file.object_path) into found_at from unnest(array['x','y','w','h']) k;
  elsif p_who not in ('person','new') then raise exception 'Say which face'; end if;
  called := private.photo_title(p_document);
  named := doc.title like 'Photo added by %' or doc.title = called;

  set_no := coalesce(private.carry_on(p_set, p_document), private.start_change('Said who is in “' || doc.title || '”'));
  perform set_config('family.join', set_no::text, true);

  if found_at is not null then
    select * into asked from public.helper_questions where document_id = p_document and topic = 'face' and page = p_page and helper_questions.spot->>'path' = file.object_path and private.same_face(helper_questions.spot, p_spot) order by created_at limit 1 for update;
    -- Someone went back and gave another answer for this face.
    for was in select * from public.document_people where document_id = p_document and file_id = file.id and private.same_face(region, p_spot) and person_id is distinct from p_person for update loop
      delete from public.document_people where document_id = p_document and person_id = was.person_id;
      insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'document_people', to_jsonb(was));
    end loop;
  end if;

  if p_who = 'new' then
    if p_near is null then perform private.no('Say who they’re close to.'); end if;
    if p_relation in ('parent','partner','child') or (p_relation = 'sibling' and cardinality(p_with) > 0) then them := (public.add_relative(p_near, p_relation, null, name, p_living, p_with, p_kind, null)->>'person')::uuid;
    -- Brothers and sisters are joined through a parent. Without one, it’s kept as what was said.
    else them := private.add_close(set_no, p_near, case p_relation when 'sibling' then 'brother or sister, not placed yet' when 'family' then 'family, not placed yet' else p_relation end, name, p_living); end if;
  end if;
  if p_who in ('person','new') then
    select display_name into words from public.people where id = them;
    if not found then raise exception 'No such person'; end if;
    -- The same person on another page of the same photo keeps the mark they have.
    if found_at is null or not exists(select 1 from public.document_people where document_id = p_document and person_id = them and file_id is not null and file_id <> file.id) then
      perform public.tag_person(p_document, them, case when found_at is not null then p_page end, (found_at->>'x')::float8, (found_at->>'y')::float8);
      if asked.id is null then found_at := null; end if;
    end if;
  elsif p_who = 'other' then
    words := 'Not family';
  end if;

  if found_at is not null then
    if asked.id is null then
      perform private.add_row(set_no, 'helper_questions', jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'sort', 0, 'document_id', p_document, 'question', 'Do you know who this is?', 'topic', 'face', 'page', p_page, 'spot', found_at, 'made_with', 'app',
        'passed', case when p_who = 'unknown' then array[auth.uid()] else '{}'::uuid[] end, 'used', p_who in ('person','new'), 'state', case when p_who <> 'unknown' then 'answered' end, 'answer', words, 'answered_by', case when p_who <> 'unknown' then auth.uid() end));
    else
      perform private.edit_row(set_no, 'helper_questions', asked.id, case when p_who = 'unknown' then jsonb_build_object('state', null, 'answer', null, 'answered_by', null, 'asked_of', null, 'used', false, 'passed', array(select distinct x from unnest(asked.passed || auth.uid()) x))
        else jsonb_build_object('state', 'answered', 'answer', words, 'answered_by', auth.uid(), 'used', p_who in ('person','new')) end);
    end if;
  end if;

  called := coalesce(private.photo_title(p_document), 'Photo added by ' || private.teller());
  if named and called <> doc.title then
    perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('title', called));
    update public.change_sets set note = replace(note, '“' || doc.title || '”', '“' || called || '”') where id = set_no;
  end if;
  perform set_config('family.join', '', true);
  return jsonb_build_object('save', set_no, 'person', them);
end $$;

create function private.year_at(p_person uuid, p_age int) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(extract(year from e.date_from + (coalesce(e.date_to, e.date_from) - e.date_from) / 2)::int, substring(e.date_text from '\d{4}')::int) + p_age from public.event_people ep join public.events e on e.id = ep.event_id
  where ep.person_id = p_person and ep.role = 'subject' and e.kind = 'birth' and (e.date_from is not null or e.date_text ~ '\d{4}') order by e.date_from is null, e.id limit 1 $$;

-- When it was taken: a date, or how old someone in it was (p_person and p_age), or p_unknown, which asks the rest of the family.
create function public.date_photo(p_document uuid, p_year int, p_month int, p_day int, p_about boolean, p_person uuid, p_age int, p_unknown boolean, p_set bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare doc public.documents; q public.helper_questions; d record; set_no bigint; words text; who text; y int;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document and kind = 'photo' for update;
  if not found then raise exception 'No such photo'; end if;
  if (doc.date_text is not null or doc.aged is not null) and doc.uploaded_by is distinct from auth.uid() and not private.has_role(array['owner']) then perform private.no('This photo has a date already.'); end if;
  select * into q from public.helper_questions where document_id = p_document and topic = 'taken' order by created_at limit 1 for update;
  if p_unknown is not true then
    if p_age is not null then
      if p_age not between 0 and 120 then perform private.no('Give an age between 0 and 120.'); end if;
      select p.display_name into who from public.document_people dp join public.people p on p.id = dp.person_id where dp.document_id = p_document and dp.person_id = p_person;
      if not found then raise exception 'They aren''t in this photo'; end if;
      y := private.year_at(p_person, p_age);
      words := who || ' was about ' || p_age;
      if y is not null then d := private.read_date(y, null, null, true); else d := private.read_date(null, null, null, false); end if;
    else
      if p_year is null then perform private.no('Give the year.'); end if;
      d := private.read_date(p_year, p_month, p_day, p_about);
      words := d.said;
    end if;
  end if;

  set_no := coalesce(private.carry_on(p_set, p_document), private.start_change(case when p_unknown then 'Asked the family when “' else 'Said when “' end || doc.title || '” was taken'));
  if p_unknown is not true then
    perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('date_text', d.said, 'date_from', d.first, 'date_to', d.last, 'aged_person_id', case when p_age is not null then p_person end, 'aged', p_age));
    -- An older question asked about both.
    perform private.edit_row(set_no, 'helper_questions', h.id, case when doc.place_id is null then '{"question":"Do you know where it was taken?"}'::jsonb else '{"state":"unknown"}' end)
      from public.helper_questions h where h.document_id = p_document and h.state is null and h.topic is null and h.made_with = 'app' and h.question = 'Do you know roughly when or where it was taken?';
  end if;
  if q.id is null then
    perform private.add_row(set_no, 'helper_questions', jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'sort', 0, 'document_id', p_document, 'question', 'Do you know roughly when it was taken?', 'topic', 'taken', 'made_with', 'app',
      'passed', case when p_unknown then array[auth.uid()] else '{}'::uuid[] end, 'used', false, 'state', case when p_unknown is not true then 'answered' end, 'answer', words, 'answered_by', case when p_unknown is not true then auth.uid() end));
  else
    perform private.edit_row(set_no, 'helper_questions', q.id, case when p_unknown then jsonb_build_object('state', null, 'answer', null, 'answered_by', null, 'asked_of', null, 'passed', array(select distinct x from unnest(q.passed || auth.uid()) x))
      else jsonb_build_object('state', 'answered', 'answer', words, 'answered_by', auth.uid(), 'used', false) end);
  end if;
  return set_no;
end $$;

-- Once someone’s birthday is known, by whichever way it was saved, photos that only had their age get a year, in the same save.
create function private.date_from_ages() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; d record;
begin
  -- An undo puts back exactly what was there.
  if exists(select 1 from public.change_sets where id = new.set_id and (note like 'Undid: %' or note like 'Put back: %')) then return null; end if;
  for r in select doc.id, private.year_at(doc.aged_person_id, doc.aged) as y from public.documents doc join public.event_people ep on ep.person_id = doc.aged_person_id and ep.role = 'subject'
    join public.events e on e.id = ep.event_id and e.kind = 'birth' where e.id::text = coalesce(new.after->>'event_id', new.after->>'id') and doc.date_text is null and doc.aged is not null loop
    -- A year that hasn’t happened means the age or the birthday is wrong. Saving the birthday must still work.
    if r.y is null or r.y > extract(year from now()) then continue; end if;
    d := private.read_date(r.y, null, null, true);
    perform private.edit_row(new.set_id, 'documents', r.id, jsonb_build_object('date_text', d.said, 'date_from', d.first, 'date_to', d.last));
  end loop;
  return null;
end $$;
create trigger date_from_ages after insert on changes for each row when (new.table_name in ('events','event_people') and new.action <> 'remove') execute function private.date_from_ages();
revoke all on function private.year_at(uuid, int), private.date_from_ages() from public;

-- As in 0019_one_question.sql. A face somebody has named, or in a picture that was replaced, isn’t asked about. Nor is a date that’s known.
create or replace function public.open_questions() returns setof public.helper_questions language sql stable security invoker set search_path = '' as $$
  select * from public.helper_questions q where q.state is null and (q.asked_of is null or q.asked_of = (select auth.uid())) and not coalesce((select auth.uid()) = any(q.passed), false)
    and not (q.topic is not distinct from 'birth' and exists(select 1 from public.event_people ep join public.events e on e.id = ep.event_id where ep.person_id = q.person_id and ep.role = 'subject' and e.kind = 'birth' and e.date_text is not null))
    and not (q.topic is not distinct from 'taken' and exists(select 1 from public.documents d where d.id = q.document_id and d.date_text is not null))
    and not (q.topic is not distinct from 'face' and (not exists(select 1 from public.document_files f where f.document_id = q.document_id and f.page = q.page and f.object_path = q.spot->>'path')
      or exists(select 1 from public.document_people dp join public.document_files f on f.id = dp.file_id where dp.document_id = q.document_id and f.page = q.page and private.same_face(dp.region, q.spot))))
  order by q.made_with = 'claude' desc, q.created_at desc, q.sort, q.id $$;

-- As in 0019_one_question.sql. When and where are two questions now, because when is answered in its own way.
create or replace function public.add_document(p_kind text, p_title text, p_year int, p_month int, p_day int, p_about boolean, p_place uuid, p_place_name text, p_people uuid[], p_unsure boolean) returns jsonb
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

  -- One at a time is shown. A photo from a phone has no back and no album, so a photo is only asked about when and where. When is answered with a year or someone’s age.
  foreach q in array case
    when p_kind = 'photo' then array[case when d.said is null then 'Do you know roughly when it was taken?' end, case when place is null then 'Do you know where it was taken?' end]
    when p_kind = 'letter' then array['Who wrote it, and to whom?', 'Which language is it in, if it isn’t English?', 'Who has the original?']
    when p_kind in ('newspaper','obituary') then array[case when d.said is null then 'Which newspaper is it from, and roughly when?' else 'Which newspaper is it from?' end, 'Who kept it?']
    when p_kind = 'other' then array['What is it, and where did it come from?', 'Who has the original?']
    else array['Who has the original?', 'Do you know anything about it that it doesn’t say?'] end loop
    if q is not null then perform private.ask_helper(set_no, doc, null, q, case when q = 'Do you know roughly when it was taken?' then 'taken' end); end if;
  end loop;
  perform private.ask_birthday(set_no, doc, list);
  return jsonb_build_object('save', set_no, 'document', doc);
end $$;

revoke all on function public.name_face(uuid, int, jsonb, text, uuid, text, uuid, text, uuid[], text, text, bigint), public.date_photo(uuid, int, int, int, boolean, uuid, int, boolean, bigint) from public, anon, service_role;
grant execute on function public.name_face(uuid, int, jsonb, text, uuid, text, uuid, text, uuid[], text, text, bigint), public.date_photo(uuid, int, int, int, boolean, uuid, int, boolean, bigint) to authenticated;
