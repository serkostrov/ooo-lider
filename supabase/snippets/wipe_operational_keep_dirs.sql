-- =============================================================================
-- Очистка оперативных данных «как с нуля»
-- SQL Editor → вставить ЦЕЛИКОМ → Run (роль postgres)
--
-- УДАЛЯЕТ:
--   объекты, этапы, заявки, историю, файлы (метаданные),
--   сообщения/статус-запросы по этапам, уведомления, связи контактов с этапами
--
-- ОСТАВЛЯЕТ:
--   справочники, внешние контакты,
--   реестр целиком (журналы + registry_entries)
-- =============================================================================

do $$
begin
  perform set_config('lider.rpc', 'on', true);

  -- --- уведомления / служебное ---
  if to_regclass('public.notification_deliveries') is not null then
    delete from public.notification_deliveries;
  end if;
  if to_regclass('public.notification_reads') is not null then
    delete from public.notification_reads;
  end if;
  if to_regclass('public.telegram_link_codes') is not null then
    delete from public.telegram_link_codes;
  end if;
  if to_regclass('public.password_reset_requests') is not null then
    delete from public.password_reset_requests;
  end if;
  if to_regclass('public.user_settings') is not null then
    delete from public.user_settings;
  end if;

  -- реестр НЕ трогаем (ни journals, ни entries)

  -- --- заявки ---
  if to_regclass('public.request_comment_mentions') is not null then
    delete from public.request_comment_mentions;
  end if;
  if to_regclass('public.request_comments') is not null then
    delete from public.request_comments;
  end if;
  if to_regclass('public.request_field_values') is not null then
    delete from public.request_field_values;
  end if;

  -- --- этапы: сообщения / запросы статуса / внешние контакты на этапе ---
  if to_regclass('public.stage_messages') is not null then
    delete from public.stage_messages;
  end if;
  if to_regclass('public.stage_status_asks') is not null then
    delete from public.stage_status_asks;
  end if;
  if to_regclass('public.object_stage_external_contacts') is not null then
    delete from public.object_stage_external_contacts;
  end if;

  -- --- файлы (строки в БД; бакет storage можно почистить отдельно) ---
  if to_regclass('public.files') is not null then
    delete from public.files;
  end if;

  -- --- история ---
  if to_regclass('public.history') is not null then
    delete from public.history;
  end if;

  -- --- заявки ---
  if to_regclass('public.requests') is not null then
    delete from public.requests;
  end if;

  -- --- этапы объекта ---
  if to_regclass('public.object_stage_steps') is not null then
    delete from public.object_stage_steps;
  end if;
  if to_regclass('public.object_stage_conditions') is not null then
    delete from public.object_stage_conditions;
  end if;
  if to_regclass('public.object_stage_predecessors') is not null then
    delete from public.object_stage_predecessors;
  end if;
  if to_regclass('public.object_stages') is not null then
    update public.object_stages set parent_id = null where parent_id is not null;
    delete from public.object_stages;
  end if;

  -- --- объекты ---
  if to_regclass('public.object_members') is not null then
    delete from public.object_members;
  end if;
  if to_regclass('public.objects') is not null then
    delete from public.objects;
  end if;

  -- сброс номера заявок
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'requests_number_seq' and c.relkind = 'S'
  ) then
    execute 'alter sequence public.requests_number_seq restart with 1';
  end if;
end $$;

-- контроль
select 'objects' as what, count(*)::bigint as n from public.objects
union all select 'object_stages', count(*) from public.object_stages
union all select 'requests', count(*) from public.requests where deleted_at is null
union all select 'history', count(*) from public.history
union all select 'files', count(*) from public.files
union all select 'registry_entries', count(*) from public.registry_entries where deleted_at is null
union all select 'external_contacts', count(*) from public.external_contacts where deleted_at is null
union all select 'request_types', count(*) from public.request_types where deleted_at is null
union all select 'stage_templates', count(*) from public.stage_templates where deleted_at is null
union all select 'profiles', count(*) from public.profiles where deleted_at is null
order by 1;
