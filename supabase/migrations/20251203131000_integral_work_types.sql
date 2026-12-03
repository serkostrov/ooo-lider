-- Интеграл: «Условия / виды работ» → select по Excel (Лаб. Интеграл)
-- просвет стыков / ди / Адгезия / АПНИ → разные поля.

do $$
declare
  tid uuid;
  work_id uuid;
  diam_id uuid;
  joints_id uuid;
  press_id uuid;
  thick_id uuid;
  joints_adh_id uuid;
  pick_id uuid;
  work_opts jsonb := jsonb_build_array(
    'просвет стыков',
    'ди',
    'Адгезия',
    'АПНИ'
  );
begin
  select id into tid from public.request_types
  where name = 'Интеграл' and deleted_at is null
  order by sort limit 1;
  if tid is null then return; end if;

  -- контроллер: тот же label, чтобы бланк lab_integral продолжал читать поле
  if exists (
    select 1 from public.request_type_fields
    where request_type_id = tid and label = 'Условия / виды работ' and deleted_at is null
  ) then
    update public.request_type_fields
    set
      field_type = 'select',
      options = work_opts,
      is_required = true,
      filled_by = 'initiator',
      sort = 40,
      is_active = true,
      visible_when = null,
      default_value = null
    where request_type_id = tid and label = 'Условия / виды работ' and deleted_at is null;
  else
    insert into public.request_type_fields(
      request_type_id, label, field_type, is_required, filled_by, sort, options
    )
    values (tid, 'Условия / виды работ', 'select', true, 'initiator', 40, work_opts);
  end if;

  select id into work_id from public.request_type_fields
  where request_type_id = tid and label = 'Условия / виды работ' and deleted_at is null
  limit 1;

  -- недостающие поля с других подвидов Excel
  if not exists (
    select 1 from public.request_type_fields
    where request_type_id = tid and label = 'Толщина (L)' and deleted_at is null
  ) then
    insert into public.request_type_fields(
      request_type_id, label, field_type, is_required, filled_by, sort
    )
    values (tid, 'Толщина (L)', 'text', false, 'initiator', 55);
  end if;

  if not exists (
    select 1 from public.request_type_fields
    where request_type_id = tid and label = 'Номера стыков' and deleted_at is null
  ) then
    insert into public.request_type_fields(
      request_type_id, label, field_type, is_required, filled_by, sort
    )
    values (tid, 'Номера стыков', 'text', false, 'initiator', 56);
  end if;

  select id into diam_id from public.request_type_fields
  where request_type_id = tid and label = 'Диаметр трубы + толщина стенки' and deleted_at is null
  limit 1;
  select id into joints_id from public.request_type_fields
  where request_type_id = tid and label = 'Количество стыков' and deleted_at is null
  limit 1;
  select id into press_id from public.request_type_fields
  where request_type_id = tid and label = 'Давление' and deleted_at is null
  limit 1;
  select id into thick_id from public.request_type_fields
  where request_type_id = tid and label = 'Толщина (L)' and deleted_at is null
  limit 1;
  select id into joints_adh_id from public.request_type_fields
  where request_type_id = tid and label = 'Номера стыков' and deleted_at is null
  limit 1;
  select id into pick_id from public.request_type_fields
  where request_type_id = tid
    and label in ('Пикеты (от – до)', 'Пикеты (от - до)')
    and deleted_at is null
  limit 1;

  if diam_id is not null then
    update public.request_type_fields set
      sort = 50,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('просвет стыков', 'ди', 'АПНИ'),
        'required', true
      )
    where id = diam_id;
  end if;

  if joints_id is not null then
    update public.request_type_fields set
      sort = 51,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('просвет стыков'),
        'required', true
      )
    where id = joints_id;
  end if;

  if press_id is not null then
    update public.request_type_fields set
      sort = 52,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('просвет стыков', 'АПНИ'),
        'required', true
      )
    where id = press_id;
  end if;

  if thick_id is not null then
    update public.request_type_fields set
      sort = 55,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('ди'),
        'required', true
      )
    where id = thick_id;
  end if;

  if joints_adh_id is not null then
    update public.request_type_fields set
      sort = 56,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('Адгезия'),
        'required', true
      )
    where id = joints_adh_id;
  end if;

  if pick_id is not null then
    update public.request_type_fields set
      sort = 57,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', jsonb_build_array('АПНИ'),
        'required', true
      )
    where id = pick_id;
  end if;
end $$;
