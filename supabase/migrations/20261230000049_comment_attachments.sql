-- =====================================================================
-- Orion Projects — 0049 Files and photos on task comments
--
-- A comment can carry files (e.g. site photos). Whoever can comment on the
-- project's tasks — technicians on the project included — attaches files to
-- their own comments. Deleting the comment deletes its files.
-- Comment files show under the comment, not in the task's Files list.
-- Needs 0047.
-- =====================================================================

alter table public.attachments add column if not exists comment_id uuid references public.comments (id) on delete cascade;
create index if not exists attachments_comment_idx on public.attachments (comment_id) where comment_id is not null;

drop policy if exists "attachments: comment author insert" on public.attachments;
create policy "attachments: comment author insert" on public.attachments
  for insert to authenticated with check (
    uploaded_by = auth.uid()
    and attachments.comment_id is not null
    and exists (
      select 1 from public.comments c
      where c.id = attachments.comment_id and c.author_id = auth.uid() and c.task_id = attachments.task_id
    )
    and app.can_edit_project(app.task_project(attachments.task_id))
  );
