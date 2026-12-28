-- Where the tree starts for someone who isn't linked to a person in it: beside the owner.
-- Members can only read their own row, so this gives out that one id, and only to members.
create function public.default_start() returns uuid language sql stable security definer set search_path = '' as $$
  select m.person_id from public.members m
  where m.role = 'owner' and m.person_id is not null and (select private.has_role(array['viewer','editor','owner']))
  order by m.user_id limit 1
$$;
revoke all on function public.default_start() from public, anon;
grant execute on function public.default_start() to authenticated;
