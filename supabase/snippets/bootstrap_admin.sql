-- Bootstrap админа для прода / пустого стенда.
-- Логин: admin@example.com
-- Пароль: password123
--
-- Перед запуском можно удалить юзера в Authentication → Users
-- (скрипт и сам подчистит остатки по email).
-- SQL Editor → вставить целиком → Run.

create extension if not exists pgcrypto;

do $$
declare
  v_uid uuid := '11111111-1111-4111-8111-111111111111';
  v_email text := 'admin@example.com';
  v_name text := 'Администратор';
  v_pid uuid;
  v_existing uuid;
begin
  if not exists (select 1 from public.roles where code = 'admin') then
    raise exception 'Нет роли admin в public.roles — сначала накати миграции';
  end if;

  -- 1) убрать старого auth-юзера с этим email (если ещё есть)
  select id into v_existing from auth.users where email = v_email limit 1;
  if v_existing is not null then
    delete from auth.identities where user_id = v_existing;
    delete from auth.users where id = v_existing;
    -- отвязать профили от старого uid
    update public.profiles
    set user_id = null
    where user_id = v_existing;
  end if;

  -- на всякий: если наш фиксированный uid занят другим email
  if exists (select 1 from auth.users where id = v_uid) then
    delete from auth.identities where user_id = v_uid;
    delete from auth.users where id = v_uid;
    update public.profiles set user_id = null where user_id = v_uid;
  end if;

  -- 2) auth.users + identity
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
    crypt('password123', gen_salt('bf')),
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

  -- 3) профиль
  select id into v_pid
  from public.profiles
  where deleted_at is null
    and (
      user_id = v_uid
      or email = v_email
      or (full_name = v_name and role_code = 'admin' and user_id is null)
    )
  order by (user_id = v_uid) desc nulls last, created_at
  limit 1;

  if v_pid is not null then
    update public.profiles
    set user_id = v_uid,
        email = v_email,
        full_name = v_name,
        role_code = 'admin',
        is_active = true,
        deleted_at = null
    where id = v_pid;
  else
    insert into public.profiles (user_id, full_name, role_code, email, is_active)
    values (v_uid, v_name, 'admin', v_email, true)
    returning id into v_pid;
  end if;

  -- 4) profile_roles (если таблица есть)
  if to_regclass('public.profile_roles') is not null then
    insert into public.profile_roles (profile_id, role_code)
    select v_pid, 'admin'
    where not exists (
      select 1 from public.profile_roles
      where profile_id = v_pid and role_code = 'admin'
    );
  end if;
end $$;

-- контроль
select
  u.id as auth_id,
  u.email,
  p.id as profile_id,
  p.full_name,
  p.role_code,
  p.is_active,
  p.deleted_at
from auth.users u
left join public.profiles p on p.user_id = u.id and p.deleted_at is null
where u.email = 'admin@example.com';
