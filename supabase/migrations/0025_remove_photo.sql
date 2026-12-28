-- Taking a photo away again, for whoever added it, or the owner.

-- Whether something in the tree uses this finding, such as an event or a parent. Otherwise it only describes the document.
create function private.in_use(p_claim uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare ref record; used boolean;
begin
  for ref in select n.conrelid::regclass as t, a.attname as col from pg_catalog.pg_constraint n join pg_catalog.pg_attribute a on a.attrelid = n.conrelid and a.attnum = n.conkey[1]
    where n.contype = 'f' and n.confrelid = 'public.claims'::regclass and n.conrelid <> 'public.claim_evidence'::regclass loop
    execute format('select exists(select 1 from %s where %I = $1)', ref.t, ref.col) into used using p_claim;
    if used then return true; end if;
  end loop;
  return false;
end $$;
revoke all on function private.in_use(uuid) from public;

-- Everything that’s only about this picture goes with it: who’s marked, the questions about it, findings such as where it was taken, and the photo on the tree that was cut from it. What people said about each other stays.
-- When it was the only picture, the whole document goes. The picture itself stays in storage, where nothing shows it, so undo can bring everything back.
create function public.remove_photo(p_document uuid, p_page int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare doc public.documents; file public.document_files; whole boolean; set_no bigint; r record; was_called text; called text;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document and kind = 'photo' for update;
  if not found then perform private.no('This photo isn’t here any more.'); end if;
  if doc.uploaded_by is distinct from auth.uid() and not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'Only whoever added this can remove it'; end if;
  select * into file from public.document_files where document_id = p_document and page = p_page and mime like 'image/%' for update;
  if not found then perform private.no('This photo isn’t here any more.'); end if;
  whole := not exists(select 1 from public.document_files where document_id = p_document and id <> file.id);
  -- A fact would be left without what shows it.
  if exists(select 1 from public.claim_evidence where document_id = p_document and private.in_use(claim_id)) or (whole and exists(select 1 from public.helper_questions where answer_document_id = p_document and document_id is distinct from p_document)) then
    perform private.no('Something in the tree rests on this photo, so it can’t be removed. If it’s the wrong picture, replace it.');
  end if;
  was_called := private.photo_title(p_document);
  set_no := private.start_change(case when whole then 'Removed “' else 'Removed a picture from “' end || left(doc.title, 300) || '”');

  -- What points at something goes before what it points at, so that undo, which works backwards, can put them back.
  for r in select p.id from public.people p where p.portrait_document_id = p_document and (whole or exists(select 1 from public.document_people dp where dp.document_id = p_document and dp.person_id = p.id and dp.file_id = file.id)) loop
    perform private.edit_row(set_no, 'people', r.id, '{"portrait_path":null,"portrait_document_id":null}');
  end loop;
  if whole then
    for r in delete from public.claim_evidence e where e.document_id = p_document returning to_jsonb(e) as row, e.claim_id as claim loop
      insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'claim_evidence', r.row);
      -- Another photo, or something family said, may still show it.
      delete from public.claims c where c.id = r.claim and not exists(select 1 from public.claim_evidence where claim_id = c.id) returning to_jsonb(c) - 'search' as row into r;
      if found then insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'claims', r.row); end if;
    end loop;
  end if;
  for r in delete from public.helper_questions q where q.document_id = p_document and (whole or q.page = p_page) returning to_jsonb(q) as row loop
    insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'helper_questions', r.row);
  end loop;
  for r in delete from public.document_people dp where dp.document_id = p_document and (whole or dp.file_id = file.id) returning to_jsonb(dp) as row loop
    insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'document_people', r.row);
  end loop;
  delete from public.document_files where id = file.id;
  insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'document_files', to_jsonb(file));
  if whole then
    delete from public.documents d where d.id = p_document returning to_jsonb(d) - 'search' as row into r;
    insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'documents', r.row);
  else
    -- A name the app gave says who’s in it.
    called := private.photo_title(p_document);
    if doc.title = was_called and called <> was_called then perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('title', called)); end if;
  end if;
  return jsonb_build_object('save', set_no, 'whole', whole);
end $$;
revoke all on function public.remove_photo(uuid, int) from public, anon, service_role;
grant execute on function public.remove_photo(uuid, int) to authenticated;
