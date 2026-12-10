-- Arena multiplayer moderation, chat history, admin commands, and visitor device logs.
-- Run in Supabase SQL Editor.

begin;

create table if not exists public.arena_moderation (
  visitor_id text primary key,
  guest_label text not null default '',
  muted_text boolean not null default false,
  muted_voice boolean not null default false,
  banned boolean not null default false,
  reason text not null default '',
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists arena_moderation_updated_at on public.arena_moderation;
create trigger arena_moderation_updated_at
  before update on public.arena_moderation
  for each row execute function public.portfolio_updated_at();

alter table public.arena_moderation enable row level security;
revoke all on public.arena_moderation from anon, authenticated;
grant select, insert, update, delete on public.arena_moderation to authenticated;

drop policy if exists "Admin manages arena moderation" on public.arena_moderation;
create policy "Admin manages arena moderation"
  on public.arena_moderation
  for all
  to authenticated
  using (public.is_portfolio_admin())
  with check (public.is_portfolio_admin());

create or replace function public.get_arena_moderation(p_visitor_id text)
returns table (
  visitor_id text,
  muted_text boolean,
  muted_voice boolean,
  banned boolean,
  reason text,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.visitor_id, m.muted_text, m.muted_voice, m.banned, m.reason, m.expires_at
  from public.arena_moderation m
  where m.visitor_id = p_visitor_id
    and (m.expires_at is null or m.expires_at > now());
$$;

revoke all on function public.get_arena_moderation(text) from public;
grant execute on function public.get_arena_moderation(text) to anon, authenticated;

create table if not exists public.arena_commands (
  id uuid primary key default gen_random_uuid(),
  action text not null check (
    action in (
      'kick',
      'ban',
      'unban',
      'mute_text',
      'unmute_text',
      'mute_voice',
      'unmute_voice',
      'delete_message',
      'clear_chat',
      'announce',
      'recall_all'
    )
  ),
  target_visitor_id text not null default '',
  target_client_id text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.arena_commands enable row level security;
revoke all on public.arena_commands from anon, authenticated;
grant select on public.arena_commands to anon, authenticated;
grant insert, delete on public.arena_commands to authenticated;

drop policy if exists "Public read arena commands" on public.arena_commands;
create policy "Public read arena commands"
  on public.arena_commands
  for select
  to anon, authenticated
  using (created_at > now() - interval '15 minutes');

drop policy if exists "Admin inserts arena commands" on public.arena_commands;
create policy "Admin inserts arena commands"
  on public.arena_commands
  for insert
  to authenticated
  with check (public.is_portfolio_admin());

drop policy if exists "Admin deletes arena commands" on public.arena_commands;
create policy "Admin deletes arena commands"
  on public.arena_commands
  for delete
  to authenticated
  using (public.is_portfolio_admin());

create table if not exists public.arena_messages (
  id text primary key,
  visitor_id text not null,
  client_id text not null,
  username text not null check (length(trim(username)) > 0 and length(username) <= 40),
  color text not null default '#00f0ff',
  body text not null check (length(trim(body)) > 0 and length(body) <= 240),
  created_at timestamptz not null default now()
);

alter table public.arena_messages enable row level security;
revoke all on public.arena_messages from anon, authenticated;
grant select, insert on public.arena_messages to anon, authenticated;
grant delete on public.arena_messages to authenticated;

drop policy if exists "Public read arena messages" on public.arena_messages;
create policy "Public read arena messages"
  on public.arena_messages
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Unmuted visitors insert arena messages" on public.arena_messages;
create policy "Unmuted visitors insert arena messages"
  on public.arena_messages
  for insert
  to anon, authenticated
  with check (
    not exists (
      select 1
      from public.arena_moderation m
      where m.visitor_id = arena_messages.visitor_id
        and (m.expires_at is null or m.expires_at > now())
        and (m.banned or m.muted_text)
    )
  );

drop policy if exists "Admin deletes arena messages" on public.arena_messages;
create policy "Admin deletes arena messages"
  on public.arena_messages
  for delete
  to authenticated
  using (public.is_portfolio_admin());

create table if not exists public.arena_visit_logs (
  id uuid primary key default gen_random_uuid(),
  visitor_id text not null,
  client_id text not null,
  guest_label text not null default '',
  device_type text not null default 'desktop',
  os text not null default '',
  browser text not null default '',
  screen text not null default '',
  language text not null default '',
  timezone text not null default '',
  touch_points integer not null default 0,
  user_agent text not null default '',
  entered_at timestamptz not null default now()
);

create index if not exists arena_visit_logs_entered_at_idx
  on public.arena_visit_logs (entered_at desc);

alter table public.arena_visit_logs enable row level security;
revoke all on public.arena_visit_logs from anon, authenticated;
grant insert on public.arena_visit_logs to anon, authenticated;
grant select, delete on public.arena_visit_logs to authenticated;

drop policy if exists "Visitors log arena entry" on public.arena_visit_logs;
create policy "Visitors log arena entry"
  on public.arena_visit_logs
  for insert
  to anon, authenticated
  with check (
    length(trim(visitor_id)) > 0
    and length(trim(client_id)) > 0
    and length(user_agent) <= 320
  );

drop policy if exists "Admin reads arena visit logs" on public.arena_visit_logs;
create policy "Admin reads arena visit logs"
  on public.arena_visit_logs
  for select
  to authenticated
  using (public.is_portfolio_admin());

drop policy if exists "Admin deletes arena visit logs" on public.arena_visit_logs;
create policy "Admin deletes arena visit logs"
  on public.arena_visit_logs
  for delete
  to authenticated
  using (public.is_portfolio_admin());

do $$
begin
  alter publication supabase_realtime add table public.arena_commands;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.arena_messages;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.arena_visit_logs;
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';

commit;
