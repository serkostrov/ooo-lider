-- 'initiator' сохраняет общие поля прораба и ПТО. Остальные владельцы — роли справочника.
alter table public.request_type_fields
  drop constraint request_type_fields_filled_by_check,
  add column filled_by_role_code text generated always as (nullif(filled_by, 'initiator')) stored
    references public.roles(code);

create or replace function public.request_save_scenario_step(
  p_step_id uuid,
  p_role text,
  p_status text,
  p_field_ids uuid[]
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_type_id uuid;
  v_owner text := case when p_role in ('foreman', 'pto') then 'initiator' else p_role end;
  v_field_ids uuid[] := coalesce(p_field_ids, '{}'::uuid[]);
begin
  if not public.is_admin() then raise exception 'Нет прав'; end if;

  select request_type_id into v_type_id
  from public.request_type_scenario_steps where id = p_step_id and deleted_at is null
  for update;
  if not found then raise exception 'Шаг заявки не найден'; end if;

  if exists (
    select 1 from unnest(v_field_ids) chosen(field_id)
    where not exists (
      select 1 from public.request_type_fields f
      where f.id = chosen.field_id and f.request_type_id = v_type_id
        and f.is_active and f.deleted_at is null and f.filled_by = v_owner
        and (v_owner not in ('initiator', 'office') or p_status in ('ready', 'sent'))
    )
  ) then
    raise exception 'Выберите активные поля роли для этого шага';
  end if;

  update public.request_type_scenario_steps
  set role_code = p_role, to_status = p_status
  where id = p_step_id and (role_code, to_status) is distinct from (p_role, p_status);

  delete from public.request_type_scenario_step_fields
  where step_id = p_step_id and not (field_id = any(v_field_ids));

  insert into public.request_type_scenario_step_fields(step_id, field_id)
  select p_step_id, field_id from unnest(v_field_ids) chosen(field_id)
  on conflict do nothing;
end;
$$;

revoke all on function public.request_save_scenario_step(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.request_save_scenario_step(uuid, text, text, uuid[]) to authenticated;

create or replace function public.request_save_values(p_request_id uuid, p_values jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  r public.requests;
  f public.request_type_fields;
  v jsonb;
  v_step_role text;
  v_admin boolean := public.is_admin();
begin
  select * into r from public.requests where id = p_request_id and deleted_at is null for update;
  if not found then raise exception 'Заявка не найдена'; end if;
  if not public.can_see_request(r.id) or not public.can_see_object(r.object_id) then
    raise exception 'Нет прав';
  end if;

  select s.role_code into v_step_role
  from public.request_type_scenario_steps s
  where s.request_type_id = r.request_type_id
    and s.deleted_at is null
    and s.to_status = case r.status
      when 'new' then 'ready'
      when 'rework' then 'ready'
      when 'ready' then 'sent'
      when 'sent' then 'accepted'
      when 'accepted' then 'done'
    end
  order by s.step_no
  limit 1;

  for v in select * from jsonb_array_elements(coalesce(p_values, '[]'::jsonb)) loop
    select * into f
    from public.request_type_fields
    where id = (v->>'field_id')::uuid and request_type_id = r.request_type_id
      and is_active and deleted_at is null;
    if not found then raise exception 'Поле не относится к активным полям заявки'; end if;

    if not (case f.filled_by
      when 'initiator' then r.status in ('new', 'rework')
        and (v_admin or public.has_role('foreman') or public.has_role('pto'))
      when 'office' then r.status = 'ready' and (v_admin or public.has_role('office'))
      else f.filled_by is not distinct from v_step_role
        and (v_admin or public.has_role(f.filled_by))
    end) then
      raise exception 'Поле «%» недоступно для редактирования на этом шаге', f.label;
    end if;

    insert into public.request_field_values(request_id, field_id, label, field_type, value, updated_by)
    values (r.id, f.id, f.label, f.field_type, v->'value', public.current_profile_id())
    on conflict (request_id, field_id) do update
      set value = excluded.value, label = excluded.label, field_type = excluded.field_type,
          updated_at = now(), updated_by = excluded.updated_by;
  end loop;
end;
$$;

CREATE OR REPLACE FUNCTION public.request_set_status(p_request_id uuid, p_status text, p_comment text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.requests;
        v_order text[] := array['new','ready','sent','accepted','done'];
        v_from int; v_to int;
        v_names jsonb := '{"new":"Новая","ready":"Готова к отправке","sent":"Отправлена","accepted":"Принята заказчиком","done":"Исполнена","rework":"Требует доработки"}';
        v_name text;
        v_step public.request_type_scenario_steps;
        v_missing_labels text;
        v_is_admin boolean;
        v_to_rework boolean := false;
        v_from_rework boolean := false;
        v_linear_forward boolean := false;
        v_linear_back boolean := false;
begin
  select * into r from public.requests where id = p_request_id and deleted_at is null for update;
  if not found then raise exception 'Заявка не найдена'; end if;
  if not public.can_see_request(r.id) or not public.can_see_object(r.object_id) then
    raise exception 'Нет прав';
  end if;

  if p_status = r.status then return; end if;

  if p_status not in ('new','ready','sent','accepted','done','rework') then
    raise exception 'Неизвестный статус %', p_status;
  end if;
  if r.status not in ('new','ready','sent','accepted','done','rework') then
    raise exception 'Текущий статус % отсутствует в справочнике', r.status;
  end if;

  v_from := array_position(v_order, r.status);
  v_to   := array_position(v_order, p_status);

  v_to_rework := (p_status = 'rework');
  v_from_rework := (r.status = 'rework');
  v_linear_forward := (v_from is not null and v_to is not null and v_to = v_from + 1);
  v_linear_back := (v_from is not null and v_to is not null and v_to < v_from);

  if v_to_rework then
    if r.status not in ('ready','sent','accepted') then
      raise exception 'На доработку можно вернуть только из «Готова», «Отправлена» или «Принята»';
    end if;
    if coalesce(trim(p_comment), '') = '' then
      raise exception 'Укажите причину доработки';
    end if;
  elsif v_from_rework then
    if p_status <> 'ready' then
      raise exception 'Из «Требует доработки» заявка возвращается только в «Готова к отправке»';
    end if;
  elsif v_linear_forward then
    null;
  elsif v_linear_back then
    if p_status = 'new' then
      raise exception 'Вернуть в «Новая» нельзя — отправьте заявку на доработку';
    end if;
    if coalesce(trim(p_comment), '') = '' then
      raise exception 'Укажите причину возврата';
    end if;
  else
    raise exception 'Недопустимый переход статуса';
  end if;

  v_is_admin := public.is_admin();
  if v_to_rework then
    if not v_is_admin and not public.has_role('office') then
      raise exception 'На доработку отправляет офис-менеджер';
    end if;
  elsif v_linear_back then
    if not v_is_admin and not public.has_role('office') then
      raise exception 'Нет прав на возврат статуса';
    end if;
  elsif v_linear_forward or v_from_rework then
    select s.* into v_step
    from public.request_type_scenario_steps s
    where s.request_type_id = r.request_type_id
      and s.to_status = p_status
      and s.deleted_at is null
    order by s.step_no
    limit 1;

    if not v_is_admin then
      if v_step.id is not null then
        if not public.role_matches_scenario(null, v_step.role_code) then
          raise exception 'Этот шаг выполняет роль «%»', v_step.role_code;
        end if;
      elsif p_status = 'ready' then
        if not (public.has_role('foreman') or public.has_role('pto')) then
          raise exception 'В «Готова к отправке» переводит прораб или ПТО';
        end if;
      elsif not public.has_role('office') then
        raise exception 'Этот переход выполняет офис-менеджер';
      end if;
    end if;

    select string_agg(f.label, ', ' order by f.sort, f.id) into v_missing_labels
    from public.request_type_fields f
    left join public.request_field_values fv on fv.request_id = r.id and fv.field_id = f.id
    left join public.request_field_values controller
      on controller.request_id = r.id and controller.field_id::text = btrim(f.visible_when->>'field_id')
    where f.request_type_id = r.request_type_id and f.is_active and f.deleted_at is null
      and case
        when nullif(btrim(f.visible_when->>'field_id'), '') is not null
          and case when jsonb_typeof(f.visible_when->'values') = 'array'
            then jsonb_array_length(f.visible_when->'values') > 0 else false end
        then jsonb_typeof(controller.value) in ('string', 'number', 'boolean')
          and nullif(btrim(controller.value #>> '{}'), '') is not null
          and (f.visible_when->'values') ? btrim(controller.value #>> '{}')
        else true
      end
      and (
        (
          (f.filled_by in ('initiator', 'office') or f.filled_by = v_step.role_code)
          and exists (
            select 1 from public.request_type_scenario_step_fields sf
            where sf.step_id = v_step.id and sf.field_id = f.id
          )
        )
        or (
          (f.is_required or f.visible_when->'required' = 'true'::jsonb)
          and case f.filled_by
            when 'initiator' then p_status in ('ready', 'sent')
            when 'office' then p_status = 'sent'
            else f.filled_by = v_step.role_code
          end
        )
      )
      and case when f.field_type = 'file' then not exists (
        select 1 from public.files fl
        where fl.entity_type = 'request_field' and fl.entity_id = r.id and fl.deleted_at is null
      ) else fv.value is null or fv.value in ('null'::jsonb, '""'::jsonb) end;

    if v_missing_labels is not null then
      raise exception 'Заполните обязательные поля: %', v_missing_labels;
    end if;
  end if;

  perform set_config('lider.rpc', 'on', true);
  update public.requests set
    status      = p_status,
    office_id   = case
      when p_status = 'ready' and office_id is null and not v_from_rework
        then public.current_profile_id()
      else office_id
    end,
    sent_at     = case
      when p_status = 'sent' then now()
      when v_to_rework or (v_to is not null and v_to < 3) or v_from_rework then null
      else sent_at
    end,
    accepted_at = case
      when p_status = 'accepted' then now()
      when v_to_rework or (v_to is not null and v_to < 4) or v_from_rework then null
      else accepted_at
    end,
    done_at     = case when p_status = 'done' then now() else null end,
    done_by     = case when p_status = 'done' then public.current_profile_id() else null end,
    result_text = case when p_status = 'done' and p_comment is not null then p_comment else result_text end,
    seen_at     = case when p_status in ('new','rework') then null else coalesce(seen_at, now()) end
  where id = r.id;

  if p_comment is not null and p_comment <> '' then
    insert into public.request_comments(request_id, author_id, text)
    values (r.id, public.current_profile_id(), p_comment);
  end if;

  select coalesce((select s.name from public.request_statuses s where s.code = p_status), v_names->>p_status) into v_name;
  perform public.log_history(r.object_id, 'request', r.id, 'status_changed',
    format('Заявка №%s «%s»: %s', r.number, r.type_name, v_name),
    jsonb_build_object('from', r.status, 'to', p_status));
end $function$;
