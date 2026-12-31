-- Lower the duplicate exchange cost from 5 copies to 3 at every rarity.
-- Target rarities, rate limit, points, and pity stay the same.

create or replace function public.exchange_gacha_copies(p_source_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'app_private'
as $$
declare
  v_uid uuid := auth.uid();
  v_source public.shop_items%rowtype;
  v_copies integer := 0;
  v_source_rarity text;
  v_target_rarity text;
  v_reward_id text;
  v_owned_before integer := 0;
  v_is_new boolean;
  v_equipped text;
  v_remaining integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;
  if app_private.is_cloud_banned(v_uid) then
    return jsonb_build_object('ok', false, 'error', 'cloud_banned');
  end if;
  if p_source_id in ('avatar_default_female', 'avatar_default_male') then
    return jsonb_build_object('ok', false, 'error', 'starter_locked');
  end if;

  perform app_private.ensure_shop_account(v_uid);
  perform app_private.ensure_gacha_state(v_uid);
  perform pg_advisory_xact_lock(hashtext(v_uid::text), hashtext('shop_points'));

  select * into v_source
  from public.shop_items
  where id = p_source_id and active and item_type = 'avatar';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select copies into v_copies
  from public.user_gacha_copies
  where user_id = v_uid and item_id = p_source_id
  for update;
  if coalesce(v_copies, 0) < 3 then
    return jsonb_build_object('ok', false, 'error', 'not_enough_copies');
  end if;
  if not app_private.consume_rpc_rate_limit(v_uid, 'exchange_gacha_copies', 20, 60) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  v_source_rarity := app_private.gacha_band(v_source.rarity);
  v_target_rarity := case v_source_rarity
    when 'common' then 'rare'
    when 'rare' then 'epic'
    when 'epic' then 'legendary'
    else 'legendary'
  end;

  v_reward_id := app_private.gacha_pick_id(v_target_rarity, p_source_id);
  if v_reward_id is null then
    return jsonb_build_object('ok', false, 'error', 'empty_pool');
  end if;

  v_remaining := v_copies - 3;
  if v_remaining < 1 then
    delete from public.user_gacha_copies
    where user_id = v_uid and item_id = p_source_id;
    delete from public.user_shop_entitlements
    where user_id = v_uid and item_id = p_source_id;
    select equipped_item_id into v_equipped
    from public.user_avatar_profiles
    where user_id = v_uid;
    if v_equipped = p_source_id then
      update public.user_avatar_profiles
      set equipped_item_id = 'avatar_default_female',
          updated_at = timezone('utc', now())
      where user_id = v_uid;
    end if;
  else
    update public.user_gacha_copies
    set copies = v_remaining,
        updated_at = timezone('utc', now())
    where user_id = v_uid and item_id = p_source_id;
  end if;

  select coalesce(copies, 0) into v_owned_before
  from public.user_gacha_copies
  where user_id = v_uid and item_id = v_reward_id;

  v_is_new := v_owned_before < 1;
  perform app_private.grant_gacha_copy(v_uid, v_reward_id);

  update public.user_gacha_state
  set last_character_id = v_reward_id,
      last_rarity = app_private.gacha_band((
        select si.rarity from public.shop_items si where si.id = v_reward_id
      )),
      last_is_new = v_is_new,
      updated_at = timezone('utc', now())
  where user_id = v_uid;

  return app_private.gacha_snapshot(v_uid) || jsonb_build_object(
    'ok', true,
    'character_id', v_reward_id,
    'rarity', app_private.gacha_band((
      select si.rarity from public.shop_items si where si.id = v_reward_id
    )),
    'is_new', v_is_new
  );
end;
$$;

comment on function public.exchange_gacha_copies(text) is
  'Authenticated: spend 3 copies for a higher-rarity roll, or another legendary at the top. No points and no pity change.';

revoke all on function public.exchange_gacha_copies(text) from public, anon;
grant execute on function public.exchange_gacha_copies(text) to authenticated, service_role;
