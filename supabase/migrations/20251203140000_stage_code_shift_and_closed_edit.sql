-- 1) set_object_stage_code: ручной номер → этап встаёт на место, соседи сдвигаются.
-- 2) Правка закрытых — на UI (is_admin); RLS уже пускает админа.

create or replace function public.set_object_stage_code(p_stage_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.object_stages;
  v_raw text;
  v_target int;
  v_parent_code text;
  v_ids uuid[];
  v_new uuid[] := '{}';
  v_len int;
  v_i int;
  v_pos int;
  v_id uuid;
  v_k int;
  v_child uuid;
  v_old text;
begin
  if not public.is_admin() then
    raise exception 'Нет прав';
  end if;

  select * into s
  from public.object_stages
  where id = p_stage_id and deleted_at is null;
  if not found then
    raise exception 'Этап не найден';
  end if;

  v_raw := trim(coalesce(p_code, ''));
  if v_raw = '' then
    raise exception 'Укажите номер';
  end if;
  if length(v_raw) > 32 then
    raise exception 'Номер слишком длинный';
  end if;

  v_old := coalesce(s.code, s.number::text);

  if s.parent_id is null then
    -- Верхний уровень: целое N → позиция среди топов, потом 1..n и дети parent.k
    if v_raw !~ '^[0-9]+$' then
      raise exception 'Для этапа верхнего уровня укажите целое число (1, 2, 3…)';
    end if;
    v_target := v_raw::int;
    if v_target < 1 then
      raise exception 'Номер должен быть ≥ 1';
    end if;

    select coalesce(array_agg(id order by sort, number, created_at), '{}'::uuid[])
    into v_ids
    from public.object_stages
    where object_id = s.object_id
      and deleted_at is null
      and parent_id is null
      and id <> s.id;

    v_len := coalesce(array_length(v_ids, 1), 0);
    if v_target > v_len + 1 then
      v_target := v_len + 1;
    end if;

    v_pos := 0;
    for v_i in 1..(v_len + 1) loop
      if v_i = v_target then
        v_new := array_append(v_new, s.id);
      end if;
      if v_i <= v_len then
        v_new := array_append(v_new, v_ids[v_i]);
      end if;
    end loop;

    v_i := 0;
    foreach v_id in array v_new
    loop
      v_i := v_i + 1;
      update public.object_stages
      set number = v_i, sort = v_i, code = v_i::text
      where id = v_id;

      v_k := 0;
      for v_child in
        select id
        from public.object_stages
        where parent_id = v_id and deleted_at is null
        order by sort, code, created_at
      loop
        v_k := v_k + 1;
        update public.object_stages
        set number = v_i, code = v_i::text || '.' || v_k::text
        where id = v_child;
      end loop;
    end loop;
  else
    -- Подэтап: «3» или «родитель.3» → позиция среди детей, коды parent.1..n
    select coalesce(nullif(trim(code), ''), number::text)
    into v_parent_code
    from public.object_stages
    where id = s.parent_id and deleted_at is null;
    if v_parent_code is null then
      raise exception 'Родительский этап не найден';
    end if;

    if v_raw ~ ('^' || replace(v_parent_code, '.', '\.') || '\.([0-9]+)$') then
      v_target := (regexp_match(v_raw, '\.([0-9]+)$'))[1]::int;
    elsif v_raw ~ '^[0-9]+$' then
      v_target := v_raw::int;
    else
      raise exception 'Для подэтапа укажите номер %.N или просто N', v_parent_code;
    end if;
    if v_target < 1 then
      raise exception 'Номер должен быть ≥ 1';
    end if;

    select coalesce(array_agg(id order by sort, code, created_at), '{}'::uuid[])
    into v_ids
    from public.object_stages
    where parent_id = s.parent_id
      and deleted_at is null
      and id <> s.id;

    v_len := coalesce(array_length(v_ids, 1), 0);
    if v_target > v_len + 1 then
      v_target := v_len + 1;
    end if;

    for v_i in 1..(v_len + 1) loop
      if v_i = v_target then
        v_new := array_append(v_new, s.id);
      end if;
      if v_i <= v_len then
        v_new := array_append(v_new, v_ids[v_i]);
      end if;
    end loop;

    select number into v_i from public.object_stages where id = s.parent_id;
    v_k := 0;
    foreach v_id in array v_new
    loop
      v_k := v_k + 1;
      update public.object_stages
      set
        sort = v_k,
        number = v_i,
        code = v_parent_code || '.' || v_k::text
      where id = v_id;
    end loop;
  end if;

  perform public.log_history(
    s.object_id,
    'stage',
    s.id,
    'code_changed',
    format('Номер этапа изменён: %s → %s (с перенумерацией)', v_old, v_raw)
  );
end $$;

revoke all on function public.set_object_stage_code(uuid, text) from public, anon;
grant execute on function public.set_object_stage_code(uuid, text) to authenticated;
