create table public.stage_substage_templates (
  id uuid primary key default gen_random_uuid(),
  parent_template_id uuid not null references public.stage_templates(id),
  name text not null check (btrim(name) <> ''),
  description text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index stage_substage_templates_parent_idx
  on public.stage_substage_templates (parent_template_id, created_at, id)
  where deleted_at is null;

alter table public.stage_substage_templates enable row level security;
grant select, insert, update on public.stage_substage_templates to authenticated;

create policy stage_substage_templates_admin on public.stage_substage_templates
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.object_stages
  add column substage_template_id uuid references public.stage_substage_templates(id),
  add constraint object_stages_substage_template_requires_parent
    check (substage_template_id is null or parent_id is not null);

create unique index object_stages_parent_substage_template_idx
  on public.object_stages (parent_id, substage_template_id)
  where substage_template_id is not null;

-- Общий путь для ручных, справочных и восстановленных подэтапов.
create function public.save_object_substage(
  p_parent_id uuid,
  p_name text,
  p_description text default null,
  p_executor_id uuid default null,
  p_duration_days int default null,
  p_confirmer_role text default null,
  p_work_type_id uuid default null,
  p_substage_template_id uuid default null
)
returns uuid language plpgsql set search_path = public as $$
declare
  v_parent public.object_stages;
  v_template public.stage_substage_templates;
  v_previous public.object_stages;
  v_id uuid;
  v_name text;
  v_k int := 0;
  v_code text;
  v_sort int;
begin
  select * into v_parent
  from public.object_stages
  where id = p_parent_id and deleted_at is null
  for update;
  if not found then raise exception 'Родительский этап не найден'; end if;
  if v_parent.parent_id is not null then
    raise exception 'Подэтап не может иметь вложенных подэтапов';
  end if;

  if p_substage_template_id is not null then
    select * into v_template
    from public.stage_substage_templates
    where id = p_substage_template_id and parent_template_id = v_parent.template_id
      and deleted_at is null;
    if not found then raise exception 'Шаблон подэтапа недоступен для этого этапа'; end if;

    select * into v_previous
    from public.object_stages
    where parent_id = v_parent.id and substage_template_id = v_template.id
    for update;
    if found and v_previous.deleted_at is null then return v_previous.id; end if;
  end if;

  v_name := btrim(coalesce(v_previous.name, v_template.name, p_name, ''));
  if v_name = '' then raise exception 'Укажите название подэтапа'; end if;

  select coalesce(max(sort), 0) + 1 into v_sort
  from public.object_stages
  where parent_id = v_parent.id and deleted_at is null;

  if starts_with(v_previous.code, v_parent.code || '.') then
    v_code := v_previous.code;
  end if;
  while v_code is null or exists (
    select 1 from public.object_stages
    where object_id = v_parent.object_id and deleted_at is null and code = v_code
  ) loop
    v_k := v_k + 1;
    v_code := v_parent.code || '.' || v_k::text;
  end loop;

  if v_previous.id is not null then
    update public.object_stages
    set deleted_at = null, code = v_code, sort = v_sort, number = v_parent.number
    where id = v_previous.id
    returning id into v_id;

    perform public.log_history(v_parent.object_id, 'stage', v_id, 'substage_restored',
      format('Восстановлен подэтап «%s» (%s)', v_name, v_code));
  else
    insert into public.object_stages (
      object_id, parent_id, substage_template_id, number, code, name, work_type_id,
      description, duration_days, confirmer_role, executor_id, is_critical, sort
    ) values (
      v_parent.object_id, v_parent.id, p_substage_template_id, v_parent.number, v_code, v_name,
      coalesce(p_work_type_id, v_parent.work_type_id),
      coalesce(v_template.description, p_description), p_duration_days,
      coalesce(p_confirmer_role, v_parent.confirmer_role), p_executor_id, false, v_sort
    ) returning id into v_id;

    perform public.log_history(v_parent.object_id, 'stage', v_id, 'substage_added',
      format('Добавлен подэтап «%s» (%s) к этапу %s', v_name, v_code, v_parent.code));
  end if;
  return v_id;
end $$;

revoke all on function public.save_object_substage(uuid, text, text, uuid, int, text, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.add_object_substage(
  p_parent_id uuid,
  p_name text,
  p_description text default null,
  p_executor_id uuid default null,
  p_duration_days int default null,
  p_confirmer_role text default null,
  p_work_type_id uuid default null
)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Нет прав'; end if;
  return public.save_object_substage(
    p_parent_id, p_name, p_description, p_executor_id,
    p_duration_days, p_confirmer_role, p_work_type_id
  );
end $$;

create function public.add_object_substage_from_template(p_parent_id uuid, p_template_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Нет прав'; end if;
  return public.save_object_substage(p_parent_id, null, p_substage_template_id => p_template_id);
end $$;

revoke all on function public.add_object_substage_from_template(uuid, uuid) from public, anon;
grant execute on function public.add_object_substage_from_template(uuid, uuid) to authenticated;

create function public.copy_default_substages()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_template_id uuid;
begin
  for v_template_id in
    select id from public.stage_substage_templates
    where parent_template_id = new.template_id and deleted_at is null
    order by created_at, id
  loop
    perform public.save_object_substage(new.id, null, p_substage_template_id => v_template_id);
  end loop;
  return new;
end $$;

revoke all on function public.copy_default_substages() from public, anon, authenticated;

-- Дочерние номера назначаются после вставки всех родительских этапов.
create constraint trigger object_stages_copy_default_substages
  after insert on public.object_stages
  deferrable initially deferred
  for each row when (new.parent_id is null and new.template_id is not null)
  execute function public.copy_default_substages();
