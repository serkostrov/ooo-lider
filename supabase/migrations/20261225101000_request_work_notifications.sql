-- Одна запись на получателя используется для ленты CRM и отправки письма.
create table public.request_work_notifications (
  event_key text not null,
  kind text not null check (kind in ('request_created', 'request_ready_for_work')),
  request_id uuid not null references public.requests(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role_code text not null,
  actor_name text not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, event_key)
);

alter table public.request_work_notifications enable row level security;
revoke all on public.request_work_notifications from public, anon, authenticated;
grant select on public.request_work_notifications to authenticated;

create policy request_work_notifications_own on public.request_work_notifications
  for select to authenticated
  using (profile_id = public.current_profile_id() and public.can_see_request(request_id));

create or replace function public.queue_request_work_notification()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_actor_id uuid := public.current_profile_id();
  v_actor_name text;
  v_event_key text;
  v_kind text;
  v_next_role text;
  v_is_supply boolean := public.is_supply_request_type(new.type_name);
begin
  if v_actor_id is null then return new; end if;

  if tg_op = 'INSERT' then
    if new.initiator_id is distinct from v_actor_id then return new; end if;
    v_kind := 'request_created';
    v_event_key := v_kind || ':' || new.id::text;
  else
    v_kind := 'request_ready_for_work';
    v_event_key := v_kind || ':' || gen_random_uuid()::text;
  end if;

  if v_is_supply then
    v_next_role := 'supply';
  else
    select step.role_code into v_next_role
    from public.request_type_scenario_steps step
    where step.request_type_id = new.request_type_id
      and step.to_status = 'sent'
      and step.deleted_at is null
    order by step.step_no
    limit 1;

    v_next_role := coalesce(v_next_role, 'office');
  end if;

  select p.full_name into strict v_actor_name from public.profiles p where p.id = v_actor_id;

  insert into public.request_work_notifications(event_key, kind, request_id, profile_id, role_code, actor_name)
  select v_event_key, v_kind, new.id, p.id, v_next_role, v_actor_name
  from public.objects o
  cross join public.profiles p
  where o.id = new.object_id
    and o.deleted_at is null
    and p.is_active and p.deleted_at is null
    and (
      p.role_code = v_next_role
      or exists (
        select 1 from public.profile_roles pr
        where pr.profile_id = p.id and pr.role_code = v_next_role
      )
    )
    and (
      p.id = o.responsible_id
      or exists (
        select 1 from public.object_members m
        where m.object_id = o.id and m.profile_id = p.id
      )
    );

  return new;
end;
$$;

revoke all on function public.queue_request_work_notification() from public, anon, authenticated;

create trigger requests_queue_created_notification
  after insert on public.requests
  for each row when (new.deleted_at is null)
  execute function public.queue_request_work_notification();

create trigger requests_queue_ready_notification
  after update of status on public.requests
  for each row when (old.status in ('new', 'rework') and new.status = 'ready' and new.deleted_at is null)
  execute function public.queue_request_work_notification();

alter view public.v_notification_events rename to v_base_notification_events;

create view public.v_notification_events
with (security_invoker = true)
as
select e.*, null::timestamptz as request_event_at
from public.v_base_notification_events e
union all
select
  q.event_key,
  q.kind,
  r.object_id,
  o.name,
  'request',
  r.id,
  case q.kind
    when 'request_created' then format('Новая заявка №%s «%s»', r.number, r.type_name)
    else format(
      'Заявка №%s «%s» передана вам в работу. Предыдущий шаг завершил сотрудник %s.',
      r.number, r.type_name, q.actor_name
    )
  end,
  case q.kind when 'request_created' then 'Новая' else 'Готова к отправке' end,
  null::text,
  null::date,
  0,
  q.profile_id,
  q.created_at
from public.request_work_notifications q
join public.requests r on r.id = q.request_id and r.deleted_at is null
join public.objects o on o.id = r.object_id and o.deleted_at is null
join public.profiles p on p.id = q.profile_id and p.is_active and p.deleted_at is null
where (
    p.role_code = q.role_code
    or exists (
      select 1 from public.profile_roles pr
      where pr.profile_id = p.id and pr.role_code = q.role_code
    )
  )
  and (
    p.id = o.responsible_id
    or exists (
      select 1 from public.object_members m
      where m.object_id = o.id and m.profile_id = p.id
    )
  );

grant select on public.v_notification_events to authenticated;

create or replace function public.notification_pending_external(p_limit int default 80)
returns table (
  event_key text,
  kind text,
  title text,
  object_id uuid,
  object_name text,
  entity_type text,
  entity_id uuid,
  days int,
  profile_id uuid,
  full_name text,
  email text,
  telegram_chat_id text,
  want_telegram boolean,
  want_email boolean,
  channel text
)
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Forbidden';
  end if;

  return query
  with base as (
    -- обычные события с явным получателем
    select
      e.event_key,
      e.kind,
      e.title,
      e.object_id,
      e.object_name,
      e.entity_type,
      e.entity_id,
      e.days,
      e.recipient_profile_id as profile_id,
      e.request_event_at
    from public.v_notification_events e
    where e.recipient_profile_id is not null

    union all

    -- сброс пароля: рассылаем всем активным админам
    select
      e.event_key,
      e.kind,
      e.title,
      e.object_id,
      e.object_name,
      e.entity_type,
      e.entity_id,
      e.days,
      a.id as profile_id,
      e.request_event_at
    from public.v_notification_events e
    join public.profiles a
      on a.deleted_at is null
     and a.is_active
    join public.roles r
      on r.code = a.role_code
     and r.is_admin
    where e.kind = 'password_reset'
      and e.recipient_profile_id is null
  ),
  targets as (
    select
      b.*,
      p.full_name,
      p.email,
      p.telegram_chat_id,
      (
        b.kind not in ('request_created', 'request_ready_for_work')
        and p.notify_telegram
        and p.telegram_chat_id is not null
      ) as want_telegram,
      (p.notify_email and coalesce(trim(p.email), '') <> '') as want_email
    from base b
    join public.profiles p on p.id = b.profile_id and p.deleted_at is null and p.is_active
  ),
  channels as (
    select t.*, 'telegram'::text as channel
    from targets t
    where t.want_telegram
    union all
    select t.*, 'email'::text as channel
    from targets t
    where t.want_email
  )
  select
    c.event_key,
    c.kind,
    c.title,
    c.object_id,
    c.object_name,
    c.entity_type,
    c.entity_id,
    c.days,
    c.profile_id,
    c.full_name,
    c.email,
    c.telegram_chat_id,
    c.want_telegram,
    c.want_email,
    c.channel
  from channels c
  where not exists (
    select 1 from public.notification_deliveries d
    where d.event_key = c.event_key
      and d.profile_id = c.profile_id
      and d.channel = c.channel
      and d.error is null
  )
  order by c.request_event_at asc nulls last, abs(c.days) desc, c.event_key
  limit greatest(1, least(coalesce(p_limit, 80), 200));
end $$;
