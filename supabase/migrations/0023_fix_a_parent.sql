-- Two things family couldn't do by hand: say that someone isn't the parent, and add a half-brother or half-sister with
-- a parent of their own. Neither needs the missing parent's name. As in 0014, what a record says is only changed by the owner.

-- Links a parent to someone, inside a save that has already begun. p_which is 'father' or 'mother' if known, and names a parent whose name isn't.
create function private.give_parent(p_set bigint, p_child uuid, p_existing uuid, p_name text, p_which text, p_how text) returns uuid language plpgsql security definer set search_path = '' as $$
declare child text; them uuid := p_existing; their text := nullif(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ''); words text; doc uuid;
begin
  select display_name into child from public.people where id = p_child;
  if p_which is not null and p_which not in ('father','mother') then raise exception 'A father or a mother'; end if;
  if them is not null then
    select display_name into their from public.people where id = them for update;
    if not found then raise exception 'No such person'; end if;
    if exists(with recursive up(id) as (select them union select pc.parent_id from public.parent_child pc join up on pc.child_id = up.id) select 1 from up where id = p_child) then perform private.no('That would make someone their own ancestor.'); end if;
    if exists(select 1 from public.parent_child where parent_id = them and child_id = p_child) then perform private.no('They’re already linked that way.'); end if;
  else
    if their is null and p_which is null then perform private.no('Give a name, or say if it’s the father or the mother.'); end if;
    if length(their) > 120 then perform private.no('That’s too long.'); end if;
    their := coalesce(their, left(child, 100) || '’s ' || p_which);
  end if;
  if (select count(*) from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id = p_child and c.grade <> 'disproven') > 1 then
    perform private.no(child || ' already has two parents here. If one is wrong, use “Fix a parent” on their page.');
  end if;
  if them is null then
    them := (private.add_row(p_set, 'people', jsonb_build_object('id', gen_random_uuid(), 'display_name', their, 'living_status', 'unknown', 'created_at', now(), 'bio_stale', false,
      'sex', case p_which when 'father' then 'male' when 'mother' then 'female' end))->>'id')::uuid;
  end if;
  words := their || ' is a parent of ' || child;
  doc := private.told(p_set, child || '’s family', words, p_how, array[p_child, them]);
  perform private.add_row(p_set, 'parent_child', jsonb_build_object('parent_id', them, 'child_id', p_child, 'kind', 'biological', 'claim_id', private.new_claim(p_set, doc, words, 'probable', p_how)));
  return them;
end $$;

