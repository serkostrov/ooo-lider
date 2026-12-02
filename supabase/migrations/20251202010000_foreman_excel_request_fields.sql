-- Поля заявок по «данные для заявок.xlsx» (стол прораба).
-- Идемпотентно: upsert по (request_type_id, label) среди неудалённых.

create or replace function pg_temp.ensure_request_field(
  p_type_names text[],
  p_label text,
  p_field_type text,
  p_is_required boolean,
  p_filled_by text,
  p_sort int,
  p_options jsonb default '[]'::jsonb,
  p_default_value jsonb default null
) returns void
language plpgsql
as $$
declare
  tid uuid;
  tname text;
begin
  foreach tname in array p_type_names loop
    select id into tid
    from public.request_types
    where deleted_at is null and name = tname
    order by sort
    limit 1;
    if tid is null then
      continue;
    end if;

    if exists (
      select 1 from public.request_type_fields
      where request_type_id = tid and label = p_label and deleted_at is null
    ) then
      update public.request_type_fields
      set
        field_type = p_field_type,
        is_required = p_is_required,
        filled_by = p_filled_by,
        sort = p_sort,
        options = coalesce(p_options, '[]'::jsonb),
        default_value = case
          when p_default_value is null then default_value
          else p_default_value
        end,
        is_active = true
      where request_type_id = tid and label = p_label and deleted_at is null;
    else
      insert into public.request_type_fields(
        request_type_id, label, field_type, is_required, filled_by, sort, options, default_value
      )
      values (
        tid, p_label, p_field_type, p_is_required, p_filled_by, p_sort,
        coalesce(p_options, '[]'::jsonb), p_default_value
      );
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Технадзор: «Виды работ» → select + параметры по Excel
-- ---------------------------------------------------------------------------
do $$
declare
  tid uuid;
  work_opts jsonb := jsonb_build_array(
    'монтаж трубы в траншеи',
    'частичная засыпка песком+лента',
    'поршнение',
    'продувка',
    'опрессовка'
  );
begin
  select id into tid from public.request_types
  where name = 'Технадзор' and deleted_at is null
  order by sort limit 1;
  if tid is null then return; end if;

  -- Время → time
  update public.request_type_fields
  set field_type = 'time', filled_by = 'initiator', is_required = true, sort = 5, is_active = true
  where request_type_id = tid and label = 'Время вызова' and deleted_at is null;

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
      sort = 6,
      is_active = true
    where request_type_id = tid and label = 'Виды работ' and deleted_at is null;
  else
    insert into public.request_type_fields(
      request_type_id, label, field_type, is_required, filled_by, sort, options
    )
    values (tid, 'Виды работ', 'select', true, 'initiator', 6, work_opts);
  end if;
end $$;

-- Параметры технадзора (не глобально обязательные: зависят от подвида в UI)
select pg_temp.ensure_request_field(
  array['Технадзор'],
  'Диаметр трубы + толщина стенки', 'text', false, 'initiator', 10
);
select pg_temp.ensure_request_field(
  array['Технадзор'],
  'Давление', 'text', false, 'initiator', 11
);
select pg_temp.ensure_request_field(
  array['Технадзор'],
  'Котлованы', 'text', false, 'initiator', 12
);
select pg_temp.ensure_request_field(
  array['Технадзор'],
  'Р ≤ 0,005 МПа (Г1)', 'checkbox', false, 'initiator', 13
);

-- Пикеты: тип picket_range, не hard-required (нужны не для всех подвидов)
update public.request_type_fields f
set field_type = 'picket_range', is_required = false, filled_by = 'initiator', sort = 9, is_active = true
from public.request_types t
where f.request_type_id = t.id
  and t.name = 'Технадзор'
  and t.deleted_at is null
  and f.deleted_at is null
  and f.label = 'Пикеты (от – до)';

