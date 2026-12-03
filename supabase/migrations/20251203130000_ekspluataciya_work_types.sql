-- Эксплуатация: select «Виды работ» по Excel
-- (поршнение / продувка / опрессовка / сдача сооружений → диаметр, давление, пикеты).

do $$
declare
  tid uuid;
  work_id uuid;
  diam_id uuid;
  press_id uuid;
  pick_id uuid;
  work_opts jsonb := jsonb_build_array(
    'поршнение',
    'продувка',
    'опрессовка',
    'сдача сооружений'
  );
begin
  select id into tid from public.request_types
  where name = 'Эксплуатация' and deleted_at is null
  order by sort limit 1;
  if tid is null then return; end if;

  if exists (
    select 1 from public.request_type_fields
    where request_type_id = tid and label = 'Виды работ' and deleted_at is null
  ) then
    update public.request_type_fields
    set
      field_type = 'select',
      options = work_opts,
      is_required = true,
      filled_by = 'initiator',
      sort = 40,
      is_active = true,
      visible_when = null
    where request_type_id = tid and label = 'Виды работ' and deleted_at is null;
  else
    insert into public.request_type_fields(
      request_type_id, label, field_type, is_required, filled_by, sort, options
    )
    values (tid, 'Виды работ', 'select', true, 'initiator', 40, work_opts);
  end if;

  select id into work_id from public.request_type_fields
  where request_type_id = tid and label = 'Виды работ' and deleted_at is null limit 1;

  select id into diam_id from public.request_type_fields
  where request_type_id = tid and label = 'Диаметр трубы + толщина стенки' and deleted_at is null limit 1;
  select id into press_id from public.request_type_fields
  where request_type_id = tid and label = 'Давление' and deleted_at is null limit 1;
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
        'values', work_opts,
        'required', true
      )
    where id = diam_id;
  end if;

  if press_id is not null then
    update public.request_type_fields set
      sort = 60,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', work_opts,
        'required', true
      )
    where id = press_id;
  end if;

  if pick_id is not null then
    update public.request_type_fields set
      sort = 70,
      is_required = false,
      filled_by = 'initiator',
      is_active = true,
      visible_when = jsonb_build_object(
        'field_id', work_id,
        'values', work_opts,
        'required', true
      )
    where id = pick_id;
  end if;
end $$;
