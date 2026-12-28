-- Talks with relatives and stories people record on their own: the sound, a transcript, notes or any other file.

-- What the file was called, or the question someone was answering. Pages of a scan have none.
alter table document_files add column name text check (length(name) between 1 and 200);

-- A talk with someone, or someone telling stories alone. The files follow, through add_file and add_page with this save's number, so one undo takes back all of it.
create function public.add_talk(p_alone boolean, p_people uuid[], p_with text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare set_no bigint; doc uuid; who text := private.teller(); list uuid[]; other text := nullif(regexp_replace(btrim(p_with), '\s+', ' ', 'g'), ''); said text; title text; i uuid;
begin
  perform private.must_edit();
  if p_alone is null then raise exception 'Alone or not?'; end if;
  if length(other) > 120 then perform private.no('That’s too long.'); end if;
  if p_alone then
    select coalesce(array_agg(person_id) filter (where person_id is not null), '{}') into list from public.members where user_id = auth.uid();
    said := who;
    title := 'Stories told by ' || who;
  else
    list := private.these_people(p_people);
    said := concat_ws(' and ', private.name_list(list), other);
    if said = '' then perform private.no('Say who you talked with.'); end if;
    title := 'A talk with ' || said;
  end if;
  set_no := private.start_change('Added “' || title || '”');
  doc := (private.add_row(set_no, 'documents', jsonb_build_object('id', gen_random_uuid(), 'kind', 'interview', 'title', title, 'date_text', private.today(), 'date_from', (now() at time zone 'utc')::date, 'date_to', (now() at time zone 'utc')::date,
    'citation', 'Recording added in the app by ' || who || ', ' || private.today() || '.', 'originality', 'recording or notes supplied by family', 'independence_group', 'FAMILY-' || upper(split_part(said, ' ', 1)),
    'rights', 'Family; private', 'review_status', 'accepted', 'told_in_app', false, 'uploaded_by', auth.uid(), 'to_read', true))->>'id')::uuid;
  foreach i in array list loop perform private.add_row(set_no, 'document_people', jsonb_build_object('document_id', doc, 'person_id', i, 'role', 'subject')); end loop;
  return jsonb_build_object('save', set_no, 'document', doc);
end $$;

-- One file that isn't a picture. It joins the save it came with. Later than an hour, or without one, it's a save of its own.
create function public.add_file(p_document uuid, p_path text, p_mime text, p_sha256 text, p_name text, p_set bigint) returns bigint language plpgsql security definer set search_path = '' as $$
declare doc public.documents; file public.document_files; set_no bigint := p_set;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document for update;
  if not found then raise exception 'No such document'; end if;
  -- A missing value makes the whole check unknown, which must count as a no. Pictures go through add_page, which knows their size.
  if (p_sha256 ~ '^[0-9a-f]{64}$' and p_mime ~ '^(audio|video|application|text)/[a-z0-9.+-]{1,80}$' and starts_with(p_path, p_document || '/')) is not true or not exists(select 1 from storage.objects where bucket_id = 'originals' and name = p_path) then
    raise exception 'That file isn''t stored';
  end if;
  if set_no is null or not exists(select 1 from public.change_sets s where s.id = set_no and s.made_by = auth.uid() and s.undoes is null and s.undone_by is null and s.made_at > now() - interval '1 hour')
    or not exists(select 1 from public.changes c where c.set_id = set_no and c.table_name = 'documents' and c.action = 'add' and c.after->>'id' = p_document::text) then
    set_no := private.start_change('Added a file to “' || left(doc.title, 300) || '”');
  end if;
  perform set_config('family.recorded', 'yes', true);
  insert into public.document_files(document_id, page, bucket, object_path, mime, sha256, name)
    values (p_document, (select coalesce(max(page), 0) + 1 from public.document_files where document_id = p_document), 'originals', p_path, p_mime, p_sha256, nullif(left(btrim(p_name), 200), '')) returning * into file;
  perform set_config('family.recorded', '', true);
  insert into public.changes(set_id, action, table_name, after) values (set_no, 'add', 'document_files', to_jsonb(file));
  if not doc.to_read then perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('to_read', true, 'uploaded_by', coalesce(doc.uploaded_by, auth.uid()))); end if;
  return set_no;
end $$;

revoke all on function public.add_talk(boolean, uuid[], text), public.add_file(uuid, text, text, text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.add_talk(boolean, uuid[], text), public.add_file(uuid, text, text, text, text, bigint) to authenticated;
