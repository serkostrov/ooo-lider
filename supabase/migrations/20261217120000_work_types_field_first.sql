-- «Виды работ» выше остальных полей инициатора во всех видах заявок.
update public.request_type_fields
set sort = 1
where label = 'Виды работ'
  and filled_by = 'initiator'
  and deleted_at is null;
