-- Lets a key read, add and correct family records through the family-data function. Nothing here can delete.
alter table upload_keys add column can_edit_data boolean not null default false;
grant select (can_edit_data), insert (can_edit_data) on upload_keys to authenticated;

-- One row for each save, and one for each record it touched, with what was there before.
create table change_sets(
  id bigint generated always as identity primary key,
  key_id uuid references upload_keys on delete set null,
  note text not null check (length(note) between 3 and 500),
  made_at timestamptz not null default now()
);
create index on change_sets(key_id);
create table changes(
  id bigint generated always as identity primary key,
  set_id bigint not null references change_sets,
  action text not null check (action in ('add','edit')),
  table_name text not null,
  before jsonb,
  after jsonb not null
);
create index on changes(set_id);
alter table change_sets enable row level security;
alter table changes enable row level security;
revoke all on change_sets, changes from anon, authenticated, service_role;
grant select on change_sets, changes to authenticated;
grant select on change_sets, changes to service_role;
create policy owner_read on change_sets for select to authenticated using ((select private.has_role(array['owner'])));
create policy owner_read on changes for select to authenticated using ((select private.has_role(array['owner'])));

-- p_changes is a list, done in order and all together or not at all:
--   {"add":"people","as":"ole","row":{...}}            "as" names the new record, and "$ole" means its id from then on
--   {"edit":"claims","key":{"id":"..."},"set":{...}}   "key" is the whole primary key
-- With p_check nothing is kept: it only reports whether the changes would work.
create function public.save_family_changes(p_key uuid, p_note text, p_changes jsonb, p_check boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  open_tables constant text[] := array['people','places','repositories','documents','claims','claim_evidence','person_names','person_facts','parent_child','partnerships','events','event_people','document_people','research_log'];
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
revoke all on function public.save_family_changes(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_family_changes(uuid, text, jsonb, boolean) to service_role;