-- “This isn’t their parent.” p_instead says whether the right one comes in the same save: someone here (p_existing), someone new (p_name), or only a father or mother (p_which).
create function public.fix_parent(p_person uuid, p_parent uuid, p_instead boolean, p_existing uuid, p_name text, p_which text, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare child public.people; wrong text; l public.parent_child; set_no bigint; doc uuid; words text; right_one text; them uuid; shared boolean; r jsonb; x record;
begin
  perform private.must_edit();
  select * into child from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  select display_name into wrong from public.people where id = p_parent;
  if length(p_how) > 500 or length(p_name) > 120 then perform private.no('That’s too long.'); end if;
  select pc.* into l from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id = p_person and pc.parent_id = p_parent and c.grade <> 'disproven' for update of pc;
  if not found then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
  if p_instead is null or (p_instead and p_existing = p_parent) then perform private.no('That’s the same person.'); end if;
  words := wrong || ' isn’t a parent of ' || child.display_name;

  -- A record says otherwise: keep the link, and pass on what they said. The owner decides, so for them it goes through.
  if private.on_record(l.claim_id) and not private.has_role(array['owner']) then
    if p_instead then right_one := coalesce((select display_name from public.people where id = p_existing), nullif(btrim(p_name), ''), 'someone whose name they don’t know'); end if;
    set_no := private.start_change('Said something’s not right about ' || child.display_name);
    doc := private.told(set_no, child.display_name || '’s family', words || coalesce('. It was ' || right_one, ''), p_how, array[p_person, p_parent]);
    perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', l.claim_id, 'document_id', doc, 'stance', 'contradicts', 'directness', 'direct', 'quote', words));
    perform private.ask(set_no, 'wrong', p_person, 'Is ' || wrong || ' a parent of ' || child.display_name || '?', words || coalesce('. It was ' || right_one, ''), null);
    return jsonb_build_object('save', set_no, 'asked', true);
  end if;

  set_no := private.start_change('Took ' || wrong || ' away as a parent of ' || child.display_name);
  doc := private.told(set_no, child.display_name || '’s family', words, p_how, array[p_person, p_parent]);
  -- The old finding stays, marked wrong, so nobody adds it again. If it also holds up something else, only what goes against it is added.
  shared := exists(select 1 from public.parent_child where claim_id = l.claim_id and (parent_id, child_id) <> (l.parent_id, l.child_id)) or exists(select 1 from public.partnerships where claim_id = l.claim_id) or exists(select 1 from public.events where claim_id = l.claim_id)
    or exists(select 1 from public.person_names where claim_id = l.claim_id) or exists(select 1 from public.person_facts where claim_id = l.claim_id) or exists(select 1 from public.close_ties where claim_id = l.claim_id);
  if shared then perform private.new_claim(set_no, doc, words, 'probable', p_how);
  else
    perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', l.claim_id, 'document_id', doc, 'stance', 'contradicts', 'directness', 'direct', 'quote', words));
    perform private.edit_row(set_no, 'claims', l.claim_id, '{"grade":"disproven"}');
  end if;
  delete from public.parent_child t where t.parent_id = l.parent_id and t.child_id = l.child_id and t.kind = l.kind returning to_jsonb(t) into r;
  insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'parent_child', r);
  -- Two people shown together only as this person's parents, with no other child, have nothing left to join them.
  for x in select p.id, to_jsonb(p) as j from public.partnerships p where p.kind = 'parents' and p_parent in (p.person_a, p.person_b)
      and exists(select 1 from public.parent_child o where o.child_id = p_person and o.parent_id in (p.person_a, p.person_b))
      and not exists(select 1 from public.parent_child a join public.parent_child b on b.child_id = a.child_id where a.parent_id = p.person_a and b.parent_id = p.person_b) loop
    delete from public.partnerships where id = x.id;
    insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'partnerships', x.j);
  end loop;
  if p_instead then
    them := private.give_parent(set_no, p_person, p_existing, p_name, p_which, p_how);
    update public.change_sets set note = left('Changed a parent of ' || child.display_name || ' from ' || wrong || ' to ' || (select display_name from public.people where id = them), 500) where id = set_no;
  end if;
  perform private.stale(set_no, p_person); perform private.stale(set_no, p_parent);
  return jsonb_build_object('save', set_no, 'person', them, 'asked', false);
end $$;

-- A half-brother or half-sister, with the parent they don't share, in one save.
create function public.add_half_sibling(p_person uuid, p_existing uuid, p_name text, p_living text, p_shared uuid, p_other uuid, p_other_name text, p_which text, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_shared is null then raise exception 'They share one parent'; end if;
  if p_other is not null and exists(select 1 from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id = p_person and pc.parent_id = p_other and c.grade <> 'disproven') then
    perform private.no('That’s a parent of both of them, so they share both parents.');
  end if;
  r := public.add_relative(p_person, 'sibling', p_existing, p_name, p_living, array[p_shared], null, p_how);
  perform private.give_parent((r->>'save')::bigint, (r->>'person')::uuid, p_other, p_other_name, p_which, p_how);
  return r;
end $$;

revoke all on function private.give_parent(bigint, uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.fix_parent(uuid, uuid, boolean, uuid, text, text, text), public.add_half_sibling(uuid, uuid, text, text, uuid, uuid, text, text, text) from public, anon, service_role;
grant execute on function public.fix_parent(uuid, uuid, boolean, uuid, text, text, text), public.add_half_sibling(uuid, uuid, text, text, uuid, uuid, text, text, text) to authenticated;

-- There’s a better place to send people now.
do $$ declare f text := pg_catalog.pg_get_functiondef('public.add_relative(uuid,text,uuid,text,text,uuid[],text,text)'::regprocedure);
begin
  if position('use “Something’s not right”' in f) = 0 then raise exception 'add_relative has changed'; end if;
  execute replace(f, 'use “Something’s not right”', 'use “Fix a parent” on their page');
end $$;
