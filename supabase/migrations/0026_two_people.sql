-- One person who is really two. Family say what belongs to the other one, and it moves to a new record in one save.
-- What a record says doesn't change, only who it's about, so an editor may do this without asking the owner, and it can be undone.
-- Joining two records into one is another matter, and isn't here.

-- Gives whatever matches p_key to someone else, where who it's about is part of the key. Gives back the findings behind it, or null if there was nothing.
create function private.hand_over(p_set bigint, p_table text, p_key jsonb, p_column text, p_to uuid) returns uuid[] language plpgsql security definer set search_path = '' as $$
declare rows jsonb; r jsonb; behind uuid[] := '{}';
begin
  execute format('select jsonb_agg(to_jsonb(t)) from public.%I t where to_jsonb(t) @> $1', p_table) into rows using p_key;
  if rows is null then return null; end if;
  for r in select value from jsonb_array_elements(rows) loop
    execute format('delete from public.%I t where to_jsonb(t) = $1', p_table) using r;
    insert into public.changes(set_id, action, table_name, before) values (p_set, 'remove', p_table, r);
    perform private.add_row(p_set, p_table, r || jsonb_build_object(p_column, p_to));
    if r->>'claim_id' is not null then behind := behind || (r->>'claim_id')::uuid; end if;
  end loop;
  return behind;
