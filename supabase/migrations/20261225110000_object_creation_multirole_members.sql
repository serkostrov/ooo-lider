-- Учитываем все роли участника при создании объекта и автоподстановке исполнителя этапа.
create or replace function public.create_object(p_object jsonb, p_member_ids uuid[], p_template_ids uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_role record;
begin
  if not public.is_admin() then raise exception 'Нет прав'; end if;

  for v_role in
    select code, name
    from public.roles
    where required_on_object_create
    order by sort, name
  loop
    if not exists (
      select 1
      from public.profiles p
      where p.id = any(coalesce(p_member_ids, '{}'))
        and p.deleted_at is null and p.is_active
        and (
          p.role_code = v_role.code
          or exists (
            select 1 from public.profile_roles pr
            where pr.profile_id = p.id and pr.role_code = v_role.code
          )
        )
    ) then
      raise exception 'Назначьте хотя бы одного участника с ролью «%»', v_role.name;
    end if;
  end loop;

  insert into public.objects(
    name, address, customer_id, object_type, contract_start, contract_end,
    responsible_id, status, notes, created_by,
    curator_contact_id, technadzor_contact_id, technadzor_ehz_contact_id,
    project_number, utn_number, utn_date, actual_work_start
  )
  values (
    p_object->>'name',
    p_object->>'address',
    nullif(p_object->>'customer_id','')::uuid,
    coalesce(p_object->>'object_type','uks'),
    nullif(p_object->>'contract_start','')::date,
    nullif(p_object->>'contract_end','')::date,
    nullif(p_object->>'responsible_id','')::uuid,
    coalesce(p_object->>'status','in_work'),
    p_object->>'notes',
    public.current_profile_id(),
    nullif(p_object->>'curator_contact_id','')::uuid,
    nullif(p_object->>'technadzor_contact_id','')::uuid,
    nullif(p_object->>'technadzor_ehz_contact_id','')::uuid,
    nullif(trim(coalesce(p_object->>'project_number','')), ''),
    nullif(trim(coalesce(p_object->>'utn_number','')), ''),
    nullif(p_object->>'utn_date','')::date,
    nullif(p_object->>'actual_work_start','')::date
  )
  returning id into v_id;

  insert into public.object_members(object_id, profile_id)
  select v_id, unnest(coalesce(p_member_ids, '{}')) on conflict do nothing;

  perform public.log_history(v_id, 'object', v_id, 'created', 'Объект создан', p_object);
  perform public.add_object_stages(v_id, coalesce(p_template_ids, '{}'));
  return v_id;
end $$;

create or replace function public.add_object_stages(p_object_id uuid, p_template_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare
  v_tid uuid;
  t record;
  v_stage uuid;
  v_count int := 0;
  v_first int;
  v_next int;
  v_sort int;
  v_code text;
  v_tpl_code text;
  v_new_ids uuid[] := '{}';
  v_pred uuid;
begin
  if not public.is_admin() then raise exception 'Нет прав'; end if;

  select coalesce(max(number), 0) into v_next
  from public.object_stages
  where object_id = p_object_id and deleted_at is null and parent_id is null;

  select coalesce(max(sort), 0) into v_sort
  from public.object_stages
  where object_id = p_object_id and deleted_at is null and parent_id is null;

  foreach v_tid in array coalesce(p_template_ids, '{}')
  loop
    select * into t from public.stage_templates
    where id = v_tid and deleted_at is null;
    if not found then continue; end if;

    -- Номер из шаблона (в т.ч. 1.1), если ещё не занят на объекте.
    v_tpl_code := nullif(trim(both from t.number::text), '');
    if v_tpl_code is not null
       and not exists (
         select 1 from public.object_stages
         where object_id = p_object_id and deleted_at is null and code = v_tpl_code
       )
    then
      v_code := v_tpl_code;
      if v_tpl_code ~ '^[0-9]+$' then
        v_next := greatest(v_next, v_tpl_code::int);
      end if;
    else
      loop
        v_next := v_next + 1;
        v_code := v_next::text;
        exit when not exists (
          select 1 from public.object_stages
          where object_id = p_object_id and deleted_at is null and code = v_code
        );
      end loop;
    end if;

    v_sort := v_sort + 1;

    insert into public.object_stages(
      object_id, template_id, number, code, name, work_type_id, description,
      duration_days, confirmer_role, outgoing_doc, expected_doc, response_days, remind_days,
      is_critical, requires_id_folder_complete, sort, parent_id
    )
    values (
      p_object_id, t.id,
      case when v_code ~ '^[0-9]+$' then v_code::int else v_next + 1 end,
      v_code, t.name, t.work_type_id, t.description, t.duration_days,
      t.confirmer_role, t.outgoing_doc, t.expected_doc, t.response_days, t.remind_days,
      t.is_critical, coalesce(t.requires_id_folder_complete, false), v_sort, null
    )
    returning id into v_stage;

    if v_code ~ '^[0-9]+$' then
      v_next := greatest(v_next, v_code::int);
    else
      v_next := v_next + 1;
    end if;

    v_new_ids := array_append(v_new_ids, v_stage);

    insert into public.object_stage_conditions(stage_id, title, kind, is_required, to_id_folder, document_id, sort)
    select v_stage, c.title, c.kind, c.is_required, c.to_id_folder, c.document_id, c.sort
    from public.stage_template_conditions c where c.template_id = t.id and c.deleted_at is null;

    select min(step_no) into v_first from public.stage_template_steps
    where template_id = t.id and deleted_at is null;
    insert into public.object_stage_steps(stage_id, step_no, role_code, action, action_kind, duration_days, state)
    select v_stage, st.step_no, st.role_code, st.action, st.action_kind, st.duration_days,
           case when st.step_no = v_first then 'current' else 'pending' end
    from public.stage_template_steps st where st.template_id = t.id and st.deleted_at is null;

    update public.object_stages s set executor_id = (
      select m.profile_id
      from public.object_members m
      join public.profiles p on p.id = m.profile_id
      where m.object_id = p_object_id
        and p.deleted_at is null and p.is_active
        and (
          p.role_code = t.executor_role
          or exists (
            select 1 from public.profile_roles pr
            where pr.profile_id = p.id and pr.role_code = t.executor_role
          )
        )
      order by m.created_at, m.profile_id
      limit 1
    )
    where s.id = v_stage and t.executor_role is not null;

    v_count := v_count + 1;
  end loop;

  foreach v_stage in array v_new_ids
  loop
    for t in
      select tp.predecessor_id
      from public.object_stages s
      join public.stage_template_predecessors tp on tp.template_id = s.template_id
      where s.id = v_stage
    loop
      select sp.id into v_pred
      from public.object_stages sp
      where sp.object_id = p_object_id
        and sp.template_id = t.predecessor_id
        and sp.deleted_at is null
        and sp.parent_id is null
        and sp.id <> v_stage
      order by sp.sort desc, sp.created_at desc
      limit 1;
      if v_pred is not null then
        insert into public.object_stage_predecessors(stage_id, predecessor_id)
        values (v_stage, v_pred)
        on conflict do nothing;
      end if;
    end loop;
  end loop;

  if v_count > 0 then
    perform public.log_history(p_object_id, 'object', p_object_id, 'stages_added',
      format('Добавлено этапов: %s', v_count), jsonb_build_object('template_ids', p_template_ids));
  end if;
  return v_count;
end $$;
