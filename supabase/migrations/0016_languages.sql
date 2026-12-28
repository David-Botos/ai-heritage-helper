-- The app in more than one language. English is what gets written and edited; a translation sits beside it.

-- The language someone's app opens in. Empty means their phone decides. Each phone can still be switched.
alter table members add column language text check (language in ('en','id'));
alter table private.invites add column language text check (language in ('en','id'));
create or replace function private.enroll_invited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.members(user_id, role, person_id, language)
      select new.id, i.role, i.person_id, i.language from private.invites i where i.email = lower(new.email)
      on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
create function public.set_language(p_lang text) returns void language sql security definer set search_path = '' as $$
  update public.members set language = p_lang where user_id = (select auth.uid()) $$;

-- A translation belongs to the exact words it was made from. Change the words and it no longer applies, so the new
-- English shows until someone translates it. Undo the change and the old translation is right again.
-- An empty translation means the words are in that language already.
create table translations(
  lang text not null check (lang in ('id')),
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  text text not null,
  made_at timestamptz not null default now(),
  primary key(lang, source_hash)
);
alter table translations enable row level security;
revoke all on translations from anon, authenticated, service_role;
grant select on translations to authenticated, service_role;
create policy member_read on translations for select to authenticated using ((select private.has_role(array['viewer','editor','owner'])));

create function private.text_hash(p_text text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p_text, 'UTF8')), 'hex') $$;
-- One object instead of rows, so a long page isn't cut off at the API's row limit.
create function public.translations_for(p_lang text, p_hashes text[]) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(source_hash, text), '{}') from public.translations where lang = p_lang and source_hash = any(p_hashes) $$;

-- Everything the app shows that has no translation yet, the most read first. Records' own words, quotes and research notes stay as they are.
create function public.texts_to_translate(p_lang text) returns jsonb language sql stable security definer set search_path = '' as $$
  with shown(n, what, id, text) as (
    select 1, 'people.bio_md', id::text, bio_md from public.people
    union all select 2, 'documents.title', id::text, title from public.documents
    union all select 3, 'documents.story_title', id::text, story_title from public.documents
    union all select 4, 'documents.story', id::text, story from public.documents
    union all select 5, 'events.kind', id::text, kind from public.events
    union all select 6, 'events.why_moved', id::text, why_moved from public.events
    union all select 7, 'events.world_then', id::text, world_then from public.events
    union all select 8, 'helper_questions.question', id::text, question from public.helper_questions
    union all select 9, 'documents.translation', id::text, translation from public.documents
    union all select 10, 'document_people.role', document_id::text, role from public.document_people where role not in ('named','subject','mentioned')
    union all select 10, 'documents.rights', id::text, rights from public.documents
    union all select 11, 'claims.statement', id::text, statement from public.claims where grade <> 'disproven'
    union all select 12, 'claims.rationale', id::text, rationale from public.claims where grade <> 'disproven'
  ), once as (select distinct on (text) n, what, id, text from shown where btrim(text) <> '' order by text, n, id)
  select coalesce(jsonb_agg(jsonb_build_object('what', what, 'id', id, 'text', text) order by n, id), '[]') from once
    where not exists(select 1 from public.translations t where t.lang = p_lang and t.source_hash = private.text_hash(once.text)) $$;

-- Saves translations: [{"from":"the exact English","to":"…"}]. They only sit beside the family's data, so they aren't part of its history.
create function public.save_translations(p_key uuid, p_lang text, p_items jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not exists(select 1 from public.upload_keys u join public.members m on m.user_id = u.created_by and m.role = 'owner'
                where u.id = p_key and u.can_edit_data and u.revoked_at is null and u.expires_at > now()) then
    raise exception 'This key can''t change family data';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 1000 then raise exception 'Send a list of 1 to 1000 translations'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i->'from') is distinct from 'string' or jsonb_typeof(i->'to') is distinct from 'string' or btrim(i->>'from') = '') then raise exception 'Each translation needs "from" and "to"'; end if;
  insert into public.translations(lang, source_hash, text)
    select distinct on (private.text_hash(i->>'from')) p_lang, private.text_hash(i->>'from'), btrim(i->>'to') from jsonb_array_elements(p_items) i
    on conflict (lang, source_hash) do update set text = excluded.text, made_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- A memory told in another language has its English in `translation`. New words need a new one.
create function private.memory_reworded() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.memory_by is not null and new.transcript is distinct from old.transcript and new.translation is not distinct from old.translation then new.translation := null; end if;
  return new;
end $$;
create trigger memory_reworded before update on documents for each row execute function private.memory_reworded();

revoke all on function private.memory_reworded(), private.text_hash(text) from public, anon, authenticated, service_role;
revoke all on function public.set_language(text), public.translations_for(text, text[]), public.texts_to_translate(text), public.save_translations(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_language(text), public.translations_for(text, text[]) to authenticated;
grant execute on function public.texts_to_translate(text), public.save_translations(uuid, text, jsonb) to service_role;
