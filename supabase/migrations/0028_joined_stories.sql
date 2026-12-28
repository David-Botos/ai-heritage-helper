-- Corrects 0027_same_either_way.sql, which has to work together with 0027_same_person.sql. “This story already knows about the rest of the save” is only true of what the triggers there notice by themselves.
-- A function that asks for the mark knows better: joining two people puts their stories one after the other, and someone still has to write them as one.
create or replace function private.stale(p_set bigint, p_person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin if exists(select 1 from public.people where id = p_person and bio_md is not null and not bio_stale) then perform private.edit_row(p_set, 'people', p_person, '{"bio_stale":true}'); end if; end $$;

create or replace function private.person_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid := (new.after->>'id')::uuid; old_name text := new.before->>'display_name'; renamed boolean := old_name is distinct from new.after->>'display_name';
begin
  if private.is_undo(new.set_id) then return null; end if;
  if renamed and not exists(select 1 from public.person_names n where n.person_id = who and n.as_written = old_name) then
    perform private.add_row(new.set_id, 'person_names', jsonb_build_object('id', gen_random_uuid(), 'person_id', who, 'kind', 'variant', 'as_written', old_name));
  end if;
  if (renamed or (new.after->>'living_status' = 'deceased' and new.before->>'living_status' is distinct from 'deceased'))
    -- A story written in the same save already knows.
    and not exists(select 1 from public.changes c where c.set_id = new.set_id and c.table_name = 'people' and c.after->>'id' = who::text and c.after->>'bio_md' is distinct from c.before->>'bio_md') then
    perform private.stale(new.set_id, who);
  end if;
  return null;
end $$;

-- Joining gives the other name a source of its own. So that has to be saved before the name changes, or person_changed keeps the old name first, without one.
do $$ declare
  f text := pg_catalog.pg_get_functiondef('public.join_people(uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  rename text := E'  if shown <> keep.display_name then perform private.edit_row(set_no, ''people'', keep.id, jsonb_build_object(''display_name'', shown)); end if;\n';
  after_it text := E'  for id_ in select id from public.documents where aged_person_id = gone.id loop';
begin
  if (length(f) - length(replace(f, rename, ''))) <> length(rename) or (length(f) - length(replace(f, after_it, ''))) <> length(after_it) then raise exception 'join_people has changed'; end if;
  execute replace(replace(f, rename, ''), after_it, rename || after_it);
end $$;
