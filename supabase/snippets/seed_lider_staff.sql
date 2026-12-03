-- Сотрудники Лидер: auth + профили (только у кого есть ФИО + email + роль).
-- Пароли индивидуальные — см. таблицу в комментарии ниже / у админа.
-- Идемпотентно: повторный запуск сбросит пароль на значения из сида.
--
-- Логин                         | Пароль             | Имя
-- ------------------------------+--------------------+--------------------------------
-- rossi72@yandex.ru             | vYd6#p5Qad9CqRtx   | Хашагульгов Муслим Арчакович
-- m_sogo@lidermsk.pro           | d2c5%Nbk7ufHdk#Z   | Милана Согоян
-- gi_juk@lidermsk.pro           | 3EH@2&xH4ZXtf6#S   | Жукова Галина Ивановна
--
-- Пропущены (неполные данные):
--   Хашагульгов Магомед Муслимович — нет роли
--   Васильев Кирилл Сергеевич — нет email и роли

create extension if not exists pgcrypto;

do $$
declare
  r record;
  v_uid uuid;
  v_pid uuid;
begin
  for r in
    select * from (values
      (
        'rossi72@yandex.ru',
        'a1111111-1111-4111-8111-111111111101'::uuid,
        'director',
        'Хашагульгов Муслим Арчакович',
        'vYd6#p5Qad9CqRtx'
      ),
      (
        'm_sogo@lidermsk.pro',
        'a1111111-1111-4111-8111-111111111103'::uuid,
        'office',
        'Милана Согоян',
        'd2c5%Nbk7ufHdk#Z'
      ),
      (
        'gi_juk@lidermsk.pro',
        'a1111111-1111-4111-8111-111111111104'::uuid,
        'pto',
        'Жукова Галина Ивановна',
        '3EH@2&xH4ZXtf6#S'
      )
    ) as t(email, uid, role_code, full_name, pwd)
  loop
    if not exists (select 1 from public.roles where code = r.role_code) then
      raise exception 'Нет роли % в public.roles', r.role_code;
    end if;

    select id into v_uid from auth.users where email = r.email;
    if v_uid is null then
      v_uid := r.uid;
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
        r.email,
        crypt(r.pwd, gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{}'::jsonb,
        now(), now(), '', '', '', ''
      );
      insert into auth.identities (
        id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
      ) values (
        v_uid, v_uid,
        format('{"sub":"%s","email":"%s"}', v_uid, r.email)::jsonb,
        'email', v_uid::text, now(), now(), now()
      );
    else
      update auth.users
      set encrypted_password = crypt(r.pwd, gen_salt('bf')),
          email_confirmed_at = coalesce(email_confirmed_at, now()),
          updated_at = now()
      where id = v_uid;
    end if;

    select id into v_pid
    from public.profiles
    where user_id = v_uid
       or (deleted_at is null and lower(email) = lower(r.email))
       or (deleted_at is null and full_name = r.full_name and user_id is null)
    order by (user_id = v_uid) desc nulls last, (deleted_at is null) desc, created_at
    limit 1;

    if v_pid is not null then
      update public.profiles
      set deleted_at = null,
          is_active = true,
          user_id = v_uid,
          role_code = r.role_code,
          email = r.email,
          full_name = r.full_name
      where id = v_pid;
    else
      update public.profiles
      set user_id = null
      where user_id = v_uid
        and deleted_at is not null;

      insert into public.profiles(user_id, full_name, role_code, email, is_active)
      values (v_uid, r.full_name, r.role_code, r.email, true)
      returning id into v_pid;
    end if;

    if to_regclass('public.profile_roles') is not null then
      insert into public.profile_roles (profile_id, role_code)
      select v_pid, r.role_code
      where not exists (
        select 1 from public.profile_roles
        where profile_id = v_pid and role_code = r.role_code
      );
    end if;
  end loop;
end $$;

-- контроль
select
  p.full_name as "Имя",
  u.email as "Логин",
  p.role_code as "Роль",
  p.is_active
from auth.users u
join public.profiles p on p.user_id = u.id and p.deleted_at is null
where u.email in (
  'rossi72@yandex.ru',
  'm_sogo@lidermsk.pro',
  'gi_juk@lidermsk.pro'
)
order by p.full_name;
