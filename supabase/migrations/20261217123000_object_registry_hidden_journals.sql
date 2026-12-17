-- Какие журналы реестра скрыты на вкладке конкретного объекта.
-- Общий /registry не затрагивается; записи не удаляются.

create table if not exists public.object_registry_hidden_journals (
  object_id uuid not null references public.objects (id) on delete cascade,
  journal_id uuid not null references public.registry_journals (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (object_id, journal_id)
);

create index if not exists object_registry_hidden_journals_journal_idx
  on public.object_registry_hidden_journals (journal_id);

alter table public.object_registry_hidden_journals enable row level security;

drop policy if exists object_registry_hidden_journals_select on public.object_registry_hidden_journals;
create policy object_registry_hidden_journals_select
  on public.object_registry_hidden_journals
  for select
  to authenticated
  using (
    public.is_admin()
    or public.has_role('office')
    or public.has_role('pto')
  );

-- Запись только через RPC (ниже).
drop policy if exists object_registry_hidden_journals_write on public.object_registry_hidden_journals;

create or replace function public.object_set_registry_hidden_journals(
  p_object_id uuid,
  p_journal_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_object_id is null then
    raise exception 'object_id required';
  end if;
  if not (public.is_admin() or public.has_role('office')) then
    raise exception 'Нет прав менять журналы реестра на объекте';
  end if;
  if not exists (
    select 1 from public.objects o
    where o.id = p_object_id and o.deleted_at is null
  ) then
    raise exception 'Объект не найден';
  end if;

  delete from public.object_registry_hidden_journals
  where object_id = p_object_id;

  insert into public.object_registry_hidden_journals (object_id, journal_id)
  select distinct p_object_id, j.id
  from unnest(coalesce(p_journal_ids, '{}'::uuid[])) as x(id)
  join public.registry_journals j on j.id = x.id and j.deleted_at is null;
end;
$$;

revoke all on function public.object_set_registry_hidden_journals(uuid, uuid[]) from public;
grant execute on function public.object_set_registry_hidden_journals(uuid, uuid[]) to authenticated;
