-- Условная видимость полей заявки (вместо хардкода подвидов Технадзора).
-- visible_when: { "field_id": "<uuid select-поля>", "values": ["..."], "required": true|false }
-- null / {} → поле всегда видно; required в правиле — мягкая обязательность, когда поле показано.

alter table public.request_type_fields
  add column if not exists visible_when jsonb;

comment on column public.request_type_fields.visible_when is
  'Показывать поле только если значение другого поля ∈ values. Формат: {"field_id":"uuid","values":["a","b"],"required":true}';

-- Сид правил для Технадзора по текущим подписям (идемпотентно)
do $$
declare
  tid uuid;
  work_id uuid;
  diam_id uuid;
  press_id uuid;
  pick_id uuid;
  pits_id uuid;
  plimit_id uuid;
begin
  select id into tid from public.request_types
  where name = 'Технадзор' and deleted_at is null
  order by sort limit 1;
  if tid is null then return; end if;

  select id into work_id from public.request_type_fields
  where request_type_id = tid and label = 'Виды работ' and deleted_at is null limit 1;
  if work_id is null then return; end if;

  -- убедиться, что Виды работ — select с подвидами
  update public.request_type_fields
  set
    field_type = 'select',
    options = coalesce(
      nullif(options, '[]'::jsonb),
      jsonb_build_array(
        'монтаж трубы в траншеи',
        'частичная засыпка песком+лента',
        'поршнение',
        'продувка',
        'опрессовка'
      )
    ),
    is_required = true,
    filled_by = 'initiator',
    is_active = true
  where id = work_id;

  select id into diam_id from public.request_type_fields
  where request_type_id = tid and label = 'Диаметр трубы + толщина стенки' and deleted_at is null limit 1;
  select id into press_id from public.request_type_fields
  where request_type_id = tid and label = 'Давление' and deleted_at is null limit 1;
  select id into pick_id from public.request_type_fields
  where request_type_id = tid and label = 'Пикеты (от – до)' and deleted_at is null limit 1;
  select id into pits_id from public.request_type_fields
  where request_type_id = tid and label = 'Котлованы' and deleted_at is null limit 1;
  select id into plimit_id from public.request_type_fields
  where request_type_id = tid and label = 'Р ≤ 0,005 МПа (Г1)' and deleted_at is null limit 1;

  if diam_id is not null then
    update public.request_type_fields set visible_when = jsonb_build_object(
      'field_id', work_id,
      'values', jsonb_build_array(
        'монтаж трубы в траншеи', 'поршнение', 'продувка'
      ),
      'required', true
    ), is_required = false
    where id = diam_id;
  end if;

  if press_id is not null then
    update public.request_type_fields set visible_when = jsonb_build_object(
      'field_id', work_id,
      'values', jsonb_build_array(
        'монтаж трубы в траншеи',
        'частичная засыпка песком+лента',
        'поршнение',
        'продувка',
        'опрессовка'
      ),
      'required', true
    ), is_required = false
    where id = press_id;
  end if;

  if pick_id is not null then
    update public.request_type_fields set visible_when = jsonb_build_object(
      'field_id', work_id,
      'values', jsonb_build_array('поршнение', 'продувка', 'опрессовка'),
      'required', true
    ), is_required = false
    where id = pick_id;
  end if;

  if pits_id is not null then
    update public.request_type_fields set visible_when = jsonb_build_object(
      'field_id', work_id,
      'values', jsonb_build_array('опрессовка'),
      'required', true
    ), is_required = false
    where id = pits_id;
  end if;

  if plimit_id is not null then
    update public.request_type_fields set visible_when = jsonb_build_object(
      'field_id', work_id,
      'values', jsonb_build_array('поршнение'),
      'required', true
    ), is_required = false
    where id = plimit_id;
  end if;
end $$;