-- ---------------------------------------------------------------------------
-- Лаборатории / АНПИ / ДИ / АПНИ-синоним: диаметр, стыки, давление
-- (в БД вид «АНПИ»; в Excel заказчика — «АПНИ»)
-- ---------------------------------------------------------------------------
select pg_temp.ensure_request_field(
  array['Лаборатория МГ', 'Интеграл', 'АНПИ', 'ДИ'],
  'Диаметр трубы + толщина стенки', 'text', false, 'initiator', 10
);
select pg_temp.ensure_request_field(
  array['Лаборатория МГ', 'Интеграл', 'АНПИ', 'ДИ'],
  'Давление', 'text', false, 'initiator', 11
);
select pg_temp.ensure_request_field(
  array['Лаборатория МГ', 'Интеграл', 'АНПИ', 'ДИ'],
  'Количество стыков', 'number', false, 'initiator', 3
);

-- ДИ: толщина (L)
select pg_temp.ensure_request_field(
  array['ДИ'],
  'Толщина (L)', 'text', false, 'initiator', 12
);

-- АНПИ: пикеты + давление уже выше; пикеты в picket_range
update public.request_type_fields f
set field_type = 'picket_range', is_required = false, filled_by = 'initiator', is_active = true
from public.request_types t
where f.request_type_id = t.id
  and t.name in ('АНПИ', 'Интеграл', 'Лаборатория МГ', 'ДИ', 'ЭПИД', 'Эксплуатация', 'Адгезия')
  and t.deleted_at is null
  and f.deleted_at is null
  and f.label = 'Пикеты (от – до)'
  and f.field_type <> 'picket_range';

-- ---------------------------------------------------------------------------
-- Адгезия: номера стыков
-- ---------------------------------------------------------------------------
select pg_temp.ensure_request_field(
  array['Адгезия'],
  'Номера стыков', 'text', true, 'initiator', 12
);

-- ---------------------------------------------------------------------------
-- Геотрест: диаметр (+ длина уже есть как «Длина, м»)
-- ---------------------------------------------------------------------------
select pg_temp.ensure_request_field(
  array['Геотрест'],
  'Диаметр', 'text', false, 'initiator', 10
);

-- ---------------------------------------------------------------------------
-- ЭПИД / Эксплуатация
-- ---------------------------------------------------------------------------
select pg_temp.ensure_request_field(
  array['ЭПИД', 'Эксплуатация'],
  'Диаметр трубы + толщина стенки', 'text', false, 'initiator', 10
);
select pg_temp.ensure_request_field(
  array['ЭПИД', 'Эксплуатация'],
  'Давление', 'text', false, 'initiator', 11
);

-- ---------------------------------------------------------------------------
-- Заказ снабжение: диаметр необязателен
-- ---------------------------------------------------------------------------
select pg_temp.ensure_request_field(
  array['Заказ снабжение'],
  'Диаметр', 'text', false, 'initiator', 4
);
select pg_temp.ensure_request_field(
  array['Заказ снабжение'],
  'Примечание', 'textarea', false, 'initiator', 5
);

-- ---------------------------------------------------------------------------
-- Представители из Excel (справочник)
-- ---------------------------------------------------------------------------
insert into public.representatives(name, sort)
select v.name, v.sort
from (values
  ('Россети', 1),
  ('Теплосеть', 2),
  ('Водоканал', 3),
  ('МГТС', 4),
  ('Москоллектор', 5)
) as v(name, sort)
where not exists (
  select 1 from public.representatives r
  where r.deleted_at is null
    and lower(trim(r.name)) = lower(trim(v.name))
);

-- Теплосети (старое имя) — не дублируем, если уже есть Теплосеть
update public.representatives
set name = 'Теплосеть'
where deleted_at is null
  and lower(trim(name)) in ('теплосети', 'теплосеть')
  and name <> 'Теплосеть'
  and not exists (
    select 1 from public.representatives x
    where x.deleted_at is null and lower(trim(x.name)) = 'теплосеть' and x.id <> representatives.id
  );
