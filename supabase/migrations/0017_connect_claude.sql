-- Family members can connect their own Claude. It signs in as them, so it sees what they see, and what it saves is under their name.

-- The part of a save that's the same for a key and for a member. Taken from 0015_photos_memories_helper.sql.
create function private.apply_changes(p_set bigint, p_changes jsonb, p_member boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  open_tables constant text[] := array['people','places','repositories','documents','claims','claim_evidence','person_names','person_facts','parent_child','partnerships','close_ties','events','event_people','document_people','research_log','helper_questions'];
  closed_columns constant text[] := array['id','created_at','searched_at','portrait_path','portrait_document_id','file_id','region'];
  item jsonb; vals jsonb; k text; v jsonb; tbl text; cols text; pk text[]; matched int; n int := 0;
  before_row jsonb; after_row jsonb; refs jsonb := '{}'; results jsonb := '[]';
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 200 then
    raise exception 'Send a list of 1 to 200 changes';
  end if;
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
      -- A memory stays in the teller's words. They can change it themselves in the app.
      if p_member and tbl = 'documents' and before_row->>'memory_by' is not null and vals ?| array['transcript','memory_by'] then raise exception 'Change %: a memory stays in the teller''s words', n; end if;
      execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where to_jsonb(t) @> $2 returning to_jsonb(t) - ''search''', tbl, cols) into after_row using vals, item->'key';
      get diagnostics matched = row_count;
      if matched <> 1 then raise exception 'Change %: expected one record and found %', n, matched; end if;
    end if;
    insert into public.changes(set_id, action, table_name, before, after) values (p_set, case when item ? 'add' then 'add' else 'edit' end, tbl, before_row, after_row);
    results := results || jsonb_build_object('table', tbl, 'id', after_row->'id');
  end loop;
  return jsonb_build_object('saved', p_set, 'ids', refs, 'records', results);
end $$;

create or replace function public.save_family_changes(p_key uuid, p_note text, p_changes jsonb, p_check boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare set_no bigint; done jsonb;
begin
  if not exists(select 1 from public.upload_keys u join public.members m on m.user_id = u.created_by and m.role = 'owner'
                where u.id = p_key and u.can_edit_data and u.revoked_at is null and u.expires_at > now()) then
    raise exception 'This key can''t change family data';
  end if;
  insert into public.change_sets(key_id, note) values (p_key, p_note) returning id into set_no;
  done := private.apply_changes(set_no, p_changes, false);
  if p_check then raise exception using errcode = 'FT001', message = 'These changes would work'; end if;
  return done;
end $$;

-- An editor whose Claude is asking. Only a sign-in made for a connected app carries a client_id: the family app's own never does.
create function private.must_be_claude() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role(array['editor','owner']) then raise exception using errcode = '42501', message = 'Only editors can change the tree'; end if;
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'client_id', '') = '' then raise exception using errcode = '42501', message = 'This is only for a connected Claude'; end if;
end $$;

create function public.save_with_claude(p_note text, p_changes jsonb, p_check boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare set_no bigint; done jsonb;
begin
  perform private.must_be_claude();
  insert into public.change_sets(note, made_with, made_by) values (p_note, 'claude', auth.uid()) returning id into set_no;
  done := private.apply_changes(set_no, p_changes, true);
  if p_check is not false then raise exception using errcode = 'FT001', message = 'These changes would work'; end if;
  return done;
end $$;

-- The same rules as for a key, in one place.
create function private.keep_translations(p_lang text, p_items jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 1000 then raise exception 'Send a list of 1 to 1000 translations'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i->'from') is distinct from 'string' or jsonb_typeof(i->'to') is distinct from 'string' or btrim(i->>'from') = '') then raise exception 'Each translation needs "from" and "to"'; end if;
  insert into public.translations(lang, source_hash, text)
    select distinct on (private.text_hash(i->>'from')) p_lang, private.text_hash(i->>'from'), btrim(i->>'to') from jsonb_array_elements(p_items) i
    on conflict (lang, source_hash) do update set text = excluded.text, made_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.save_translations(p_key uuid, p_lang text, p_items jsonb) returns int language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.upload_keys u join public.members m on m.user_id = u.created_by and m.role = 'owner'
                where u.id = p_key and u.can_edit_data and u.revoked_at is null and u.expires_at > now()) then
    raise exception 'This key can''t change family data';
  end if;
  return private.keep_translations(p_lang, p_items);
end $$;
create function public.translate_with_claude(p_lang text, p_items jsonb) returns int language plpgsql security definer set search_path = '' as $$
begin perform private.must_be_claude(); return private.keep_translations(p_lang, p_items); end $$;
create function public.untranslated_with_claude(p_lang text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform private.must_be_claude(); return public.texts_to_translate(p_lang); end $$;

revoke all on function private.apply_changes(bigint, jsonb, boolean), private.must_be_claude(), private.keep_translations(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_with_claude(text, jsonb, boolean), public.translate_with_claude(text, jsonb), public.untranslated_with_claude(text) from public, anon, service_role;
grant execute on function public.save_with_claude(text, jsonb, boolean), public.translate_with_claude(text, jsonb), public.untranslated_with_claude(text) to authenticated;
