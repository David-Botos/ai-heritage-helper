create type grade as enum ('proven','probable','possible','unresolved','disproven');
create type living as enum ('living','deceased','unknown');
create table people(id uuid primary key default gen_random_uuid(), display_name text not null, sex text, living_status living not null default 'unknown', bio_md text, created_at timestamptz default now());
create table places(id uuid primary key default gen_random_uuid(), name text not null, historical_jurisdiction text, country text, lat float8, lng float8);
create table repositories(id uuid primary key default gen_random_uuid(), name text not null, url text);
create table documents(id uuid primary key default gen_random_uuid(), repository_id uuid references repositories, kind text not null, title text not null, date_text text, date_from date, date_to date, place_id uuid references places, citation text not null, source_url text, originality text not null, independence_group text not null, rights text not null, transcript text, translation text, search tsvector generated always as (to_tsvector('simple', coalesce(title,'')||' '||coalesce(transcript,''))) stored);
create index on documents using gin(search);
create table document_files(id uuid primary key default gen_random_uuid(), document_id uuid not null references documents on delete cascade, page int not null default 1, bucket text not null, object_path text not null, mime text not null, sha256 text not null, width int, height int, unique(document_id,page), unique(bucket,object_path));
create table claims(id uuid primary key default gen_random_uuid(), statement text not null, grade grade not null, rationale text);
create table claim_evidence(claim_id uuid references claims on delete cascade, document_id uuid references documents, stance text not null check(stance in('supports','contradicts')), directness text not null, locator text, quote text, primary key(claim_id,document_id));
create table person_names(id uuid primary key default gen_random_uuid(), person_id uuid not null references people on delete cascade, kind text not null, given text, surname text, as_written text, claim_id uuid references claims);
create table parent_child(parent_id uuid references people, child_id uuid references people, kind text not null default 'biological', claim_id uuid not null references claims, primary key(parent_id,child_id,kind), check(parent_id<>child_id));
create table partnerships(id uuid primary key default gen_random_uuid(), person_a uuid not null references people, person_b uuid not null references people, kind text not null, claim_id uuid references claims, check(person_a<person_b));
create table events(id uuid primary key default gen_random_uuid(), kind text not null, date_text text, date_from date, date_to date, place_id uuid references places, claim_id uuid references claims);
create table event_people(event_id uuid references events on delete cascade, person_id uuid references people, role text not null, primary key(event_id,person_id,role));
create table document_people(document_id uuid references documents on delete cascade, person_id uuid references people, role text, file_id uuid references document_files, region jsonb, primary key(document_id,person_id));
create table research_log(id uuid primary key default gen_random_uuid(), question text not null, person_id uuid references people, repository_id uuid references repositories, query text, coverage text, outcome text not null, next_step text, searched_at timestamptz default now());
create table members(user_id uuid primary key, role text not null check(role in('viewer','editor','owner')), person_id uuid references people);
create type review_status as enum ('lead','accepted','rejected');
alter table documents add column review_status review_status not null default 'lead', add column review_note text;
alter table documents add constraint documents_kind_check check (kind in ('newspaper','photo','certificate','census','military','immigration','letter','obituary','interview','story','other'));
alter table members add constraint members_user_fk foreign key (user_id) references auth.users(id) on delete cascade;

-- foreign-key indexes
create index on documents(repository_id); create index on documents(place_id);
create index on claim_evidence(document_id);
create index on person_names(person_id); create index on person_names(claim_id);
create index on parent_child(child_id); create index on parent_child(claim_id);
create index on partnerships(person_a); create index on partnerships(person_b); create index on partnerships(claim_id);
create index on events(place_id); create index on events(claim_id);
create index on event_people(person_id);
create index on document_people(person_id); create index on document_people(file_id);
create index on research_log(person_id); create index on research_log(repository_id);
create index on members(person_id);

-- private helpers: not exposed through the API
create schema private;
create table private.invites(email text primary key check (email = lower(email)), role text not null check (role in ('viewer','editor','owner')));
alter table private.invites enable row level security;
create function private.has_role(roles text[]) returns boolean language sql stable security definer set search_path = '' as
$$ select exists(select 1 from public.members where user_id = (select auth.uid()) and role = any(roles)) $$;
-- a new login becomes a member only once its email is confirmed and was invited
create function private.enroll_invited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.members(user_id, role)
      select new.id, i.role from private.invites i where i.email = lower(new.email)
      on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
create trigger enroll_invited after insert or update of email_confirmed_at on auth.users for each row execute function private.enroll_invited();
revoke all on function private.enroll_invited() from public;
revoke all on function private.has_role(text[]) from public;
grant usage on schema private to authenticated;
grant execute on function private.has_role(text[]) to authenticated;

do $$ declare t text; begin
  foreach t in array array['people','places','repositories','documents','document_files','claims','claim_evidence','person_names','parent_child','partnerships','events','event_people','document_people','research_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy member_read on public.%I for select to authenticated using ((select private.has_role(array[''viewer'',''editor'',''owner''])))', t);
    execute format('create policy editor_insert on public.%I for insert to authenticated with check ((select private.has_role(array[''editor'',''owner''])))', t);
    execute format('create policy editor_update on public.%I for update to authenticated using ((select private.has_role(array[''editor'',''owner'']))) with check ((select private.has_role(array[''editor'',''owner''])))', t);
    execute format('create policy editor_delete on public.%I for delete to authenticated using ((select private.has_role(array[''editor'',''owner''])))', t);
  end loop;
end $$;
alter table public.members enable row level security;
revoke all on public.members from anon, authenticated;
grant select on public.members to authenticated;
create policy own_row on public.members for select to authenticated using (user_id = (select auth.uid()));

insert into storage.buckets(id, name, public, file_size_limit) values ('originals','originals',false,52428800), ('derivatives','derivatives',false,5242880);
create policy family_read on storage.objects for select to authenticated using (bucket_id in ('originals','derivatives') and (select private.has_role(array['viewer','editor','owner'])));
create policy family_insert on storage.objects for insert to authenticated with check (bucket_id in ('originals','derivatives') and (select private.has_role(array['editor','owner'])));
