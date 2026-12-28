insert into storage.buckets (id, name, public)
values ('lider-registry', 'lider-registry', false)
on conflict (id) do nothing;

create table public.registry_attachments (
  id uuid primary key,
  entry_id uuid not null references public.registry_entries(id) on delete cascade,
  file_name text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create index registry_attachments_entry_idx
  on public.registry_attachments (entry_id, created_at);

alter table public.registry_attachments enable row level security;
grant select, insert on public.registry_attachments to authenticated;

create policy registry_attachments_read on public.registry_attachments
  for select to authenticated
  using (exists (select 1 from public.registry_entries where id = entry_id));

create policy registry_attachments_add on public.registry_attachments
  for insert to authenticated
  with check (
    public.can_manage_registry()
    and exists (select 1 from public.registry_entries where id = entry_id)
  );

create policy registry_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'lider-registry'
    and exists (
      select 1 from public.registry_entries
      where id::text = split_part(storage.objects.name, '/', 1)
    )
  );

create policy registry_storage_add on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'lider-registry'
    and public.can_manage_registry()
    and exists (
      select 1 from public.registry_entries
      where id::text = split_part(storage.objects.name, '/', 1)
    )
  );

create policy registry_storage_cleanup on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'lider-registry'
    and owner_id = (select auth.uid())::text
    and not exists (
      select 1 from public.registry_attachments
      where entry_id::text || '/' || id::text = storage.objects.name
    )
  );
