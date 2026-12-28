-- Two records that are really one person. Anyone who can edit may say so, which changes nothing yet. Only the owner joins them, after seeing both side by side.
-- Everything is kept: what belonged to one record moves to the other, in one save that can be undone. What doesn't fit together stops it, with a sentence that says why.

alter table family_questions add column other_id uuid references people, drop constraint family_questions_kind_check, drop constraint family_questions_answer_check,
  add constraint family_questions_kind_check check (kind in ('which','wrong','same')), add constraint family_questions_answer_check check (answer in ('kept','taken','done','same','different')),
  add constraint family_questions_same_check check (kind <> 'same' or other_id is not null);
create index on family_questions(other_id);

create function private.take_away(p_set bigint, p_table text, p_row jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  execute format('delete from public.%I t where to_jsonb(t) = $1', p_table) using p_row;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Expected one row in %', p_table; end if;
  insert into public.changes(set_id, action, table_name, before) values (p_set, 'remove', p_table, p_row);
end $$;

-- The birth or death a page shows: the same choice save_life_event makes.
create function private.life_event(p_person uuid, p_kind text) returns public.events language sql stable security definer set search_path = '' as $$
  select e.* from public.event_people x join public.events e on e.id = x.event_id where x.person_id = p_person and x.role = 'subject' and e.kind = p_kind order by e.date_from is null, e.id limit 1 $$;
-- Could both be true? What one leaves out doesn't count against it.
create function private.agree(a public.events, b public.events) returns boolean language sql immutable set search_path = '' as $$
  select (a.date_from is null or b.date_from is null or (a.date_from <= coalesce(b.date_to, b.date_from) and b.date_from <= coalesce(a.date_to, a.date_from))) and (a.place_id is null or b.place_id is null or a.place_id = b.place_id) $$;
-- Puts the evidence for one finding behind another.
create function private.lend_evidence(p_set bigint, p_from uuid, p_to uuid, p_stance text) returns void language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  for r in select to_jsonb(v) from public.claim_evidence v where v.claim_id = p_from and v.stance = 'supports' and p_from <> p_to and not exists(select 1 from public.claim_evidence where claim_id = p_to and document_id = v.document_id) loop
    perform private.add_row(p_set, 'claim_evidence', r || jsonb_build_object('claim_id', p_to, 'stance', p_stance));
  end loop;
end $$;
-- Two events that are the same one: `keep` stays, filled in from the other, and p_people leave the other.
create function private.one_event(p_set bigint, keep public.events, gone public.events, p_people uuid[], p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare fits boolean := private.agree(keep, gone); more jsonb := '{}'; r jsonb; q uuid;
begin
  if keep.id = gone.id then return; end if;
  if fits and keep.date_text is null and gone.date_text is not null then more := more || jsonb_build_object('date_text', gone.date_text, 'date_from', gone.date_from, 'date_to', gone.date_to); end if;
  if fits and keep.place_id is null and gone.place_id is not null then more := more || jsonb_build_object('place_id', gone.place_id); end if;
  if keep.claim_id is null and gone.claim_id is not null and fits then more := more || jsonb_build_object('claim_id', gone.claim_id); end if;
  if more <> '{}' then
    perform private.edit_row(p_set, 'events', keep.id, more);
    if keep.kind in ('birth','death') and more ?| array['date_text','place_id'] and private.only_for_event(coalesce(keep.claim_id, gone.claim_id), keep.id) then
      perform private.edit_row(p_set, 'claims', keep.claim_id, jsonb_build_object('statement', private.life_words(p_name, keep.kind, coalesce(more->>'date_text', keep.date_text), coalesce((more->>'place_id')::uuid, keep.place_id))));
    end if;
  end if;
  if keep.claim_id is not null and gone.claim_id is not null and keep.claim_id <> gone.claim_id then
    perform private.lend_evidence(p_set, gone.claim_id, keep.claim_id, case when fits then 'supports' else 'contradicts' end);
    if not fits and private.only_for_event(gone.claim_id, gone.id) then perform private.edit_row(p_set, 'claims', gone.claim_id, '{"grade":"unresolved"}'); end if;
  end if;
  for r in select to_jsonb(x) from public.event_people x where x.event_id = gone.id and x.person_id = any(p_people) loop perform private.take_away(p_set, 'event_people', r); end loop;
  if not exists(select 1 from public.event_people where event_id = gone.id) then
    for q in select id from public.family_questions where event_id = gone.id loop perform private.edit_row(p_set, 'family_questions', q, jsonb_build_object('event_id', keep.id)); end loop;
    perform private.take_away(p_set, 'events', (select to_jsonb(e) from public.events e where e.id = gone.id));
  end if;
end $$;

-- Placeholders go once someone's place is known. The same rule as in 0021, which can now be used on its own.
create function private.place_ties(p_set bigint) returns void language plpgsql security definer set search_path = '' as $$
declare tie public.close_ties;
begin
  for tie in select * from public.close_ties c where private.holds_place(c.kind) and exists(
    with recursive kin(id) as (select c.person_id union select case when l.a = kin.id then l.b else l.a end from kin join (select parent_id as a, child_id as b from public.parent_child union all select person_a, person_b from public.partnerships) l on kin.id in (l.a, l.b))
    select 1 from kin where id = c.close_to_id) for update loop
    perform private.take_away(p_set, 'close_ties', to_jsonb(tie));
  end loop;
end $$;
create or replace function private.now_placed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- An undo puts back exactly what was there.
  if not exists(select 1 from public.change_sets where id = new.set_id and (note like 'Undid: %' or note like 'Put back: %')) then perform private.place_ties(new.set_id); end if;
  return null;
end $$;

create function private.signs_in(p_person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.members where person_id = p_person) or exists(select 1 from private.invites where person_id = p_person) $$;
-- Whose record stays: the one with a login, then one who said yes to being recognised, then the first. Neither can move.
create function private.stays(p_a uuid, p_b uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select x.id from (values (p_a, 1), (p_b, 2)) x(id, n) order by private.signs_in(x.id) desc, exists(select 1 from private.face_yes where person_id = x.id) desc, x.n limit 1 $$;
-- Why these two can't be one person as the tree stands. Null if they can.
create function private.cannot_join(p_a uuid, p_b uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare a text; b text; photo text;
begin
  select display_name into a from public.people where id = p_a; select display_name into b from public.people where id = p_b;
  if private.signs_in(p_a) and private.signs_in(p_b) then return 'Both of them have a login, so they can’t be joined here.'; end if;
  if exists(with recursive up(id) as (select p_a union select pc.parent_id from public.parent_child pc join up on pc.child_id = up.id) select 1 from up where id = p_b)
    or exists(with recursive up(id) as (select p_b union select pc.parent_id from public.parent_child pc join up on pc.child_id = up.id) select 1 from up where id = p_a) then
    return 'One of them is a parent or grandparent of the other here. If that’s wrong, fix it first.'; end if;
  if exists(select 1 from public.partnerships where person_a = least(p_a, p_b) and person_b = greatest(p_a, p_b)) then return 'They’re saved as a couple. If that’s wrong, fix it first.'; end if;
  if (select count(distinct pc.parent_id) from public.parent_child pc join public.claims c on c.id = pc.claim_id where pc.child_id in (p_a, p_b) and c.grade <> 'disproven') > 2 then
    return 'Together they’d have more than two parents. If two of the parents are the same person, join those first. If one is wrong, fix that first.'; end if;
  select d.title into photo from public.document_people x join public.document_people y on y.document_id = x.document_id and y.person_id = p_b and y.region is not null join public.documents d on d.id = x.document_id
    where x.person_id = p_a and x.region is not null and (x.file_id, x.region) is distinct from (y.file_id, y.region) limit 1;
  if photo is not null then return 'They’re marked as two different people in “' || photo || '”. If that’s wrong, fix the photo first.'; end if;
  return null;
end $$;
create function private.open_same(p_a uuid, p_b uuid) returns public.family_questions language sql stable security definer set search_path = '' as $$
  select * from public.family_questions where kind = 'same' and answer is null and least(person_id, other_id) = least(p_a, p_b) and greatest(person_id, other_id) = greatest(p_a, p_b) order by created_at limit 1 $$;
create function private.are_different(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.family_questions where kind = 'same' and answer = 'different' and least(person_id, other_id) = least(p_a, p_b) and greatest(person_id, other_id) = greatest(p_a, p_b)) $$;
create function private.must_own() returns void language plpgsql security definer set search_path = '' as $$
begin if not private.has_role(array['owner']) then raise exception using errcode = '42501', message = 'Only the owner can settle this'; end if; end $$;

-- “This is the same person as …” It's only passed on.
create function public.say_same(p_person uuid, p_other uuid, p_how text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a text; b text; set_no bigint; words text; how text := nullif(btrim(p_how), '');
begin
  perform private.must_edit();
  if p_person = p_other then perform private.no('That’s the same page. Choose someone else.'); end if;
  if length(how) > 500 then perform private.no('That’s too long.'); end if;
  select display_name into a from public.people where id = p_person for share; select display_name into b from public.people where id = p_other for share;
  if a is null or b is null then raise exception 'No such person'; end if;
  if (private.open_same(p_person, p_other)).id is not null then perform private.no('Someone has already suggested this, and it’s waiting to be looked at.'); end if;
  if private.are_different(p_person, p_other) and not private.has_role(array['owner']) then perform private.no('This has been looked at before: they’re two different people. If you know more, use “Something’s not right”.'); end if;
  words := a || ' and ' || b || ' are the same person';
  set_no := private.start_change('Suggested that ' || words);
  perform private.ask(set_no, 'same', p_person, 'Are ' || a || ' and ' || b || ' the same person?', words || coalesce(E'\n\nHow they know: ' || how, ''), jsonb_build_object('other_id', p_other));
  return jsonb_build_object('save', set_no, 'asked', false);
end $$;

-- What to know before joining: what stops it, and the birthdays and deaths, with whether they clash.
create function public.before_joining(p_a uuid, p_b uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.family_questions; r jsonb := '{}'; k text; x public.events; y public.events;
begin
  perform private.must_own();
  if p_a = p_b or (select count(*) from public.people where id in (p_a, p_b)) <> 2 then return null; end if;
  q := private.open_same(p_a, p_b);
  foreach k in array array['birth','death'] loop
    x := private.life_event(p_a, k); y := private.life_event(p_b, k);
    r := r || jsonb_build_object(k, jsonb_build_object('clash', x.id is not null and y.id is not null and x.id <> y.id and not private.agree(x, y),
      'a', case when x.id is not null then jsonb_build_object('id', x.id, 'date_text', x.date_text, 'place', (select name from public.places where id = x.place_id)) end,
      'b', case when y.id is not null then jsonb_build_object('id', y.id, 'date_text', y.date_text, 'place', (select name from public.places where id = y.place_id)) end));
  end loop;
  return r || jsonb_build_object('stop', private.cannot_join(p_a, p_b), 'said', q.said, 'asked_by', q.asked_by, 'different', private.are_different(p_a, p_b));
end $$;

create function private.settle_same(p_set bigint, p_a uuid, p_b uuid, p_words text, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare q public.family_questions := private.open_same(p_a, p_b); a text; b text;
begin
  if q.id is null then
    select display_name into a from public.people where id = p_a; select display_name into b from public.people where id = p_b;
    perform private.ask(p_set, 'same', p_a, 'Are ' || a || ' and ' || b || ' the same person?', p_words, jsonb_build_object('other_id', p_b));
    q := private.open_same(p_a, p_b);
  end if;
  perform private.edit_row(p_set, 'research_log', q.log_id, jsonb_build_object('next_step', null, 'outcome', (select outcome from public.research_log where id = q.log_id) || '. Settled by ' || private.teller() || ' on ' || private.today() || case p_answer when 'same' then ': the same person' else ': two different people' end));
  perform private.edit_row(p_set, 'family_questions', q.id, jsonb_build_object('answer', p_answer));
end $$;

create function public.not_same(p_a uuid, p_b uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a text; b text; set_no bigint;
begin
  perform private.must_own();
  select display_name into a from public.people where id = p_a for share; select display_name into b from public.people where id = p_b for share;
  if a is null or b is null or p_a = p_b then raise exception 'No such person'; end if;
  if private.are_different(p_a, p_b) and (private.open_same(p_a, p_b)).id is null then return jsonb_build_object('save', null, 'asked', false); end if;
  set_no := private.start_change('Said ' || a || ' and ' || b || ' are two different people');
  perform private.settle_same(set_no, p_a, p_b, a || ' and ' || b || ' are two different people', 'different');
  return jsonb_build_object('save', set_no, 'asked', false);
end $$;

-- Joins two records. p_named is the one whose name is shown. p_birth and p_death are the events to keep, needed only when the two clash.
create function public.join_people(p_a uuid, p_b uuid, p_named uuid, p_birth uuid, p_death uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  keep public.people; gone public.people; stop text; shown text; other_name text; set_no bigint; doc uuid; words text; k text; x public.events; y public.events; chosen uuid; r jsonb; s jsonb; titles jsonb; mine public.partnerships; theirs public.partnerships; them uuid;
  n public.person_names; id_ uuid; story text;
begin
  perform private.must_own();
  if p_a = p_b then raise exception 'One person'; end if;
  perform 1 from public.people where id in (p_a, p_b) order by id for update;
  select * into keep from public.people where id = private.stays(p_a, p_b); select * into gone from public.people where id = case when keep.id = p_a then p_b else p_a end;
  if keep.id is null or gone.id is null then perform private.no('One of these two isn’t here any more.'); end if;
  if p_named is null or p_named not in (p_a, p_b) then raise exception 'One of the two names'; end if;
  stop := private.cannot_join(p_a, p_b);
  if stop is not null then perform private.no(stop); end if;
  shown := case when p_named = keep.id then keep.display_name else gone.display_name end; other_name := case when p_named = keep.id then gone.display_name else keep.display_name end;
  words := keep.display_name || ' and ' || gone.display_name || ' are the same person';
  set_no := private.start_change('Joined ' || gone.display_name || ' and ' || keep.display_name || ' into one person');
  -- Names the app gave to photos say who's in them.
  select coalesce(jsonb_agg(d.id), '[]') into titles from public.documents d join public.document_people dp on dp.document_id = d.id and dp.person_id = gone.id where d.kind = 'photo' and d.title = private.photo_title(d.id);
  perform private.settle_same(set_no, p_a, p_b, words, 'same');

  -- One birth and one death. The more exact date wins when both could be true.
  foreach k in array array['birth','death'] loop
    x := private.life_event(keep.id, k); y := private.life_event(gone.id, k); chosen := case k when 'birth' then p_birth else p_death end;
    if x.id is null or y.id is null or x.id = y.id then continue; end if;
    if not private.agree(x, y) then
      if chosen is null or chosen not in (x.id, y.id) then
        if k = 'birth' then perform private.no('Choose which birth is right.'); else perform private.no('Choose which death is right.'); end if;
      end if;
    else
      select e.id into chosen from (values (x.id, x.date_from, x.date_to, x.place_id, x.claim_id, 1), (y.id, y.date_from, y.date_to, y.place_id, y.claim_id, 2)) e(id, f, t, p, c, n)
        order by e.f is null, coalesce(e.t, e.f) - e.f, private.on_record(e.c) desc, e.p is null, e.n limit 1;
    end if;
    if chosen = x.id then perform private.one_event(set_no, x, y, array[gone.id], shown); else perform private.one_event(set_no, y, x, array[keep.id], shown); end if;
  end loop;

  -- Couples. The same husband or wife on both sides is one marriage.
  for theirs in select * from public.partnerships where gone.id in (person_a, person_b) order by id for update loop
    them := case when theirs.person_a = gone.id then theirs.person_b else theirs.person_a end;
    select * into mine from public.partnerships where person_a = least(keep.id, them) and person_b = greatest(keep.id, them) order by kind = 'parents', id limit 1;
    if not found then
      perform private.edit_row(set_no, 'partnerships', theirs.id, jsonb_build_object('person_a', least(keep.id, them), 'person_b', greatest(keep.id, them)));
      continue;
    end if;
    foreach k in array array['marriage','divorce'] loop
      select * into x from private.couple_events(mine, k) limit 1; select * into y from private.couple_events(theirs, k) limit 1;
      if x.id is null or y.id is null or x.id = y.id or not private.agree(x, y) then continue; end if;
      if x.date_from is null or coalesce(y.date_to, y.date_from) - y.date_from < coalesce(x.date_to, x.date_from) - x.date_from then perform private.one_event(set_no, y, x, array[keep.id, them], shown);
      else perform private.one_event(set_no, x, y, array[gone.id, them], shown); end if;
    end loop;
    -- Knowing they married says more than knowing they had a child, and a divorce doesn't go against the wedding.
    if (mine.kind = 'parents' and theirs.kind <> 'parents') or (mine.kind = 'marriage' and theirs.kind = 'divorced') then
      perform private.edit_row(set_no, 'partnerships', mine.id, jsonb_build_object('kind', theirs.kind, 'claim_id', coalesce(theirs.claim_id, mine.claim_id)));
    end if;
    if mine.claim_id is not null and theirs.claim_id is not null then perform private.lend_evidence(set_no, theirs.claim_id, mine.claim_id, 'supports'); end if;
    perform private.take_away(set_no, 'partnerships', to_jsonb(theirs));
  end loop;

  -- Parents and children. A link both have is kept once, with the evidence from both. One marked wrong gives way.
  for r in select to_jsonb(l) from public.parent_child l where gone.id in (l.parent_id, l.child_id) loop
    k := case when (r->>'parent_id')::uuid = gone.id then 'parent_id' else 'child_id' end;
    select to_jsonb(l) into s from public.parent_child l where to_jsonb(l) @> (jsonb_build_object('parent_id', r->'parent_id', 'child_id', r->'child_id') || jsonb_build_object(k, keep.id)) limit 1;
    if s is null then perform private.hand_over(set_no, 'parent_child', r, k, keep.id); continue; end if;
    if (select grade from public.claims where id = (s->>'claim_id')::uuid) = 'disproven' and (select grade from public.claims where id = (r->>'claim_id')::uuid) <> 'disproven' then
      perform private.take_away(set_no, 'parent_child', s); perform private.hand_over(set_no, 'parent_child', r, k, keep.id);
    else
      if (select grade from public.claims where id = (r->>'claim_id')::uuid) <> 'disproven' then perform private.lend_evidence(set_no, (r->>'claim_id')::uuid, (s->>'claim_id')::uuid, 'supports'); end if;
      perform private.take_away(set_no, 'parent_child', r);
    end if;
  end loop;
  -- Friends, and placeholders between the two of them.
  for r in select to_jsonb(c) from public.close_ties c where gone.id in (c.person_id, c.close_to_id) loop
    k := case when (r->>'person_id')::uuid = gone.id then 'person_id' else 'close_to_id' end; them := (r->>case k when 'person_id' then 'close_to_id' else 'person_id' end)::uuid;
    if them = keep.id or exists(select 1 from public.close_ties where least(person_id, close_to_id) = least(keep.id, them) and greatest(person_id, close_to_id) = greatest(keep.id, them)) then perform private.take_away(set_no, 'close_ties', r);
    else perform private.hand_over(set_no, 'close_ties', r, k, keep.id); end if;
  end loop;

  for r in select to_jsonb(e) from public.event_people e where e.person_id = gone.id loop
    if exists(select 1 from public.event_people e where e.event_id = (r->>'event_id')::uuid and e.person_id = keep.id) then perform private.take_away(set_no, 'event_people', r); else perform private.hand_over(set_no, 'event_people', r, 'person_id', keep.id); end if;
  end loop;
  for r in select to_jsonb(f) from public.person_facts f where f.person_id = gone.id loop
    if exists(select 1 from public.person_facts f where f.claim_id = (r->>'claim_id')::uuid and f.person_id = keep.id) then perform private.take_away(set_no, 'person_facts', r); else perform private.hand_over(set_no, 'person_facts', r, 'person_id', keep.id); end if;
  end loop;
  -- On a paper with both, the one that says where they are in it is worth more.
  for r in select to_jsonb(d) from public.document_people d where d.person_id = gone.id loop
    select to_jsonb(d) into s from public.document_people d where d.document_id = (r->>'document_id')::uuid and d.person_id = keep.id;
    if s is not null and (s->'region' <> 'null' or r->'region' = 'null') then perform private.take_away(set_no, 'document_people', r);
    else
      if s is not null then perform private.take_away(set_no, 'document_people', s); end if;
      perform private.hand_over(set_no, 'document_people', r, 'person_id', keep.id);
    end if;
  end loop;

  -- Names. Nobody has two names at birth, so the second is kept as another name.
  if shown <> keep.display_name then perform private.edit_row(set_no, 'people', keep.id, jsonb_build_object('display_name', shown)); end if;
  for n in select * from public.person_names where person_id = gone.id order by id loop
    if exists(select 1 from public.person_names m where m.person_id = keep.id and lower(m.as_written) = lower(n.as_written) and (m.kind = n.kind or n.kind <> 'birth')) then perform private.take_away(set_no, 'person_names', to_jsonb(n));
    else perform private.edit_row(set_no, 'person_names', n.id, jsonb_build_object('person_id', keep.id, 'kind', case when n.kind = 'birth' and exists(select 1 from public.person_names where person_id = keep.id and kind = 'birth') then 'also known as' else n.kind end)); end if;
  end loop;
  doc := private.told(set_no, shown, words, null, array[keep.id]);
  if lower(other_name) <> lower(shown) and not exists(select 1 from public.person_names where person_id = keep.id and lower(as_written) = lower(other_name)) then
    perform private.add_row(set_no, 'person_names', jsonb_build_object('id', gen_random_uuid(), 'person_id', keep.id, 'kind', 'also known as', 'as_written', other_name, 'claim_id', private.new_claim(set_no, doc, shown || ' is also known as ' || other_name, 'probable', null)));
  end if;

  for id_ in select id from public.documents where aged_person_id = gone.id loop perform private.edit_row(set_no, 'documents', id_, jsonb_build_object('aged_person_id', keep.id)); end loop;
  for id_ in select id from public.helper_questions where person_id = gone.id loop perform private.edit_row(set_no, 'helper_questions', id_, jsonb_build_object('person_id', keep.id)); end loop;
  for id_ in select id from public.research_log where person_id = gone.id loop perform private.edit_row(set_no, 'research_log', id_, jsonb_build_object('person_id', keep.id)); end loop;
  for id_ in select id from public.family_questions where person_id = gone.id loop perform private.edit_row(set_no, 'family_questions', id_, jsonb_build_object('person_id', keep.id)); end loop;
  for id_ in select id from public.family_questions where other_id = gone.id loop perform private.edit_row(set_no, 'family_questions', id_, jsonb_build_object('other_id', keep.id)); end loop;
  for id_ in select (v #>> '{}')::uuid from jsonb_array_elements(titles) v loop perform private.edit_row(set_no, 'documents', id_, jsonb_build_object('title', private.photo_title(id_))); end loop;

  -- Both life stories stay, one after the other, until someone writes them as one. So do their translations.
  story := case when gone.bio_md is null or gone.bio_md = keep.bio_md then keep.bio_md when keep.bio_md is null then gone.bio_md else keep.bio_md || E'\n\n' || gone.bio_md end;
  if keep.bio_md is not null and gone.bio_md is not null and story <> keep.bio_md then
    insert into public.translations(lang, source_hash, text) select a.lang, private.text_hash(story), a.text || E'\n\n' || b.text from public.translations a join public.translations b on b.lang = a.lang and b.source_hash = private.text_hash(gone.bio_md)
      where a.source_hash = private.text_hash(keep.bio_md) and a.text <> '' and b.text <> '' on conflict do nothing;
  end if;
  perform private.edit_row(set_no, 'people', keep.id, jsonb_build_object('bio_md', story, 'sex', coalesce(keep.sex, gone.sex),
    'living_status', case when 'deceased' in (keep.living_status::text, gone.living_status::text) then 'deceased' when 'living' in (keep.living_status::text, gone.living_status::text) then 'living' else 'unknown' end)
    || case when keep.portrait_path is null and gone.portrait_path is not null then jsonb_build_object('portrait_path', gone.portrait_path, 'portrait_document_id', gone.portrait_document_id) else '{}' end);
  perform private.stale(set_no, keep.id);
  perform private.take_away(set_no, 'people', (select to_jsonb(p) from public.people p where p.id = gone.id));
  perform private.place_ties(set_no);
  return jsonb_build_object('save', set_no, 'person', keep.id, 'asked', false);
end $$;

-- Someone split in two isn't suggested again as one.
create function private.remember_split(p_set bigint, p_a uuid, p_b uuid, p_words text) returns void language sql security definer set search_path = '' as $$
  select private.add_row(p_set, 'family_questions', jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'kind', 'same', 'person_id', p_a, 'other_id', p_b, 'question', l.question, 'said', p_words, 'log_id', l.id, 'asked_by', auth.uid(), 'answer', 'different'))
    from public.changes c join public.research_log l on l.id = (c.after->>'id')::uuid where c.set_id = p_set and c.table_name = 'research_log' and c.action = 'add' $$;
do $$ declare f text := pg_catalog.pg_get_functiondef('public.split_person(uuid,text,text,jsonb,text)'::regprocedure); at text := '  -- Someone with no relatives left would be nowhere';
begin
  if position(at in f) = 0 then raise exception 'split_person has changed'; end if;
  execute replace(f, at, '  perform private.remember_split(set_no, p_person, new_id, words);' || E'\n' || at);
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('take_away','life_event','agree','lend_evidence','one_event','place_ties','now_placed','signs_in','stays','cannot_join','open_same','are_different','must_own','settle_same','remember_split') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f); end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('say_same','before_joining','not_same','join_people') loop
    execute format('revoke all on function %s from public, anon, service_role', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
