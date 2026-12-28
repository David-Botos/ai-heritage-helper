-- Everything the app changes is recorded and can be undone, as saves made with a key already were.
-- Members no longer write to the tables themselves: they call the functions below, which keep what was there before.

alter table change_sets
  add column made_with text not null default 'claude' check (made_with in ('app','claude')),
  add column made_by uuid references auth.users on delete set null,
  add column undoes bigint references change_sets,
  add column undone_by bigint references change_sets;
create index on change_sets(made_by);
create index on change_sets(undoes);
create index on change_sets(undone_by);

-- Undoing an addition takes the record away again. The history keeps all of it, so it can be put back.
alter table changes drop constraint changes_action_check;
alter table changes alter column after drop not null;
alter table changes add constraint changes_action_check check (
  case action when 'add' then after is not null when 'edit' then after is not null when 'remove' then before is not null and after is null else false end
);

-- The owner sees every change. An editor sees their own.
drop policy owner_read on change_sets;
drop policy owner_read on changes;
create policy history_read on change_sets for select to authenticated using (
  (select private.has_role(array['owner'])) or (made_by = (select auth.uid()) and (select private.has_role(array['editor']))));
create policy history_read on changes for select to authenticated using (exists(select 1 from public.change_sets s where s.id = set_id));

-- No more direct changes or deletes, for owners too.
do $$ declare t text; begin
  foreach t in array array['people','places','repositories','documents','document_files','claims','claim_evidence','person_names','person_facts','parent_child','partnerships','close_ties','events','event_people','document_people','research_log'] loop
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('drop policy editor_insert on public.%I', t);
    execute format('drop policy editor_update on public.%I', t);
    execute format('drop policy editor_delete on public.%I', t);
  end loop;
end $$;

create function private.start_change(p_note text) returns bigint language plpgsql security definer set search_path = '' as $$
declare set_no bigint;
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  insert into public.change_sets(note, made_with, made_by) values (left(p_note, 500), 'app', auth.uid()) returning id into set_no;
  return set_no;
end $$;

-- Each of these returns the number of the save, to undo it with. Null means there was nothing to change.
create function public.review_document(p_document uuid, p_status text, p_note text) returns bigint language plpgsql security definer set search_path = '' as $$
declare was public.documents; now_is public.documents; set_no bigint;
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  if length(p_note) > 2000 then raise exception 'That note is too long'; end if;
  select * into was from public.documents where id = p_document for update;
  if not found then raise exception 'No such document'; end if;
  if was.review_status::text = p_status and was.review_note is not distinct from nullif(btrim(p_note), '') then return null; end if;
  update public.documents set review_status = p_status::public.review_status, review_note = nullif(btrim(p_note), '') where id = p_document returning * into now_is;
  set_no := private.start_change(case when was.review_status = now_is.review_status then 'Changed the note on “' || left(was.title, 300) || '”'
    else 'Marked “' || left(was.title, 300) || '” as ' || case p_status when 'accepted' then 'ours' when 'rejected' then 'not ours' else 'not decided' end end);
  insert into public.changes(set_id, action, table_name, before, after) values (set_no, 'edit', 'documents', to_jsonb(was) - 'search', to_jsonb(now_is) - 'search');
  return set_no;
end $$;

create function public.choose_portrait(p_person uuid, p_document uuid, p_path text) returns bigint language plpgsql security definer set search_path = '' as $$
declare was public.people; now_is public.people; set_no bigint;
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  if p_path is null or p_path !~ ('^portraits/' || p_person || '/[0-9a-f-]{36}\.jpg$') or not exists(select 1 from storage.objects where bucket_id = 'derivatives' and name = p_path) then
    raise exception 'That picture isn''t stored';
  end if;
  select * into was from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  update public.people set portrait_path = p_path, portrait_document_id = p_document where id = p_person returning * into now_is;
  set_no := private.start_change('Chose a picture for ' || was.display_name);
  insert into public.changes(set_id, action, table_name, before, after) values (set_no, 'edit', 'people', to_jsonb(was), to_jsonb(now_is));
  return set_no;
end $$;

