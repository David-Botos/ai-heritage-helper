-- Swapping a picture for a better one, without losing what was said about it.

-- Only whoever added the document, or the owner. The old picture stays in storage, so undo can put it back.
create function public.replace_page(p_document uuid, p_page int, p_path text, p_mime text, p_sha256 text, p_width int, p_height int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare doc public.documents; file uuid; was public.document_people; now_is public.document_people; set_no bigint;
begin
  perform private.must_edit();
  select * into doc from public.documents where id = p_document for update;
  if not found then raise exception 'No such document'; end if;
  if doc.uploaded_by is distinct from auth.uid() and not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'Only whoever added this can change its pictures'; end if;
  select id into file from public.document_files where document_id = p_document and page = p_page and mime like 'image/%' for update;
  if not found then raise exception 'No such page'; end if;
  -- A missing value makes the whole check unknown, which must count as a no.
  if (p_sha256 ~ '^[0-9a-f]{64}$' and p_mime in ('image/jpeg','image/png','image/webp') and p_width > 0 and p_height > 0 and starts_with(p_path, p_document || '/')) is not true or not exists(select 1 from storage.objects where bucket_id = 'originals' and name = p_path) then
    raise exception 'That page isn''t stored';
  end if;
  if exists(select 1 from public.document_files where bucket = 'originals' and object_path = p_path) then perform private.no('That picture is already here.'); end if;
  set_no := private.start_change('Replaced a picture in “' || left(doc.title, 300) || '”');
  perform private.edit_row(set_no, 'document_files', file, jsonb_build_object('bucket', 'originals', 'object_path', p_path, 'mime', p_mime, 'sha256', p_sha256, 'width', p_width, 'height', p_height));
  -- The same people are still in it, but no longer in the same spots.
  for was in select * from public.document_people where file_id = file and region is not null for update loop
    update public.document_people set file_id = null, region = null where document_id = was.document_id and person_id = was.person_id returning * into now_is;
    insert into public.changes(set_id, action, table_name, before, after) values (set_no, 'edit', 'document_people', to_jsonb(was), to_jsonb(now_is));
  end loop;
  if not doc.to_read then perform private.edit_row(set_no, 'documents', p_document, jsonb_build_object('to_read', true)); end if;
  return set_no;
end $$;
revoke all on function public.replace_page(uuid, int, text, text, text, int, int) from public, anon, service_role;
grant execute on function public.replace_page(uuid, int, text, text, text, int, int) to authenticated;
