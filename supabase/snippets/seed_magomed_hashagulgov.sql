-- Хашагульгов Магомед Муслимович — сметчик + снабжение + прораб одновременно.
-- Идемпотентно: повторный запуск сбросит пароль и роли.
-- Нужна миграция 20251204122000_… (три роли в set_profile_roles).
--
-- Логин:  x2m@lidermsk.pro
-- Пароль: 2WkNKT@cJ5S7*sNQ
-- Роли:   estimator + supply + foreman

create extension if not exists pgcrypto;

do $$
declare
  v_email text := 'x2m@lidermsk.pro';
  v_name  text := 'Хашагульгов Магомед Муслимович';
  v_pwd   text := '2WkNKT@cJ5S7*sNQ';
  v_uid   uuid := 'a1111111-1111-4111-8111-111111111102';
  v_roles text[] := array['estimator', 'supply', 'foreman'];
  v_primary text;
  v_pid uuid;
  v_existing uuid;
  r text;
begin
  foreach r in array v_roles
  loop
    if not exists (select 1 from public.roles where code = r) then
      raise exception 'Нет роли % в public.roles', r;
    end if;
  end loop;

  if to_regclass('public.profile_roles') is null then
    raise exception 'Нет public.profile_roles — сначала накати миграции мультиролей';
  end if;

  select code into v_primary
  from public.roles
  where code = any(v_roles)
  order by
    case when is_admin then 0 else 1 end,
    sort,
    code
  limit 1;

  select id into v_existing from auth.users where email = v_email limit 1;
  if v_existing is not null then
    v_uid := v_existing;
    update auth.users
    set encrypted_password = crypt(v_pwd, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = v_uid;
  else
    if exists (select 1 from auth.users where id = v_uid) then
      delete from auth.identities where user_id = v_uid;
      delete from auth.users where id = v_uid;
      update public.profiles set user_id = null where user_id = v_uid;
    end if;

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000',
      v_uid,
      'authenticated',
      'authenticated',
      v_email,
      crypt(v_pwd, gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{}'::jsonb,
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid,
      format('{"sub":"%s","email":"%s"}', v_uid, v_email)::jsonb,
      'email', v_uid::text, now(), now(), now()
    );
  end if;

  select id into v_pid
  from public.profiles
  where user_id = v_uid
     or (deleted_at is null and lower(email) = lower(v_email))
     or (deleted_at is null and full_name = v_name and user_id is null)
  order by (user_id = v_uid) desc nulls last, (deleted_at is null) desc, created_at
  limit 1;

  if v_pid is not null then
    update public.profiles
    set deleted_at = null,
        is_active = true,
        user_id = v_uid,
        role_code = v_primary,
        email = v_email,
        full_name = v_name
    where id = v_pid;
  else
    update public.profiles
    set user_id = null
    where user_id = v_uid
      and deleted_at is not null;

    insert into public.profiles(user_id, full_name, role_code, email, is_active)
    values (v_uid, v_name, v_primary, v_email, true)
    returning id into v_pid;
  end if;

  delete from public.profile_roles where profile_id = v_pid;
  insert into public.profile_roles (profile_id, role_code)
  select v_pid, x from unnest(v_roles) as t(x);
end $$;

select
  p.full_name as "Имя",
  u.email as "Логин",
  p.role_code as "Основная роль",
  (
    select string_agg(pr.role_code, ', ' order by pr.role_code)
    from public.profile_roles pr
    where pr.profile_id = p.id
  ) as "Все роли",
  p.is_active
from auth.users u
join public.profiles p on p.user_id = u.id and p.deleted_at is null
where u.email = 'x2m@lidermsk.pro';
