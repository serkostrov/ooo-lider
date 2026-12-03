-- Порядок полей Технадзора: Виды работ → Ответственный → Время вызова (справа),
-- зависимые поля, Примечание внизу.

do $$
declare
  tid uuid;
begin
  select id into tid from public.request_types
  where name = 'Технадзор' and deleted_at is null
  order by sort limit 1;
  if tid is null then return; end if;

  update public.request_type_fields f set sort = v.sort
  from (values
    ('Длина, м', 10),
    ('Количество стыков', 20),
    ('Комментарий прораба', 30),
    ('Фото / документы', 40),
    ('Виды работ', 50),
    ('Ответственный за производство работ', 60),
    ('Время вызова', 70),
    ('Пикеты (от – до)', 80),
    ('Диаметр трубы + толщина стенки', 90),
    ('Давление', 100),
    ('Котлованы', 110),
    ('Р ≤ 0,005 МПа (Г1)', 120),
    ('Примечание', 130),
    ('Адрес отправки (email)', 200),
    ('Номер протокола', 210)
  ) as v(label, sort)
  where f.request_type_id = tid
    and f.deleted_at is null
    and f.label = v.label;
end $$;
