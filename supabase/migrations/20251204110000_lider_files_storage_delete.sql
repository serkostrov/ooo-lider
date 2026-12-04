-- Удаление файлов объекта из storage (lider-files).
-- Soft-delete в public.files уже через files_upd (admin или uploaded_by).

drop policy if exists lider_files_delete on storage.objects;
create policy lider_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'lider-files'
    and (
      public.is_admin()
      or public.can_see_object((split_part(name, '/', 1))::uuid)
    )
  );
