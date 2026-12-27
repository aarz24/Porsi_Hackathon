-- Run as the database administrator. Add members explicitly using existing
-- auth.users IDs. Signing up never grants access to the shared workspace.
begin;

create table if not exists public.porsi_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username collate "C" ~ '^[a-z0-9._-]{3,32}$'),
  role text not null check (role in ('owner', 'member'))
);

create unique index if not exists porsi_one_owner on public.porsi_members (role)
  where role = 'owner';

create table if not exists public.porsi_shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (
    char_length(name) between 1 and 60 and name = btrim(name)
    and name collate "C" !~ '[[:cntrl:]]'
  ),
  revision integer not null check (revision > 0),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  -- Replay compares the serialized data. Keep the original key order and bytes.
  journal text not null check (json_typeof(journal::json) = 'object'),
  matched integer not null check (matched between 0 and offered),
  offered integer not null check (offered >= 0),
  blocked boolean not null
);

create table if not exists public.porsi_activity (
  shift_id uuid not null references public.porsi_shifts(id) on delete cascade,
  revision integer not null check (revision > 0),
  action text not null check (action in ('create', 'edit', 'cancel', 'message', 'simulate', 'restore', 'undo', 'reset')),
  -- Preserve attribution when the account is removed.
  username text not null check (username collate "C" ~ '^[a-z0-9._-]{3,32}$'),
  updated_at timestamptz not null,
  primary key (shift_id, revision)
);

alter table public.porsi_members enable row level security;
alter table public.porsi_shifts enable row level security;
alter table public.porsi_activity enable row level security;

-- Supabase projects may grant broad default privileges on new public tables.
-- service_role bypasses RLS, so remove its direct write permissions too.
revoke all on public.porsi_members, public.porsi_shifts, public.porsi_activity
  from public, anon, authenticated, service_role;
grant select on public.porsi_members, public.porsi_shifts, public.porsi_activity
  to authenticated, service_role;

drop policy if exists porsi_self on public.porsi_members;
create policy porsi_self on public.porsi_members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists porsi_read_shifts on public.porsi_shifts;
create policy porsi_read_shifts on public.porsi_shifts for select to authenticated
  using (exists (select 1 from public.porsi_members where user_id = (select auth.uid())));

drop policy if exists porsi_read_activity on public.porsi_activity;
create policy porsi_read_activity on public.porsi_activity for select to authenticated
  using (exists (select 1 from public.porsi_members where user_id = (select auth.uid())));

-- The server authenticates p_actor and replays the command before calling this
-- function. Its caller cannot supply a username, timestamp or new revision.
create or replace function public.porsi_commit(
  p_actor uuid, p_id uuid, p_expected integer, p_name text, p_journal text,
  p_matched integer, p_offered integer, p_blocked boolean, p_action text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_name text;
  saved public.porsi_shifts%rowtype;
begin
  -- Hold the membership stable through the write, including concurrent revocation.
  select username into actor_name from public.porsi_members
    where user_id = p_actor for share;
  if not found then
    raise sqlstate 'PT403' using message = 'Workspace membership required.';
  end if;

  if p_expected is null or p_action is null then
    raise sqlstate 'PT400' using message = 'Missing revision or action.';
  end if;
  if p_id is null then
    if p_expected <> 0 or p_action <> 'create' then
      raise sqlstate 'PT400' using message = 'Invalid shift creation.';
    end if;
    insert into public.porsi_shifts (name, revision, journal, matched, offered, blocked)
      values (btrim(p_name), 1, p_journal, p_matched, p_offered, p_blocked)
      returning * into saved;
  else
    if p_expected < 1 or p_name is not null
        or p_action not in ('edit', 'cancel', 'message', 'simulate', 'restore', 'undo', 'reset') then
      raise sqlstate 'PT400' using message = 'Invalid shift update.';
    end if;
    -- Check and increment together. A concurrent winner changes the predicate
    -- for any writer waiting on the same row.
    update public.porsi_shifts set
      revision = revision + 1, updated_at = clock_timestamp(), journal = p_journal,
      matched = p_matched, offered = p_offered, blocked = p_blocked
      where id = p_id and revision = p_expected
      returning * into saved;
    if not found then
      if exists (select 1 from public.porsi_shifts where id = p_id) then
        raise sqlstate 'PT409' using message = 'Shift has changed.';
      end if;
      raise sqlstate 'PT404' using message = 'Shift not found.';
    end if;
  end if;

  delete from public.porsi_activity
    where shift_id = saved.id and (p_action = 'reset' or revision <= saved.revision - 30);
  insert into public.porsi_activity (shift_id, revision, action, username, updated_at)
    values (saved.id, saved.revision, p_action, actor_name, saved.updated_at);
  return to_jsonb(saved);
exception
  when invalid_text_representation or not_null_violation or check_violation then
    raise sqlstate 'PT400' using message = 'Invalid shift data.';
end;
$$;

revoke all on function public.porsi_commit(uuid, uuid, integer, text, text, integer, integer, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.porsi_commit(uuid, uuid, integer, text, text, integer, integer, boolean, text)
  to service_role;

commit;
