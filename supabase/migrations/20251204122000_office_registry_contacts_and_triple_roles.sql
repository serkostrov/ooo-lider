-- 1) Мультироль: сметчик+снабжение или сметчик+снабжение+прораб.
-- 2) Офис-менеджер: реестр (записи) и внешние контакты.

create or replace function public.set_profile_roles(p_profile_id uuid, p_roles text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roles text[];
  v_primary text;
  v_ok boolean;
begin
  if not public.is_admin() then
    raise exception 'Нет прав';
  end if;
  if p_profile_id is null then
    raise exception 'Не указан сотрудник';
  end if;

  select array_agg(distinct r order by r)
  into v_roles
  from unnest(coalesce(p_roles, '{}'::text[])) r
  where nullif(trim(r), '') is not null;

  if v_roles is null or cardinality(v_roles) = 0 then
    raise exception 'Укажите хотя бы одну роль';
  end if;

  if exists (
    select 1 from unnest(v_roles) x(code)
    where not exists (select 1 from public.roles r where r.code = x.code)
  ) then
    raise exception 'Неизвестная роль';
  end if;

  v_ok :=
    cardinality(v_roles) = 1
    or (
      cardinality(v_roles) = 2
      and 'estimator' = any(v_roles)
      and 'supply' = any(v_roles)
    )
    or (
      cardinality(v_roles) = 3
      and 'estimator' = any(v_roles)
      and 'supply' = any(v_roles)
      and 'foreman' = any(v_roles)
    );

  if not v_ok then
    raise exception 'Несколько ролей: только сметчик+снабжение или сметчик+снабжение+прораб';
  end if;

  select r.code into v_primary
  from public.roles r
  where r.code = any(v_roles)
  order by
    case when r.is_admin then 0 else 1 end,
    r.sort,
    r.code
  limit 1;

  delete from public.profile_roles where profile_id = p_profile_id;
  insert into public.profile_roles(profile_id, role_code)
  select p_profile_id, x.code from unnest(v_roles) x(code);

  update public.profiles
  set role_code = v_primary, updated_at = now()
  where id = p_profile_id;
end $$;

-- --- Реестр: офис видит и правит записи (настройки журналов — по-прежнему админ) ---
drop policy if exists registry_entries_select on public.registry_entries;
create policy registry_entries_select on public.registry_entries
  for select to authenticated
  using (
    deleted_at is null
    and (
      (public.is_admin() and (object_id is null or public.can_see_object(object_id)))
      or public.has_role('office')
    )
  );

drop policy if exists registry_entries_insert on public.registry_entries;
create policy registry_entries_insert on public.registry_entries
  for insert to authenticated
  with check (public.is_admin() or public.has_role('office'));

drop policy if exists registry_entries_update on public.registry_entries;
create policy registry_entries_update on public.registry_entries
  for update to authenticated
  using (public.is_admin() or public.has_role('office'))
  with check (public.is_admin() or public.has_role('office'));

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
  if not (public.is_admin() or public.has_role('office')) then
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
  if not (public.is_admin() or public.has_role('office')) then
    raise exception 'Нет прав';
  end if;
  update public.registry_entries
  set deleted_at = now(), updated_at = now()
  where id = p_id and deleted_at is null;
end $$;

-- --- Внешние контакты: офис может править справочник ---
drop policy if exists external_contacts_adm on public.external_contacts;
create policy external_contacts_adm on public.external_contacts
  for all to authenticated
  using (public.is_admin() or public.has_role('office'))
  with check (public.is_admin() or public.has_role('office'));
