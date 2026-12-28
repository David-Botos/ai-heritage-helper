-- Keys that let a helper add pictures through the add-picture function. Only a fingerprint of each key is kept.
create table upload_keys(
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index on upload_keys(created_by);
alter table upload_keys enable row level security;
revoke all on upload_keys from anon, authenticated;
grant select (id, name, created_at, expires_at, last_used_at, revoked_at), insert (name, key_hash), update (revoked_at) on upload_keys to authenticated;
grant select, update on upload_keys to service_role;
create policy owner_read on upload_keys for select to authenticated using ((select private.has_role(array['owner'])));
create policy owner_insert on upload_keys for insert to authenticated with check ((select private.has_role(array['owner'])) and created_by = (select auth.uid()));
create policy owner_switch_off on upload_keys for update to authenticated using ((select private.has_role(array['owner']))) with check ((select private.has_role(array['owner'])));
