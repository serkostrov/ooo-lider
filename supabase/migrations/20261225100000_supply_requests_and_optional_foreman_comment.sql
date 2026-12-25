-- Доступ снабженца к заказу снабжения ограничен участием в объекте.
create or replace function public.is_supply_request_type(p_name text)
returns boolean
language sql immutable
set search_path = public
as $$
  select coalesce(p_name ~* '^[[:space:]]*заказ[[:space:]]+снабжение[[:space:]]*$', false);
$$;

create policy requests_supply_participation on public.requests
  as restrictive for select to authenticated
  using (
    not (public.has_role('supply') and public.is_supply_request_type(type_name))
    or public.is_admin()
    or public.is_object_participant(object_id)
  );

create or replace function public.can_see_request(p_request_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select
    case
      when public.is_admin() then true
      else exists (
        select 1
        from public.requests r
        where r.id = p_request_id
          and r.deleted_at is null
          and case
            when public.has_role('supply') and public.is_supply_request_type(r.type_name)
              then public.is_object_participant(r.object_id)
            when public.is_task_scoped_role() then public.request_is_mine(r.id)
            else public.is_object_participant(r.object_id)
          end
      )
    end;
$$;

-- «Комментарий прораба» остаётся видимым и необязательным на всех шагах.
update public.request_type_fields
set is_active = true, is_required = false, visible_when = null
where deleted_at is null
  and filled_by = 'initiator'
  and lower(btrim(label)) = 'комментарий прораба'
  and (not is_active or is_required or visible_when is not null);

delete from public.request_type_scenario_step_fields sf
using public.request_type_fields f
where sf.field_id = f.id
  and f.deleted_at is null
  and f.filled_by = 'initiator'
  and lower(btrim(f.label)) = 'комментарий прораба';
