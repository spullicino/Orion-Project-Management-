-- =====================================================================
-- Orion Projects — 0050 Videos on task comments
--
-- Project files (task files, comment photos and videos, daily update
-- photos) can now be up to 200 MB each, so short site videos fit. The app
-- keeps other files at 25 MB.
-- Supabase also has a project-wide upload limit (Storage → Settings):
-- 50 MB on the free plan. Videos larger than that limit are refused there.
-- =====================================================================

update storage.buckets set file_size_limit = 209715200 where id = 'project-files';
