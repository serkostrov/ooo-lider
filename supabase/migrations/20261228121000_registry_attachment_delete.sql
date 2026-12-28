grant delete on public.registry_attachments to authenticated;

create policy registry_attachments_delete on public.registry_attachments
  for delete to authenticated
  using (
    public.can_manage_registry()
    and exists (select 1 from public.registry_entries where id = entry_id)
  );

create policy registry_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'lider-registry'
    and public.can_manage_registry()
    and exists (
      select 1 from public.registry_attachments
      where entry_id::text || '/' || id::text = storage.objects.name
    )
  );
