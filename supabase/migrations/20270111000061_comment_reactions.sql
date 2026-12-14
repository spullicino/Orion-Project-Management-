-- =====================================================================
-- 0061 · Emoji reactions on task comments (project tasks and General tasks)
--   • Anyone who can open the task reacts with 👍 ❤️ 😂 😮 🎉 ✅ 🙏 👀 (the
--     same set as Chats); tap again to take it back.
--   • The comment's author is told ("Mark reacted 👍 to your comment on …";
--     notification type comment.reaction, can be switched off).
--   • A reaction from someone else counts as the reply for nudges (0060): the
--     Nudge button goes, the automatic reminder isn't sent, and the comment
--     leaves "Waiting for a reply".
-- Needs 0060 (comment nudges).
-- =====================================================================

create table public.comment_reactions (
  id                 uuid primary key default gen_random_uuid(),
  task_comment_id    uuid references public.comments (id) on delete cascade,
  general_comment_id uuid references public.general_task_comments (id) on delete cascade,
  user_id            uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  emoji              text not null check (emoji in ('👍', '❤️', '😂', '😮', '🎉', '✅', '🙏', '👀')),
  created_at         timestamptz not null default now(),
  check ((task_comment_id is null) <> (general_comment_id is null)),
  unique (task_comment_id, user_id, emoji),
  unique (general_comment_id, user_id, emoji)
);
create index comment_reactions_general_idx on public.comment_reactions (general_comment_id) where general_comment_id is not null;

alter table public.comment_reactions enable row level security;
revoke all on public.comment_reactions from public, anon, authenticated;
grant select, insert, delete on public.comment_reactions to authenticated;
grant all on public.comment_reactions to service_role;

-- Whoever can open the task sees the reactions and can react.
create or replace function app.can_react_comment(p_task_comment uuid, p_general_comment uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select app.is_active() and coalesce(
    (select app.can_see_task(c.task_id) from public.comments c where c.id = p_task_comment),
    (select app.can_see_general_task(c.task_id) from public.general_task_comments c where c.id = p_general_comment),
    false)
$$;
revoke all on function app.can_react_comment(uuid, uuid) from public, anon;
grant execute on function app.can_react_comment(uuid, uuid) to authenticated, service_role;

create policy "comment reactions: read with the task" on public.comment_reactions
  for select to authenticated using (app.can_react_comment(task_comment_id, general_comment_id));
create policy "comment reactions: add own" on public.comment_reactions
  for insert to authenticated with check (user_id = auth.uid() and app.can_react_comment(task_comment_id, general_comment_id));
create policy "comment reactions: remove own" on public.comment_reactions
  for delete to authenticated using (user_id = auth.uid());

-- Tell the comment's author (not for reacting to your own comment).
create or replace function app.on_comment_reaction()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  x record;
begin
  select * into x from app.comment_ctx(coalesce(new.task_comment_id, new.general_comment_id));
  if x.task_id is null or x.author_id is null or x.author_id = new.user_id then
    return null;
  end if;
  perform app.notify(x.author_id, 'comment.reaction',
    app.person_name(new.user_id) || ' reacted ' || new.emoji || ' to your comment on “' || x.task_title || '”',
    case when x.body = '📎' then 'A file' else left(x.body, 200) end,
    x.link, x.project_id, case when x.kind = 'task' then x.task_id end, new.user_id);
  return null;
end;
$$;
create trigger comment_reactions_notify after insert on public.comment_reactions
  for each row execute function app.on_comment_reaction();

-- Answered (for nudges): someone else commented on the task afterwards, or reacted to the comment.
create or replace function app.comment_answered(p_comment uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.comments c join public.comments r on r.task_id = c.task_id
    where c.id = p_comment and r.created_at > c.created_at and r.author_id is distinct from c.author_id
  ) or exists (
    select 1 from public.general_task_comments c join public.general_task_comments r on r.task_id = c.task_id
    where c.id = p_comment and r.created_at > c.created_at and r.author_id is not null and r.author_id is distinct from c.author_id
  ) or exists (
    select 1 from public.comment_reactions x
    left join public.comments c on c.id = x.task_comment_id
    left join public.general_task_comments g on g.id = x.general_comment_id
    where (x.task_comment_id = p_comment or x.general_comment_id = p_comment)
      and x.user_id is distinct from coalesce(c.author_id, g.author_id)
  )
$$;
