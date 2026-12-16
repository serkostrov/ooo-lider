-- Реестр записей: доступ как у офиса — админ / офис / ПТО.
-- Настройки журналов (справочник) по-прежнему только админ.

create or replace function public.can_manage_registry()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin()
    or public.has_role('office')
    or public.has_role('pto');
$$;

comment on function public.can_manage_registry() is
  'Реестр исходящих/входящих: админ, офис-менеджер, ПТО';

grant execute on function public.can_manage_registry() to authenticated;

drop policy if exists registry_entries_select on public.registry_entries;
create policy registry_entries_select on public.registry_entries
  for select to authenticated
  using (
    deleted_at is null
    and (
      (public.is_admin() and (object_id is null or public.can_see_object(object_id)))
      or public.has_role('office')
      or public.has_role('pto')
    )
  );

drop policy if exists registry_entries_insert on public.registry_entries;
create policy registry_entries_insert on public.registry_entries
  for insert to authenticated
  with check (public.can_manage_registry());

drop policy if exists registry_entries_update on public.registry_entries;
create policy registry_entries_update on public.registry_entries
  for update to authenticated
  using (public.can_manage_registry())
  with check (public.can_manage_registry());

create or replace function public.registry_save_entry(
  p_id uuid,
  p_journal_id uuid,
  p_counterparty text,
  p_out_date date,
  p_out_content text,
  p_in_date date,
  p_in_letter_no text,
  p_in_content text,
  p_object_id uuid default null,
  p_extra jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_num int;
  v_code text;
begin
  if not public.can_manage_registry() then
    raise exception 'Нет прав';
  end if;
  if p_journal_id is null then
    raise exception 'Укажите журнал';
  end if;
  select code into v_code from public.registry_journals where id = p_journal_id and deleted_at is null;
  if v_code is null then raise exception 'Журнал не найден'; end if;

  if p_id is not null then
    update public.registry_entries set
      journal_id = p_journal_id,
      channel = v_code,
      counterparty = nullif(trim(p_counterparty), ''),
      out_date = p_out_date,
      out_content = nullif(trim(p_out_content), ''),
      in_date = p_in_date,
      in_letter_no = nullif(trim(p_in_letter_no), ''),
      in_content = nullif(trim(p_in_content), ''),
      object_id = coalesce(p_object_id, object_id),
      extra = coalesce(p_extra, '{}'::jsonb),
      updated_at = now()
    where id = p_id and deleted_at is null
    returning id into v_id;
    if v_id is null then raise exception 'Запись не найдена'; end if;
    return v_id;
  end if;

  v_num := public.registry_next_number(p_journal_id);
  insert into public.registry_entries(
    journal_id, channel, number, object_id, counterparty,
    out_date, out_content, in_date, in_letter_no, in_content, extra, created_by
  ) values (
    p_journal_id, v_code, v_num, p_object_id,
    nullif(trim(p_counterparty), ''),
    p_out_date, nullif(trim(p_out_content), ''),
    p_in_date, nullif(trim(p_in_letter_no), ''),
    nullif(trim(p_in_content), ''),
    coalesce(p_extra, '{}'::jsonb),
    public.current_profile_id()
  )
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.registry_soft_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.can_manage_registry() then
    raise exception 'Нет прав';
  end if;
  update public.registry_entries
  set deleted_at = now(), updated_at = now()
  where id = p_id and deleted_at is null;
end $$;

create or replace function public.registry_accept_with_response(
  p_request_id uuid,
  p_letter_no text,
  p_content text,
  p_date date default null,
  p_extra jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.requests;
  v_jid uuid;
  v_date date := coalesce(p_date, public.msk_today());
  v_need_letter boolean := false;
  v_need_content boolean := false;
begin
  if not public.can_manage_registry() then
    raise exception 'Нет прав';
  end if;

  select * into r from public.requests where id = p_request_id and deleted_at is null;
  if not found then raise exception 'Заявка не найдена'; end if;
  if not public.can_see_object(r.object_id) then raise exception 'Нет прав'; end if;

  if r.status not in ('sent', 'accepted') then
    raise exception 'Ответ принимают из статуса «Отправлена»';
  end if;

  v_jid := public.registry_journal_id_for_request(p_request_id);

  select coalesce(bool_or(f.is_required and f.system_key = 'in_letter_no'), false),
         coalesce(bool_or(f.is_required and f.system_key = 'in_content'), false)
  into v_need_letter, v_need_content
  from public.registry_journal_fields f
  where f.journal_id = v_jid and f.deleted_at is null and f.show_on_accept;

  if v_need_letter and coalesce(trim(p_letter_no), '') = '' then
    raise exception 'Укажите спецномер / № письма';
  end if;
  if v_need_content and coalesce(trim(p_content), '') = '' then
    raise exception 'Укажите текст ответа';
  end if;

  perform public.registry_upsert_on_sent(p_request_id);

  update public.registry_entries set
    in_date = v_date,
    in_letter_no = nullif(trim(p_letter_no), ''),
    in_content = nullif(trim(p_content), ''),
    extra = coalesce(extra, '{}'::jsonb) || coalesce(p_extra, '{}'::jsonb),
    updated_at = now()
  where request_id = p_request_id and deleted_at is null;

  if r.status = 'sent' then
    perform public.request_set_status(p_request_id, 'accepted', null);
  end if;

  perform public.log_history(r.object_id, 'request', r.id, 'registry_in',
    format('Реестр: входящий ответ%s',
      case when nullif(trim(p_letter_no), '') is not null
        then format(' №%s', trim(p_letter_no)) else '' end));
end $$;
