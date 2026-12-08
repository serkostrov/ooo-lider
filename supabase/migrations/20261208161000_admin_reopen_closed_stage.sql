-- Админ/руководитель: править условия/шаги на закрытом этапе и возвращать его в работу.

-- ---------------------------------------------------------------------
-- 1. stage_set_status — из closed только admin + причина
-- ---------------------------------------------------------------------
create or replace function public.stage_set_status(p_stage_id uuid, p_status text, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.object_stages; v_open_required int; v_missing_id int; v_name text; v_old text; v_label text;
        v_me uuid; v_is_admin boolean; v_is_worker boolean; v_is_confirmer boolean;
        v_was_closed boolean;
begin
  select * into s from public.object_stages where id = p_stage_id and deleted_at is null for update;
  if not found then raise exception 'Этап не найден'; end if;
  if not public.can_see_object(s.object_id) then raise exception 'Нет прав'; end if;
  if s.is_excluded then raise exception 'Этап исключён'; end if;
  if not exists (select 1 from public.stage_statuses where code = p_status) then
    raise exception 'Неизвестный статус %', p_status; end if;

  v_me := public.current_profile_id();
  v_is_admin := public.is_admin();
  v_is_worker := v_is_admin
    or coalesce(s.executor_id = v_me, false)
    or coalesce(s.coexecutor_id = v_me, false);
  v_is_confirmer := v_is_admin or coalesce(s.confirmer_id = v_me, false);
  v_was_closed := exists (
    select 1 from public.stage_statuses st where st.code = s.status_code and st.is_closed);

  -- Закрытый → любой другой статус: только админ, с причиной
  if v_was_closed then
    if not v_is_admin then
      raise exception 'Вернуть закрытый этап может только администратор';
    end if;
    if p_status = s.status_code then
      raise exception 'Этап уже закрыт';
    end if;
    if coalesce(trim(p_comment), '') = '' then
      raise exception 'Укажите причину возврата в работу';
    end if;
  elsif p_status = 'closed'
     or (s.status_code = 'on_review' and p_status in ('in_work','not_started')) then
    if not v_is_confirmer then
      raise exception 'Закрыть или вернуть с проверки может только адресат или администратор';
    end if;
  elsif not v_is_worker then
    raise exception 'Статус этапа меняет исполнитель, соисполнитель или администратор';
  end if;

  if p_status in ('on_review','closed') then
    select count(*) into v_open_required from public.object_stage_conditions
    where stage_id = s.id and deleted_at is null and is_required and not is_done;
    if v_open_required > 0 then
      raise exception 'Не отмечены условия закрытия: %', v_open_required; end if;

    if s.requires_id_folder_complete then
      select count(*) into v_missing_id
      from public.object_stage_conditions c
      join public.object_stages st on st.id = c.stage_id
      where st.object_id = s.object_id
        and st.deleted_at is null and not st.is_excluded
        and c.deleted_at is null and c.to_id_folder and not c.is_done;
      if v_missing_id > 0 then
        raise exception 'Папка ИД неполная: не отмечено позиций %', v_missing_id;
      end if;
    end if;
  end if;

  if s.status_code = 'on_review' and p_status in ('in_work','not_started') and coalesce(trim(p_comment),'') = '' then
    raise exception 'Укажите причину возврата'; end if;

  perform set_config('lider.rpc', 'on', true);
  v_old := s.status_code;
  v_label := coalesce(s.code, s.number::text);

  if p_status = 'in_work' and v_old = 'not_started' and s.executor_id is null and v_is_admin then
    update public.object_stages set executor_id = v_me where id = s.id;
    s.executor_id := v_me;
  end if;

  update public.object_stages set
    status_code = p_status,
    start_date  = case when p_status <> 'not_started' and start_date is null then public.msk_today() else start_date end,
    due_date    = case when p_status <> 'not_started' and due_date is null and duration_days is not null
                       then coalesce(start_date, public.msk_today()) + duration_days else due_date end,
    doc_sent_at = case when p_status in ('sent','on_approval') and doc_sent_at is null then public.msk_today() else doc_sent_at end,
    closed_at   = case when p_status = 'closed' then now() else null end,
    closed_by   = case when p_status = 'closed' then v_me else null end,
    return_reason = case
      when v_was_closed and p_status <> 'closed' then p_comment
      when v_old = 'on_review' and p_status in ('in_work','not_started') then p_comment
      when p_status in ('on_review','closed') then null
      else return_reason
    end,
    out_of_order = out_of_order or (v_old = 'not_started' and p_status <> 'not_started' and exists (
      select 1 from public.object_stage_predecessors pr join public.object_stages ps on ps.id = pr.predecessor_id
      where pr.stage_id = s.id and ps.status_code <> 'closed' and not ps.is_excluded and ps.deleted_at is null))
  where id = s.id;

  select name into v_name from public.stage_statuses where code = p_status;
  perform public.log_history(s.object_id, 'stage', s.id, 'status_changed',
    format('Этап %s «%s»: %s%s', v_label, s.name, v_name,
           case when p_comment is not null and p_comment <> '' then ' — ' || p_comment else '' end),
    jsonb_build_object('from', v_old, 'to', p_status));
end $$;

grant execute on function public.stage_set_status(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. stage_condition_set — админ может на закрытом
-- ---------------------------------------------------------------------
create or replace function public.stage_condition_set(p_condition_id uuid, p_done boolean, p_value text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c record;
        v_me uuid; v_is_admin boolean;
begin
  select oc.*, s.object_id, s.executor_id, s.coexecutor_id, s.is_excluded,
         st.is_closed,
         coalesce(s.code, s.number::text) as stage_label, s.name as stage_name into c
  from public.object_stage_conditions oc
  join public.object_stages s on s.id = oc.stage_id
  join public.stage_statuses st on st.code = s.status_code
  where oc.id = p_condition_id;
  if not found then raise exception 'Условие не найдено'; end if;
  if not public.can_see_object(c.object_id) then raise exception 'Нет прав'; end if;
  if c.is_excluded then raise exception 'Этап исключён'; end if;

  v_me := public.current_profile_id();
  v_is_admin := public.is_admin();
  if c.is_closed and not v_is_admin then
    raise exception 'Этап закрыт или исключён';
  end if;
  if not v_is_admin
     and c.executor_id is distinct from v_me
     and c.coexecutor_id is distinct from v_me then
    raise exception 'Условия отмечает исполнитель или соисполнитель';
  end if;

  if p_done and c.kind = 'file' and not exists (
      select 1 from public.files f where f.entity_type = 'stage_condition' and f.entity_id = c.id and f.deleted_at is null) then
    raise exception 'Сначала прикрепите файл'; end if;
  if p_done and c.kind = 'field' and coalesce(trim(p_value), '') = '' then
    raise exception 'Заполните значение'; end if;

  update public.object_stage_conditions set
    is_done = p_done, value_text = coalesce(p_value, value_text),
    done_by = case when p_done then v_me end,
    done_at = case when p_done then now() end
  where id = p_condition_id;

  perform public.log_history(c.object_id, 'stage', c.stage_id, 'condition_set',
    format('Этап %s: условие «%s» — %s', c.stage_label, c.title, case when p_done then 'выполнено' else 'снята отметка' end));
end $$;

grant execute on function public.stage_condition_set(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. stage_step_complete — админ может на закрытом
-- ---------------------------------------------------------------------
create or replace function public.stage_step_complete(p_step_id uuid, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare st record; v_next uuid; v_me uuid; v_is_admin boolean;
begin
  select ss.*, s.object_id, s.is_excluded, stt.is_closed,
         coalesce(s.code, s.number::text) as stage_label into st
  from public.object_stage_steps ss
  join public.object_stages s on s.id = ss.stage_id
  join public.stage_statuses stt on stt.code = s.status_code
  where ss.id = p_step_id;
  if not found then raise exception 'Шаг не найден'; end if;
  if not public.can_see_object(st.object_id) then raise exception 'Нет прав'; end if;
  if st.is_excluded then raise exception 'Этап исключён'; end if;

  v_me := public.current_profile_id();
  v_is_admin := public.is_admin();
  if st.is_closed and not v_is_admin then
    raise exception 'Этап закрыт или исключён';
  end if;
  if st.state <> 'current' then raise exception 'Можно завершить только текущий шаг'; end if;

  if not v_is_admin and not public.has_role(st.role_code) then
    raise exception 'Этот шаг выполняет роль «%»', st.role_code;
  end if;

  update public.object_stage_steps set state = 'done', done_by = v_me,
         done_at = now(), comment = p_comment where id = p_step_id;
  select id into v_next from public.object_stage_steps
  where stage_id = st.stage_id and step_no > st.step_no order by step_no limit 1;
  if v_next is not null then
    update public.object_stage_steps set state = 'current' where id = v_next;
  end if;

  perform public.log_history(st.object_id, 'stage', st.stage_id, 'step_done',
    format('Этап %s: шаг %s «%s» выполнен', st.stage_label, st.step_no, st.action));
end $$;

grant execute on function public.stage_step_complete(uuid, text) to authenticated;
