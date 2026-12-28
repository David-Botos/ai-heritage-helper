-- What the records say about a person, kept apart from what we work out from them.
-- Grade, reasoning and evidence stay on the claim.
create table person_facts(
  person_id uuid not null references people on delete cascade,
  claim_id uuid not null references claims on delete cascade,
  basis text not null check (basis in ('stated','inferred')),
  sort int not null default 0,
  primary key(person_id, claim_id)
);
create index on person_facts(claim_id);
alter table public.person_facts enable row level security;
revoke all on public.person_facts from anon;
grant select, insert, update, delete on public.person_facts to authenticated;
create policy member_read on public.person_facts for select to authenticated using ((select private.has_role(array['viewer','editor','owner'])));
create policy editor_insert on public.person_facts for insert to authenticated with check ((select private.has_role(array['editor','owner'])));
create policy editor_update on public.person_facts for update to authenticated using ((select private.has_role(array['editor','owner']))) with check ((select private.has_role(array['editor','owner'])));
create policy editor_delete on public.person_facts for delete to authenticated using ((select private.has_role(array['editor','owner'])));