end $$;
-- The same words with one name in place of another.
create function private.about_them(p_words text, p_from text, p_to text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(p_words, '(?<!\w)' || regexp_replace(p_from, '([^[:alnum:][:space:]])', '\\\1', 'g') || '(?!\w)', replace(p_to, '\', '\\'), 'g') $$;
create function private.has_kin(p_person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.parent_child where p_person in (parent_id, child_id)) or exists(select 1 from public.partnerships where p_person in (person_a, person_b)) or exists(select 1 from public.close_ties where p_person in (person_id, close_to_id)) $$;

-- p_items is what belongs to the other one: [{"t": "name", "id": …}]. The id is the name's or event's, the finding's for a fact, the document's, or the relative's.
create function public.split_person(p_person uuid, p_name text, p_living text, p_items jsonb, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  them public.people; name text := nullif(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ''); new_id uuid; set_no bigint; doc uuid; words text; item record; c public.partnerships; e public.events; n public.person_names;
  got uuid[]; behind uuid[] := '{}'; kin uuid[] := '{}'; died boolean := false; x record; called text;
begin
  perform private.must_edit();
  select * into them from public.people where id = p_person for update;
  if not found then raise exception 'No such person'; end if;
  if name is null then perform private.no('Give the other person a name. It can be the same one.'); end if;
  if length(name) > 120 or length(p_how) > 500 then perform private.no('That’s too long.'); end if;
  if p_living is null or p_living not in ('living','deceased','unknown') then raise exception 'Living, deceased or unknown'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 1000 then raise exception 'A list of what belongs to them'; end if;
  if jsonb_array_length(p_items) = 0 then perform private.no('Tap at least one thing that belongs to the other person.'); end if;

  set_no := private.start_change('Split ' || name || ' off from ' || them.display_name);
  new_id := (private.add_row(set_no, 'people', jsonb_build_object('id', gen_random_uuid(), 'display_name', name, 'living_status', p_living, 'created_at', now(), 'bio_stale', false))->>'id')::uuid;

  for item in select distinct i->>'t' as t, (i->>'id')::uuid as id from jsonb_array_elements(p_items) i order by 1, 2 loop
    got := null;
    case item.t
      when 'name' then
        select * into n from public.person_names where id = item.id and person_id = p_person for update;
        if found then perform private.edit_row(set_no, 'person_names', n.id, jsonb_build_object('person_id', new_id)); got := array_remove(array[n.claim_id], null); end if;
      when 'event' then
        select * into e from public.events where id = item.id;
        got := private.hand_over(set_no, 'event_people', jsonb_build_object('event_id', item.id, 'person_id', p_person), 'person_id', new_id);
        if got is not null then got := array_remove(array[e.claim_id], null); died := died or e.kind = 'death'; end if;
      when 'fact' then got := private.hand_over(set_no, 'person_facts', jsonb_build_object('claim_id', item.id, 'person_id', p_person), 'person_id', new_id);
      when 'document' then
        called := private.photo_title(item.id);
        got := private.hand_over(set_no, 'document_people', jsonb_build_object('document_id', item.id, 'person_id', p_person), 'person_id', new_id);
        -- A name the app gave says who’s in it.
        if private.photo_title(item.id) <> called and exists(select 1 from public.documents where id = item.id and kind = 'photo' and title = called) then perform private.edit_row(set_no, 'documents', item.id, jsonb_build_object('title', private.photo_title(item.id))); end if;
        -- What was said about them in it goes along: how old they were, what was asked, and their picture on the tree.
        if exists(select 1 from public.documents where id = item.id and aged_person_id = p_person) then perform private.edit_row(set_no, 'documents', item.id, jsonb_build_object('aged_person_id', new_id)); end if;
        for x in select id from public.helper_questions where document_id = item.id and person_id = p_person loop perform private.edit_row(set_no, 'helper_questions', x.id, jsonb_build_object('person_id', new_id)); end loop;
        if them.portrait_document_id = item.id then
          perform private.edit_row(set_no, 'people', p_person, '{"portrait_path":null,"portrait_document_id":null}');
          perform private.edit_row(set_no, 'people', new_id, jsonb_build_object('portrait_path', them.portrait_path, 'portrait_document_id', them.portrait_document_id));
        end if;
      when 'parent' then got := private.hand_over(set_no, 'parent_child', jsonb_build_object('parent_id', item.id, 'child_id', p_person), 'child_id', new_id); kin := kin || item.id;
      when 'child' then got := private.hand_over(set_no, 'parent_child', jsonb_build_object('child_id', item.id, 'parent_id', p_person), 'parent_id', new_id); kin := kin || item.id;
      when 'partner' then
        for c in select * from public.partnerships where person_a = least(p_person, item.id) and person_b = greatest(p_person, item.id) for update loop
          got := coalesce(got, '{}') || array_remove(array[c.claim_id], null);
          -- Their wedding and divorce go with them.
          for e in select * from private.couple_events(c, 'marriage') union all select * from private.couple_events(c, 'divorce') loop
            perform private.hand_over(set_no, 'event_people', jsonb_build_object('event_id', e.id, 'person_id', p_person), 'person_id', new_id);
            got := got || array_remove(array[e.claim_id], null);
          end loop;
          perform private.edit_row(set_no, 'partnerships', c.id, jsonb_build_object('person_a', least(new_id, item.id), 'person_b', greatest(new_id, item.id)));
        end loop;
        kin := kin || item.id;
      when 'close' then
        got := private.hand_over(set_no, 'close_ties', jsonb_build_object('person_id', p_person, 'close_to_id', item.id), 'person_id', new_id);
        if got is null then got := private.hand_over(set_no, 'close_ties', jsonb_build_object('close_to_id', p_person, 'person_id', item.id), 'close_to_id', new_id); end if;
        kin := kin || item.id;
      else raise exception 'No such thing to move';
    end case;
    if got is null then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
    behind := behind || got;
  end loop;

  -- Two people shown together only as someone's parents go by whose child that is.
  for c in select * from public.partnerships p where p.kind = 'parents' and p_person in (p.person_a, p.person_b)
      and not exists(select 1 from public.parent_child a join public.parent_child b on b.child_id = a.child_id where a.parent_id = p.person_a and b.parent_id = p.person_b)
      and exists(select 1 from public.parent_child a join public.parent_child b on b.child_id = a.child_id where a.parent_id = new_id and b.parent_id = case when p.person_a = p_person then p.person_b else p.person_a end)
      and not exists(select 1 from public.partnerships o where new_id in (o.person_a, o.person_b) and case when p.person_a = p_person then p.person_b else p.person_a end in (o.person_a, o.person_b)) loop
    got := array[case when c.person_a = p_person then c.person_b else c.person_a end];
    perform private.edit_row(set_no, 'partnerships', c.id, jsonb_build_object('person_a', least(new_id, got[1]), 'person_b', greatest(new_id, got[1])));
    behind := behind || array_remove(array[c.claim_id], null);
  end loop;
  -- A question the owner still has to settle goes where its event went.
  for x in select q.id, q.question, q.said, q.was, q.claim_id from public.family_questions q where q.person_id = p_person and q.event_id is not null and not exists(select 1 from public.event_people where event_id = q.event_id and person_id = p_person)
      and exists(select 1 from public.event_people where event_id = q.event_id and person_id = new_id) loop
    perform private.edit_row(set_no, 'family_questions', x.id, jsonb_build_object('person_id', new_id, 'question', private.about_them(x.question, them.display_name, name), 'said', private.about_them(x.said, them.display_name, name), 'was', private.about_them(x.was, them.display_name, name)));
    behind := behind || array_remove(array[x.claim_id], null);
  end loop;

  -- Someone whose death turns out to be the other's isn't known to have died.
  if died then
    if p_living <> 'deceased' then perform private.edit_row(set_no, 'people', new_id, '{"living_status":"deceased"}'); end if;
    if them.living_status = 'deceased' and not exists(select 1 from public.event_people p join public.events v on v.id = p.event_id where p.person_id = p_person and p.role = 'subject' and v.kind = 'death') then
      perform private.edit_row(set_no, 'people', p_person, '{"living_status":"unknown"}');
    end if;
  end if;

  -- A finding that's now only about the other one says their name. One that still holds up something here is left alone.
  if name <> them.display_name then
    for x in select k.id, k.statement from public.claims k where k.id = any(behind)
        and not exists(select 1 from public.person_names where claim_id = k.id and person_id = p_person) and not exists(select 1 from public.person_facts where claim_id = k.id and person_id = p_person)
        and not exists(select 1 from public.events v join public.event_people p on p.event_id = v.id where v.claim_id = k.id and p.person_id = p_person) and not exists(select 1 from public.parent_child where claim_id = k.id and p_person in (parent_id, child_id))
        and not exists(select 1 from public.partnerships where claim_id = k.id and p_person in (person_a, person_b)) and not exists(select 1 from public.close_ties where claim_id = k.id and p_person in (person_id, close_to_id)) loop
      perform private.edit_row(set_no, 'claims', x.id, jsonb_build_object('statement', private.about_them(x.statement, them.display_name, name)));
    end loop;
  end if;
  -- The records behind what moved show on the other one's page too.
  for x in select distinct v.document_id as id from public.claim_evidence v join public.documents d on d.id = v.document_id where v.claim_id = any(behind) and v.stance = 'supports' and d.review_status <> 'rejected'
      and not exists(select 1 from public.document_people p where p.document_id = d.id and p.person_id = new_id) loop
    perform private.add_row(set_no, 'document_people', jsonb_build_object('document_id', x.id, 'person_id', new_id, 'role', 'subject'));
  end loop;

  words := name || ' and ' || them.display_name || ' are two different people';
  doc := private.told(set_no, them.display_name, words, p_how, array[p_person, new_id]);
  -- So that nobody joins them again without knowing.
  perform private.add_row(set_no, 'research_log', jsonb_build_object('person_id', p_person, 'question', 'Are ' || name || ' and ' || them.display_name || ' the same person?', 'query', 'Told in the app', 'outcome', 'No. ' || private.teller() || ' says: ' || words));
  -- Someone with no relatives left would be nowhere on the tree, so they stay beside each other until somebody says more.
  if not private.has_kin(new_id) or not private.has_kin(p_person) then
    words := name || ' and ' || them.display_name || ' were mixed up here, and nobody has said yet how both belong';
    perform private.add_row(set_no, 'close_ties', jsonb_build_object('person_id', case when private.has_kin(new_id) then p_person else new_id end, 'close_to_id', case when private.has_kin(new_id) then new_id else p_person end, 'kind', 'family, not placed yet', 'claim_id', private.new_claim(set_no, doc, words, 'probable', p_how)));
  end if;
  perform private.stale(set_no, p_person);
  for x in select distinct k as id from unnest(kin) k loop perform private.stale(set_no, x.id); end loop;
  return jsonb_build_object('save', set_no, 'person', new_id, 'asked', false);
end $$;

revoke all on function private.hand_over(bigint, text, jsonb, text, uuid), private.about_them(text, text, text), private.has_kin(uuid) from public, anon, authenticated, service_role;
revoke all on function public.split_person(uuid, text, text, jsonb, text) from public, anon, service_role;
grant execute on function public.split_person(uuid, text, text, jsonb, text) to authenticated;

-- Taking someone out of a photo again failed if the app knew anyone else's face in it: undo looked at the photo alone, not at who.
-- What's kept of a face goes by itself when that person is taken out, so it never needs to stop an undo.
do $$ declare f text := pg_catalog.pg_get_functiondef('public.undo_change(bigint)'::regprocedure);
begin
  if position('where n.contype = ''f'' and n.confrelid = tbl loop' in f) = 0 then raise exception 'undo_change has changed'; end if;
  execute replace(f, 'where n.contype = ''f'' and n.confrelid = tbl loop', 'where n.contype = ''f'' and n.confrelid = tbl and cardinality(n.conkey) = 1 loop');
end $$;
