-- New characters gift: 10,000 spendable points, once per account, for any signed-in
-- visit through January 31, 2027 (UTC). Granted by the existing daily visit ping.

alter table app_private.point_transactions
  drop constraint if exists point_transactions_source_type_check;

alter table app_private.point_transactions
  add constraint point_transactions_source_type_check check (
    source_type in (
      'daily_completion',
      'achievement',
      'shop_purchase',
      'refund',
      'admin_adjustment',
      'bonus_name',
      'all_modes_day',
      'rewarded_ad',
      'gacha_pull',
      'gacha_weekly',
      'event_gift'
    )
  );

create or replace function app_private.apply_point_transaction(
  p_user_id uuid,
  p_delta integer,
  p_source_type text,
  p_source_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_balance integer;
  v_existing app_private.point_transactions%rowtype;
begin
  if p_user_id is null or p_delta is null or p_delta = 0
    or p_source_id is null or btrim(p_source_id) = '' then
    return jsonb_build_object('applied', false, 'delta', 0, 'balance', 0);
  end if;
  if p_source_type not in (
    'daily_completion',
    'achievement',
    'shop_purchase',
    'refund',
    'admin_adjustment',
    'bonus_name',
    'all_modes_day',
    'rewarded_ad',
    'gacha_pull',
    'gacha_weekly',
    'event_gift'
  ) then
    raise exception 'Invalid point source' using errcode = '22023';
  end if;

  perform app_private.ensure_shop_account(p_user_id);
  perform pg_advisory_xact_lock(hashtext(p_user_id::text), hashtext('shop_points'));

  select *
  into v_existing
  from app_private.point_transactions pt
  where pt.user_id = p_user_id
    and pt.source_type = p_source_type
    and pt.source_id = p_source_id;

  if found then
    select balance into v_balance
    from public.user_point_balances
    where user_id = p_user_id;
    return jsonb_build_object(
      'applied', false,
      'delta', 0,
      'balance', coalesce(v_balance, v_existing.balance_after)
    );
  end if;

  select balance
  into v_balance
  from public.user_point_balances
  where user_id = p_user_id
  for update;

  if v_balance + p_delta < 0 then
    raise exception 'Insufficient points' using errcode = 'P0001';
  end if;

  v_balance := v_balance + p_delta;
  update public.user_point_balances
  set balance = v_balance,
      -- Event gifts are spendable only: lifetime_earned drives level, daily XP cap, and rank.
      lifetime_earned = lifetime_earned + case
        when p_source_type = 'event_gift' then 0
        else greatest(p_delta, 0)
      end,
      lifetime_spent = lifetime_spent + greatest(-p_delta, 0),
      updated_at = timezone('utc', now())
  where user_id = p_user_id;

  insert into app_private.point_transactions (
    user_id, delta, balance_after, source_type, source_id, metadata
  ) values (
    p_user_id,
    p_delta,
    v_balance,
    p_source_type,
    p_source_id,
    coalesce(p_metadata, '{}'::jsonb)
  );

  return jsonb_build_object('applied', true, 'delta', p_delta, 'balance', v_balance);
end;
$$;

create or replace function app_private.grant_new_characters_gift(
  p_user_id uuid,
  p_now timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_result jsonb;
begin
  -- Open from release through January 31, 2027 (UTC).
  if p_user_id is null or p_now >= timestamptz '2027-02-01 00:00:00+00' then
    return 0;
  end if;

  -- Once per account: (user_id, source_type, source_id) is unique in the ledger.
  v_result := app_private.apply_point_transaction(
    p_user_id,
    10000,
    'event_gift',
    'new_characters_2027_01',
    '{}'::jsonb
  );
  return coalesce((v_result ->> 'delta')::integer, 0);
end;
$$;

revoke all on function app_private.grant_new_characters_gift(uuid, timestamptz)
  from public, anon, authenticated;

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
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;

  if not app_private.consume_rpc_rate_limit(v_uid, 'record_daily_visit', 12, 60) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  -- Before the already-visited return, so players who visited earlier today still get it.
  v_gift := app_private.grant_new_characters_gift(v_uid);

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
      'gift_points', v_gift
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
      'gift_points', v_gift
    );
  end if;

  perform app_private.refresh_user_visit_summary(v_uid);
  perform app_private.award_achievements(v_uid);

  return jsonb_build_object(
    'ok', true,
    'date_key', v_today,
    'recorded', v_inserted,
    'gift_points', v_gift
  );
end;
$$;

revoke all on function public.record_daily_visit() from public, anon;
grant execute on function public.record_daily_visit() to authenticated, service_role;
