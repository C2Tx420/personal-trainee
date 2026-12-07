-- "Full upper" session (template key / session kind `full_upper`): Push + Pull in one session, picked via "Đổi buổi"
-- when a Push or Pull day was missed. Only widens two check constraints → older app builds keep working.
alter table public.session_templates drop constraint session_templates_key_check;
alter table public.session_templates add constraint session_templates_key_check
  check (key in ('push', 'pull', 'legs', 'upper', 'full_upper'));

alter table public.workout_sessions drop constraint workout_sessions_kind_check;
alter table public.workout_sessions add constraint workout_sessions_kind_check
  check (kind in ('push', 'pull', 'legs', 'upper', 'full_upper', 'push_light', 'pull_light', 'badminton', 'walk', 'zone2', 'core'));

-- Can re-run on a database already past this version: never move schema_version backwards.
update public.app_meta set value = greatest(value, '20261207000100') where key = 'schema_version';
