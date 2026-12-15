-- Внешние контакты: править справочник могут все роли, кроме чистого прораба.
-- SELECT уже открыт всем authenticated (external_contacts_sel).

create or replace function public.can_manage_external_contacts()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin()
    or exists (
      select 1
      from unnest(public.current_role_codes()) as t(code)
      where t.code is distinct from 'foreman'
    );
$$;

comment on function public.can_manage_external_contacts() is
  'Справочник внешних контактов: все роли, кроме чистого прораба';

grant execute on function public.can_manage_external_contacts() to authenticated;

drop policy if exists external_contacts_adm on public.external_contacts;
create policy external_contacts_adm on public.external_contacts
  for all to authenticated
  using (public.can_manage_external_contacts())
  with check (public.can_manage_external_contacts());
