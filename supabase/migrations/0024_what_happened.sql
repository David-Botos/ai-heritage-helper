-- What happened to a marriage: still together, divorced (and roughly when), or never married. A death is saved with save_life_event.
-- As in 0014, what a record says is only gone against by the owner. A divorce doesn't go against a wedding, so that is saved at once.

-- The couple's own events of one kind, such as their wedding or divorce.
create function private.couple_events(p_couple public.partnerships, p_kind text) returns setof public.events language sql stable security definer set search_path = '' as $$
  select e.* from public.events e where e.kind ~ ('^' || p_kind || '\M') and exists(select 1 from public.event_people x where x.event_id = e.id and x.person_id = p_couple.person_a) and exists(select 1 from public.event_people x where x.event_id = e.id and x.person_id = p_couple.person_b) order by e.date_from, e.id $$;
create function private.holds_more(p_claim uuid, p_couple uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.partnerships where claim_id = p_claim and id <> p_couple) or exists(select 1 from public.events where claim_id = p_claim) or exists(select 1 from public.parent_child where claim_id = p_claim)
    or exists(select 1 from public.person_names where claim_id = p_claim) or exists(select 1 from public.person_facts where claim_id = p_claim) or exists(select 1 from public.close_ties where claim_id = p_claim) $$;