-- Pages chosen together share one save: send the number the first page gave back with each of the others.
create function public.add_page(p_document uuid, p_page int, p_path text, p_mime text, p_sha256 text, p_width int, p_height int, p_set bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare called text; page public.document_files; set_no bigint := p_set;
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  select title into called from public.documents where id = p_document;
  if not found then raise exception 'No such document'; end if;
  -- A missing value makes the whole check unknown, which must count as a no.
  if (p_page between 1 and 1000 and p_sha256 ~ '^[0-9a-f]{64}$' and p_mime in ('image/jpeg','image/png','image/webp') and p_width > 0 and p_height > 0 and starts_with(p_path, p_document || '/')) is not true or not exists(select 1 from storage.objects where bucket_id = 'originals' and name = p_path) then
    raise exception 'That page isn''t stored';
  end if;
  if set_no is null then set_no := private.start_change('Added pages to “' || left(called, 300) || '”');
  elsif not exists(select 1 from public.change_sets s where s.id = set_no and s.made_by = auth.uid() and s.undoes is null and s.undone_by is null and s.made_at > now() - interval '1 hour')
    or exists(select 1 from public.changes c where c.set_id = set_no and (c.table_name <> 'document_files' or c.after->>'document_id' <> p_document::text)) then
    raise exception 'Those pages don''t belong together';
  end if;
  perform set_config('family.recorded', 'yes', true);
  insert into public.document_files(document_id, page, bucket, object_path, mime, sha256, width, height) values (p_document, p_page, 'originals', p_path, p_mime, p_sha256, p_width, p_height) returning * into page;
  perform set_config('family.recorded', '', true);
  insert into public.changes(set_id, action, table_name, after) values (set_no, 'add', 'document_files', to_jsonb(page));
  return set_no;
end $$;

-- Pictures sent with a key go straight into document_files, so they are recorded here. Those for one document within the hour are one save.
create function private.record_picture() returns trigger language plpgsql security definer set search_path = '' as $$
declare set_no bigint;
begin
  if current_setting('family.recorded', true) = 'yes' then return null; end if;
  select s.id into set_no from public.change_sets s where s.made_with = 'claude' and s.key_id is null and s.undoes is null and s.undone_by is null and s.made_at > now() - interval '1 hour'
    and exists(select 1 from public.changes c where c.set_id = s.id and c.table_name = 'document_files' and c.after->>'document_id' = new.document_id::text) order by s.id desc limit 1;
  if set_no is null then
    insert into public.change_sets(note) select 'Added pictures to “' || left(title, 300) || '”' from public.documents where id = new.document_id returning id into set_no;
  end if;
  insert into public.changes(set_id, action, table_name, after) values (set_no, 'add', 'document_files', to_jsonb(new));
  return null;
end $$;
create trigger record_picture after insert on public.document_files for each row execute function private.record_picture();

-- Puts everything in one save back as it was, or nothing at all. It stops if any of it has changed since, so newer work is never lost.
-- The undo is a save of its own, and undoing that puts the change back.
create function public.undo_change(p_set bigint) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  target public.change_sets; c record; ref record; set_no bigint; tbl regclass; pk text[]; key jsonb; cur jsonb; done jsonb; cols text; later text; used boolean; k text;
begin
  select * into target from public.change_sets where id = p_set for update;
  if not found or not (private.has_role(array['owner']) or (target.made_by is not null and target.made_by = auth.uid() and private.has_role(array['editor']))) then
    raise exception using errcode = '42501', message = 'You can only undo your own changes';
  end if;
  if target.undone_by is not null then raise exception using errcode = 'FT002', message = 'This has already been undone.'; end if;
  if target.undoes is not null and target.note like 'Put back: %' then raise exception using errcode = 'FT002', message = 'Undo the first change instead.'; end if;
  set_no := private.start_change(case when target.undoes is null then 'Undid: ' || target.note else 'Put back: ' || substr(target.note, 8) end);
  perform set_config('family.recorded', 'yes', true);

  for c in select * from public.changes where set_id = p_set order by id desc loop
    tbl := format('public.%I', c.table_name)::regclass;
    select array_agg(a.attname::text) into pk from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = tbl and i.indisprimary;
    select jsonb_object_agg(x.key, x.value) into key from jsonb_each(coalesce(c.after, c.before)) x where x.key = any(pk);
    execute format('select to_jsonb(t) - ''search'' from %s t where to_jsonb(t) @> $1 for update', tbl) into cur using key;

    -- Is it still as this save left it?
    if (c.action = 'remove') <> (cur is null) or (c.action <> 'remove' and exists(
      select 1 from jsonb_each(c.after) x where x.key not in ('created_at','searched_at') and (c.action = 'add' or x.value is distinct from c.before->x.key) and x.value is distinct from cur->x.key)) then
      select s.note into later from public.changes n join public.change_sets s on s.id = n.set_id where n.set_id > p_set and n.set_id <> set_no and n.table_name = c.table_name and coalesce(n.after, n.before) @> key order by n.id desc limit 1;
      raise exception using errcode = 'FT002', message = coalesce('Part of this was changed again later: “' || left(later, 160) || '”. Undo that one first.', 'Part of this has changed since, so it can’t be undone.');
    end if;

    if c.action = 'add' then
      -- Whatever now depends on it would be lost or left hanging.
      for ref in select n.conrelid::regclass as t, a.attname as col, f.attname as to_col from pg_catalog.pg_constraint n
        join pg_catalog.pg_attribute a on a.attrelid = n.conrelid and a.attnum = n.conkey[1] join pg_catalog.pg_attribute f on f.attrelid = n.confrelid and f.attnum = n.confkey[1]
        where n.contype = 'f' and n.confrelid = tbl loop
        execute format('select exists(select 1 from %s where %I::text = $1)', ref.t, ref.col) into used using cur->>ref.to_col;
        if used then raise exception using errcode = 'FT002', message = 'Something added later depends on this, so it can’t be undone.'; end if;
      end loop;
      execute format('delete from %s t where to_jsonb(t) @> $1', tbl) using key;
      insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', c.table_name, cur);
    elsif c.action = 'edit' then
      select string_agg(format('%I', x.key), ', ') into cols from jsonb_each(c.after) x where x.value is distinct from c.before->x.key;
      if cols is null then continue; end if;
      execute format('update %1$s t set (%2$s) = (select %2$s from jsonb_populate_record(null::%1$s, $1)) where to_jsonb(t) @> $2 returning to_jsonb(t) - ''search''', tbl, cols) into done using c.before, key;
      insert into public.changes(set_id, action, table_name, before, after) values (set_no, 'edit', c.table_name, cur, done);
    else
      select string_agg(format('%I', x), ', ') into cols from jsonb_object_keys(c.before) x join pg_catalog.pg_attribute a on a.attrelid = tbl and a.attname = x and not a.attisdropped and a.attgenerated = '';
      execute format('insert into %1$s as t (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) returning to_jsonb(t) - ''search''', tbl, cols) into done using c.before;
      insert into public.changes(set_id, action, table_name, after) values (set_no, 'add', c.table_name, done);
    end if;
  end loop;

  perform set_config('family.recorded', '', true);
  update public.change_sets set undoes = p_set where id = set_no;
  update public.change_sets set undone_by = set_no where id = p_set;
  if target.undoes is not null then update public.change_sets set undone_by = null where id = target.undoes; end if;
  return set_no;
exception when foreign_key_violation or unique_violation or check_violation or not_null_violation then
  raise exception using errcode = 'FT002', message = 'Other things have changed since, so this can’t be undone.';
end $$;

-- Who made each change, for the owner: their name in the tree, or the email they were invited with.
create function public.change_makers() returns table(user_id uuid, name text) language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(p.display_name, u.email) from public.members m join auth.users u on u.id = m.user_id left join public.people p on p.id = m.person_id
  where (select private.has_role(array['owner']))
$$;

revoke all on function private.start_change(text), private.record_picture() from public;
revoke all on function public.review_document(uuid, text, text), public.choose_portrait(uuid, uuid, text), public.add_page(uuid, int, text, text, text, int, int, bigint), public.undo_change(bigint), public.change_makers() from public, anon, service_role;
grant execute on function public.review_document(uuid, text, text), public.choose_portrait(uuid, uuid, text), public.add_page(uuid, int, text, text, text, int, int, bigint), public.undo_change(bigint), public.change_makers() to authenticated;
