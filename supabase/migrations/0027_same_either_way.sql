-- What follows from a change is the same whether family made it by hand or Claude saved it.
-- As with now_placed and date_from_ages, it hangs on `changes`, so it happens in the same save and one undo takes back all of it.

-- Rewriting a life story clears the mark, unless the same change says what the mark should be. An undo does, and it has to put back exactly what was there.
create or replace function private.bio_rewritten() returns trigger language plpgsql set search_path = '' as $$
begin if new.bio_md is distinct from old.bio_md and new.bio_stale is not distinct from old.bio_stale then new.bio_stale := false; end if; return new; end $$;

-- A story written in the same save already knows about the rest of it.
create or replace function private.stale(p_set bigint, p_person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.people where id = p_person and bio_md is not null and not bio_stale)
    and not exists(select 1 from public.changes c where c.set_id = p_set and c.table_name = 'people' and c.after->>'id' = p_person::text and c.after->>'bio_md' is distinct from c.before->>'bio_md') then
    perform private.edit_row(p_set, 'people', p_person, '{"bio_stale":true}');
  end if;
end $$;

create function private.is_undo(p_set bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.change_sets where id = p_set and (note like 'Undid: %' or note like 'Put back: %')) $$;

-- Someone whose death is saved has died. A death that's only possible, or not settled, may be someone else's.
create function private.has_died() returns trigger language plpgsql security definer set search_path = '' as $$
declare p uuid;
begin
  if private.is_undo(new.set_id) then return null; end if;
  for p in select distinct ep.person_id from public.events e join public.event_people ep on ep.event_id = e.id and ep.role = 'subject' join public.people who on who.id = ep.person_id left join public.claims c on c.id = e.claim_id
    where e.kind = 'death' and who.living_status <> 'deceased' and (c.id is null or c.grade in ('proven','probable'))
      and case new.table_name when 'claims' then e.claim_id::text = new.after->>'id' else e.id::text = coalesce(new.after->>'event_id', new.after->>'id') end loop
    perform private.edit_row(new.set_id, 'people', p, '{"living_status":"deceased"}');
  end loop;
  return null;
end $$;
create trigger has_died after insert on public.changes for each row when (new.table_name in ('events','event_people') and new.action <> 'remove' or new.table_name = 'claims' and new.action = 'edit') execute function private.has_died();

-- A new name keeps the old one, so a search still finds it. A new name, or having died, means the life story needs another look.
create function private.person_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid := (new.after->>'id')::uuid; old_name text := new.before->>'display_name'; renamed boolean := old_name is distinct from new.after->>'display_name';
begin
  if private.is_undo(new.set_id) then return null; end if;
  if renamed and not exists(select 1 from public.person_names n where n.person_id = who and n.as_written = old_name) then
    perform private.add_row(new.set_id, 'person_names', jsonb_build_object('id', gen_random_uuid(), 'person_id', who, 'kind', 'variant', 'as_written', old_name));
  end if;
  if renamed or (new.after->>'living_status' = 'deceased' and new.before->>'living_status' is distinct from 'deceased') then perform private.stale(new.set_id, who); end if;
  return null;
end $$;
create trigger person_changed after insert on public.changes for each row when (new.table_name = 'people' and new.action = 'edit') execute function private.person_changed();

-- As in 0014, without the part that person_changed now does.
create or replace function public.rename_person(p_person uuid, p_name text, p_seen text) returns bigint language plpgsql security definer set search_path = '' as $$
declare who public.people; set_no bigint; name text := regexp_replace(btrim(p_name), '\s+', ' ', 'g');
begin
  perform private.must_edit();
  select * into who from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if who.display_name is distinct from p_seen then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
  if name is null or length(name) not between 1 and 120 then perform private.no('Give a name, up to 120 letters.'); end if;
  if name = who.display_name then return null; end if;
  set_no := private.start_change('Changed the name ' || who.display_name || ' to ' || name);
  perform private.edit_row(set_no, 'people', p_person, jsonb_build_object('display_name', name));
  return set_no;
end $$;

revoke all on function private.is_undo(bigint), private.has_died(), private.person_changed() from public, anon, authenticated, service_role;