-- p_seen is the kind of couple the page showed. The save is null if the tree says that already.
create function public.what_happened(p_a uuid, p_b uuid, p_kind text, p_year int, p_month int, p_day int, p_about boolean, p_how text, p_seen text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.partnerships; had public.events; e public.events; one text; two text; both_names text; set_no bigint; doc uuid; claim uuid; words text; what text; ntext text; nfrom date; nto date;
  dated boolean := p_year is not null or p_month is not null; date_new boolean := false; backed boolean; r jsonb;
begin
  perform private.must_edit();
  if p_kind is null or p_kind not in ('marriage','divorced','partner') then raise exception 'No such kind of couple'; end if;
  select * into c from public.partnerships where person_a = least(p_a, p_b) and person_b = greatest(p_a, p_b) order by kind = 'parents', id limit 1 for update;
  if not found or c.kind is distinct from p_seen then perform private.no('Someone changed this while you had it open. Close this and look at what it says now.'); end if;
  if length(p_how) > 500 then perform private.no('That’s too long.'); end if;
  select display_name into one from public.people where id = p_a; select display_name into two from public.people where id = p_b;
  both_names := one || ' and ' || two;

  if p_kind <> 'divorced' then dated := false; end if;
  if (p_kind = 'divorced') and ((p_year is not null and p_year not between 1000 and 2200) or p_month not between 1 and 12 or p_day not between 1 and 31 or (p_day is not null and p_month is null) or (p_year is null and p_month is not null)) then perform private.no('That isn’t a real date.'); end if;
  if dated then
    begin
      nfrom := make_date(p_year, coalesce(p_month, 1), coalesce(p_day, 1));
      nto := case when p_day is not null then nfrom when p_month is not null then (nfrom + interval '1 month - 1 day')::date else make_date(p_year, 12, 31) end;
    exception when others then perform private.no('That isn’t a real date.'); end;
    ntext := concat_ws(' ', case when p_about then 'about' end, p_day, case when p_month is not null then to_char(nfrom, 'FMMonth') end, p_year);
    if nfrom > (now() at time zone 'utc')::date + 1 then perform private.no('That date hasn’t happened yet.'); end if;
    select * into e from private.couple_events(c, 'marriage') limit 1;
    if nto < e.date_from then perform private.no('That would put the divorce before the wedding. Check the year.'); end if;
  end if;
  select * into had from private.couple_events(c, 'divorce') limit 1;
  date_new := dated and ntext is distinct from had.date_text;
  if c.kind = p_kind and not date_new then return jsonb_build_object('save', null, 'asked', false); end if;

  words := case p_kind when 'marriage' then both_names || ' are married, and didn’t divorce' when 'partner' then both_names || ' never married' else both_names || ' divorced' || coalesce(case when ntext ~ '^\d{1,2} [A-Z]' then ' on ' when ntext ~ '^(\d{4}|[A-Z])' then ' in ' else ' ' end || ntext, '') end;
  what := case p_kind when 'marriage' then 'Marked ' || both_names || ' as married' when 'partner' then 'Marked ' || both_names || ' as never married' else case when date_new and (c.kind = 'divorced' or had.id is not null) then 'Changed when ' || both_names || ' divorced' else 'Marked ' || both_names || ' as divorced' end end;
  -- Does this go against a record?
  backed := case p_kind
    when 'divorced' then date_new and had.date_text is not null and private.on_record(had.claim_id)
    when 'marriage' then private.on_record(had.claim_id) or (c.kind = 'divorced' and private.on_record(c.claim_id))
    else private.on_record(had.claim_id) or (c.kind in ('marriage','divorced') and private.on_record(c.claim_id)) or exists(select 1 from private.couple_events(c, 'marriage') m where private.on_record(m.claim_id)) end;
  if coalesce(backed, false) and not private.has_role(array['owner']) then
    set_no := private.start_change('Said something’s not right about ' || one);
    doc := private.told(set_no, both_names, words, p_how, array[p_a, p_b]);
    perform private.ask(set_no, 'wrong', p_a, 'What happened to the marriage of ' || both_names || '?', words, null);
    return jsonb_build_object('save', set_no, 'asked', true);
  end if;

  set_no := private.start_change(what);
  doc := private.told(set_no, both_names, words, p_how, array[p_a, p_b]);
  -- A divorce that already has its own finding is only backed up.
  if p_kind = 'divorced' and had.claim_id is not null and not date_new then
    claim := had.claim_id;
    perform private.add_row(set_no, 'claim_evidence', jsonb_build_object('claim_id', claim, 'document_id', doc, 'stance', 'supports', 'directness', 'direct', 'quote', words));
  else claim := private.new_claim(set_no, doc, words, 'probable', p_how); end if;
  if p_kind = 'divorced' then
    if had.id is null then
      had.id := (private.add_row(set_no, 'events', jsonb_build_object('kind', 'divorce', 'date_text', ntext, 'date_from', nfrom, 'date_to', nto, 'claim_id', claim))->>'id')::uuid;
      perform private.add_row(set_no, 'event_people', jsonb_build_object('event_id', had.id, 'person_id', p_a, 'role', 'subject'));
      perform private.add_row(set_no, 'event_people', jsonb_build_object('event_id', had.id, 'person_id', p_b, 'role', 'subject'));
    elsif date_new then
      perform private.edit_row(set_no, 'events', had.id, jsonb_build_object('date_text', ntext, 'date_from', nfrom, 'date_to', nto, 'claim_id', claim));
      -- An earlier date turned out wrong. A divorce that had no date was only made clearer.
      if had.date_text is not null and had.claim_id is not null and not private.holds_more(had.claim_id, gen_random_uuid()) then perform private.edit_row(set_no, 'claims', had.claim_id, '{"grade":"disproven"}'); end if;
    end if;
  else
    -- What no longer holds is taken away. Its finding stays, marked wrong, unless something else rests on it.
    for e in select * from private.couple_events(c, 'divorce') union all select * from private.couple_events(c, 'marriage') where p_kind = 'partner' loop
      for r in select to_jsonb(x) from public.event_people x where x.event_id = e.id loop
        delete from public.event_people x where to_jsonb(x) = r;
        insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'event_people', r);
      end loop;
      delete from public.events x where x.id = e.id returning to_jsonb(x) into r;
      insert into public.changes(set_id, action, table_name, before) values (set_no, 'remove', 'events', r);
      if e.claim_id is not null and e.claim_id is distinct from c.claim_id and not private.holds_more(e.claim_id, gen_random_uuid()) then perform private.edit_row(set_no, 'claims', e.claim_id, '{"grade":"disproven"}'); end if;
    end loop;
  end if;
  -- The wedding's own finding still holds after a divorce. Otherwise the couple rests on what was said now.
  if c.kind <> p_kind then perform private.edit_row(set_no, 'partnerships', c.id, jsonb_build_object('kind', p_kind) || case when p_kind = 'divorced' and c.kind = 'marriage' and c.claim_id is not null then '{}'::jsonb else jsonb_build_object('claim_id', claim) end); end if;
  if p_kind <> 'divorced' and c.kind in ('marriage','divorced') and c.claim_id is not null and not private.holds_more(c.claim_id, c.id) then perform private.edit_row(set_no, 'claims', c.claim_id, '{"grade":"disproven"}'); end if;
  perform private.stale(set_no, p_a); perform private.stale(set_no, p_b);
  return jsonb_build_object('save', set_no, 'asked', false);
end $$;

revoke all on function private.couple_events(public.partnerships, text), private.holds_more(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.what_happened(uuid, uuid, text, int, int, int, boolean, text, text) from public, anon, service_role;
grant execute on function public.what_happened(uuid, uuid, text, int, int, int, boolean, text, text) to authenticated;
