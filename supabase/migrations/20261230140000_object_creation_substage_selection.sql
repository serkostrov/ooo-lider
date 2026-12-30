create function public.create_object(
  p_object jsonb,
  p_member_ids uuid[],
  p_template_ids uuid[],
  p_excluded_substage_ids uuid[]
)
returns uuid language plpgsql set search_path = public as $$
declare
  v_object_id uuid;
begin
  v_object_id := public.create_object(p_object, p_member_ids, p_template_ids);
  -- The deferred trigger reads this transaction-local selection for this object only.
  perform set_config(
    'lider.excluded_substages_' || replace(v_object_id::text, '-', ''),
    to_jsonb(coalesce(p_excluded_substage_ids, '{}'::uuid[]))::text,
    true
  );
  return v_object_id;
end $$;

revoke all on function public.create_object(jsonb, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.create_object(jsonb, uuid[], uuid[], uuid[]) to authenticated;

create or replace function public.copy_default_substages()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_template_id uuid;
  v_excluded jsonb := coalesce(nullif(current_setting(
    'lider.excluded_substages_' || replace(new.object_id::text, '-', ''), true
  ), '')::jsonb, '[]'::jsonb);
begin
  for v_template_id in
    select id from public.stage_substage_templates
    where parent_template_id = new.template_id and deleted_at is null
      and not (v_excluded ? id::text)
    order by created_at, id
  loop
    perform public.save_object_substage(new.id, null, p_substage_template_id => v_template_id);
  end loop;
  return new;
end $$;
