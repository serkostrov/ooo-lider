alter table public.stage_substage_templates
  add column executor_role text references public.roles(code),
  add column confirmer_role text references public.roles(code),
  add column duration_days int check (duration_days >= 0),
  add column outgoing_doc text,
  add column expected_doc text,
  add column response_days int check (response_days >= 0),
  add column remind_days int check (remind_days >= 0);

create function public.apply_substage_template_settings()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t public.stage_substage_templates;
begin
  select * into strict t from public.stage_substage_templates
  where id = new.substage_template_id and deleted_at is null;

  new.duration_days := coalesce(t.duration_days, new.duration_days);
  new.confirmer_role := coalesce(t.confirmer_role, new.confirmer_role);
  new.outgoing_doc := t.outgoing_doc;
  new.expected_doc := t.expected_doc;
  new.response_days := t.response_days;
  new.remind_days := t.remind_days;

  if new.executor_id is null and t.executor_role is not null then
    select m.profile_id into new.executor_id
    from public.object_members m
    join public.profiles p on p.id = m.profile_id
    where m.object_id = new.object_id and p.is_active and p.deleted_at is null
      and (
        p.role_code = t.executor_role
        or exists (
          select 1 from public.profile_roles pr
          where pr.profile_id = p.id and pr.role_code = t.executor_role
        )
      )
    order by m.created_at, m.profile_id
    limit 1;
  end if;
  return new;
end $$;

revoke all on function public.apply_substage_template_settings() from public, anon, authenticated;

create trigger object_stages_apply_substage_template_settings
  before insert on public.object_stages
  for each row when (new.substage_template_id is not null)
  execute function public.apply_substage_template_settings();
