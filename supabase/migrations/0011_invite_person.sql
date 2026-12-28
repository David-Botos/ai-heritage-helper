-- An invite can say who the person is in the tree, so it opens on them the first time they sign in.
alter table private.invites add column person_id uuid references public.people on delete set null;
create index on private.invites(person_id);
create or replace function private.enroll_invited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.members(user_id, role, person_id)
      select new.id, i.role, i.person_id from private.invites i where i.email = lower(new.email)
      on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
