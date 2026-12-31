-- First-week rewards: one reward per UTC day visited, seven in total, once per account.
-- Days do not need to be consecutive. Days 1-6 give spendable points, day 7 an epic character.

create table if not exists public.user_first_week_rewards (
  user_id uuid not null references auth.users(id) on delete cascade,
  step integer not null check (step between 1 and 7),
  date_key text not null,
  points integer not null default 0 check (points >= 0),
  item_id text references public.shop_items(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, step),
  unique (user_id, date_key)
);

alter table public.user_first_week_rewards enable row level security;
revoke all on table public.user_first_week_rewards from public, anon, authenticated;
grant all on table public.user_first_week_rewards to service_role;

create or replace function app_private.grant_first_week_reward(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_schedule integer[] := array[100, 150, 200, 250, 300, 400];
  v_today text := public.current_utc_date_key();
  v_step integer;
  v_points integer := 0;
  v_item_id text;
begin
  if p_user_id is null or app_private.is_cloud_banned(p_user_id) then
    return null;
  end if;

  -- Cheap path for players who are done or already rewarded today.
  if exists (
    select 1 from public.user_first_week_rewards r
    where r.user_id = p_user_id and (r.step = 7 or r.date_key = v_today)
  ) then
    return null;
  end if;

  perform app_private.ensure_shop_account(p_user_id);
  perform pg_advisory_xact_lock(hashtext(p_user_id::text), hashtext('shop_points'));

  -- Recheck under the lock: two tabs can ping at once.
  if exists (
    select 1 from public.user_first_week_rewards r
    where r.user_id = p_user_id and (r.step = 7 or r.date_key = v_today)
  ) then
    return null;
  end if;

  select count(*) + 1 into v_step
  from public.user_first_week_rewards r
  where r.user_id = p_user_id;

  if v_step < 7 then
    v_points := v_schedule[v_step];
    perform app_private.apply_point_transaction(
      p_user_id, v_points, 'event_gift', 'first_week_' || v_step::text, '{}'::jsonb
    );
  else
    -- Prefer an epic the player does not own yet. Pity is not touched.
    select si.id into v_item_id
    from public.shop_items si
    where si.active
      and si.item_type = 'avatar'
      and app_private.gacha_band(si.rarity) = 'epic'
    order by exists (
      select 1 from public.user_gacha_copies c
      where c.user_id = p_user_id and c.item_id = si.id
    ), random()
    limit 1;
    if v_item_id is null then
      return null;
    end if;
    perform app_private.grant_gacha_copy(p_user_id, v_item_id);
  end if;

  insert into public.user_first_week_rewards (user_id, step, date_key, points, item_id)
  values (p_user_id, v_step, v_today, v_points, v_item_id);

  return jsonb_build_object('step', v_step, 'points', v_points, 'character_id', v_item_id);
end;
$$;

revoke all on function app_private.grant_first_week_reward(uuid) from public, anon, authenticated;

create or replace function public.get_first_week_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;
  return (
    select jsonb_build_object(
      'ok', true,
      'claimed', count(*),
      'claimed_today', coalesce(bool_or(r.date_key = public.current_utc_date_key()), false),
      'character_id', max(r.item_id)
    )
    from public.user_first_week_rewards r
    where r.user_id = v_uid
  );
end;
$$;

revoke all on function public.get_first_week_rewards() from public, anon;
grant execute on function public.get_first_week_rewards() to authenticated, service_role;

create or replace function public.record_daily_visit()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_today text := public.current_utc_date_key();
  v_last text;
  v_gap integer;
  v_inserted boolean := false;
  v_gift integer := 0;
  v_first_week jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;

  if not app_private.consume_rpc_rate_limit(v_uid, 'record_daily_visit', 12, 60) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  -- Before the already-visited return, so players who visited earlier today still get it.
  v_gift := app_private.grant_new_characters_gift(v_uid);
  v_first_week := app_private.grant_first_week_reward(v_uid);

  -- Cheap idempotent path: already recorded today → no summary refresh / award loop.
  if exists (
    select 1
    from public.user_day_visits udv
    where udv.user_id = v_uid
      and udv.date_key = v_today
  ) then
    return jsonb_build_object(
      'ok', true,
      'date_key', v_today,
      'recorded', false,
      'gift_points', v_gift,
      'first_week', v_first_week
    );
  end if;

  insert into public.user_streak_summary (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  select uss.last_visit_date_key into v_last
  from public.user_streak_summary uss
  where uss.user_id = v_uid;

  insert into public.user_day_visits (user_id, date_key)
  values (v_uid, v_today)
  on conflict (user_id, date_key) do nothing;

  if found then
    v_inserted := true;

    if v_last is not null and v_last < v_today then
      v_gap := (v_today::date - v_last::date);
      if v_gap >= 7 then
        update public.user_streak_summary
        set visit_comebacks = visit_comebacks + 1,
            updated_at = timezone('utc', now())
        where user_id = v_uid;
      end if;
      if v_gap >= 30 then
        update public.user_streak_summary
        set visit_long_comebacks = visit_long_comebacks + 1,
            updated_at = timezone('utc', now())
        where user_id = v_uid;
      end if;
    end if;
  else
    -- Race with another concurrent ping: treat as already recorded.
    return jsonb_build_object(
      'ok', true,
      'date_key', v_today,
      'recorded', false,
      'gift_points', v_gift,
      'first_week', v_first_week
    );
  end if;

  perform app_private.refresh_user_visit_summary(v_uid);
  perform app_private.award_achievements(v_uid);

  return jsonb_build_object(
    'ok', true,
    'date_key', v_today,
    'recorded', v_inserted,
    'gift_points', v_gift,
    'first_week', v_first_week
  );
end;
$$;

revoke all on function public.record_daily_visit() from public, anon;
grant execute on function public.record_daily_visit() to authenticated, service_role;
