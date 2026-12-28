-- Only invited people get an account, an invite works even if they tried to sign in first, and nobody takes over what someone else added.

-- The sign-in server makes accounts as supabase_auth_admin, so this is every sign-up there is. Someone who isn't invited gets no account and no email.
create function private.only_invited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from private.invites where email = lower(new.email)) then raise exception using errcode = '42501', message = 'Not invited'; end if;
  return new;
end $$;
create trigger only_invited before insert on auth.users for each row when (current_user = 'supabase_auth_admin') execute function private.only_invited();

-- Someone who made an account before they were invited is let in as soon as they are. enroll_invited does the same the other way round.
create function private.enroll_waiting() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.members(user_id, role, person_id, language)
    select u.id, new.role, new.person_id, new.language from auth.users u where lower(u.email) = new.email and u.email_confirmed_at is not null
    on conflict (user_id) do nothing;
  return null;
end $$;
create trigger enroll_waiting after insert or update of email on private.invites for each row execute function private.enroll_waiting();
revoke all on function private.only_invited(), private.enroll_waiting() from public, anon, authenticated, service_role;

-- As before, and now: who added a document can't be changed. Only they, or the owner, may reword a memory or replace or remove a photo.
create or replace function public.save_with_claude(p_note text, p_changes jsonb, p_check boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare set_no bigint; done jsonb;
begin
  perform private.must_be_claude();
  insert into public.change_sets(note, made_with, made_by) values (p_note, 'claude', auth.uid()) returning id into set_no;
  done := private.apply_changes(set_no, p_changes, true);
  if exists(select 1 from jsonb_array_elements(p_changes) c where 'documents' in (c->>'add', c->>'edit') and (coalesce(c->'row', '{}') || coalesce(c->'set', '{}')) ? 'uploaded_by') then
    raise exception 'Who added a document can''t be set';
  end if;
  if p_check is not false then raise exception using errcode = 'FT001', message = 'These changes would work'; end if;
  return done;
end $$;
