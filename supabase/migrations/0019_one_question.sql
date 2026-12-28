-- One good question at a time, on the first screen.

-- Which page a question is about, when a document has more than one. Its picture is shown beside the question.
alter table helper_questions add column page int check (page between 1 and 1000);

-- A question someone thought of for this photo or person comes before the ones every upload gets. After that the newest, while it’s fresh.
create or replace function public.open_questions() returns setof public.helper_questions language sql stable security invoker set search_path = '' as $$
  select * from public.helper_questions q where q.state is null and (q.asked_of is null or q.asked_of = (select auth.uid())) and not coalesce((select auth.uid()) = any(q.passed), false)
    and not (q.topic is not distinct from 'birth' and exists(select 1 from public.event_people ep join public.events e on e.id = ep.event_id where ep.person_id = q.person_id and ep.role = 'subject' and e.kind = 'birth' and e.date_text is not null))
  order by q.made_with = 'claude' desc, q.created_at desc, q.sort, q.id $$;

-- As in 0015_photos_memories_helper.sql, with fewer questions about a photo.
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

  -- One at a time is shown. A photo from a phone has no back and no album, so a photo is only asked about when and where.
  foreach q in array case
    when p_kind = 'photo' then array[case when d.said is null and place is null then 'Do you know roughly when or where it was taken?' when d.said is null then 'Do you know roughly when it was taken?' when place is null then 'Do you know where it was taken?' end]
    when p_kind = 'letter' then array['Who wrote it, and to whom?', 'Which language is it in, if it isn’t English?', 'Who has the original?']
    when p_kind in ('newspaper','obituary') then array[case when d.said is null then 'Which newspaper is it from, and roughly when?' else 'Which newspaper is it from?' end, 'Who kept it?']
    when p_kind = 'other' then array['What is it, and where did it come from?', 'Who has the original?']
    else array['Who has the original?', 'Do you know anything about it that it doesn’t say?'] end loop
    if q is not null then perform private.ask_helper(set_no, doc, null, q, null); end if;
  end loop;
  perform private.ask_birthday(set_no, doc, list);
  return jsonb_build_object('save', set_no, 'document', doc);
end $$;
