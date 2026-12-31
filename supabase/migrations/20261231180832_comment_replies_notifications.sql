-- One-level reply threads on News comments, plus in-app reply notifications.
--
-- Threads: parent_id is always the thread's top-level comment. reply_to_id is the
-- comment that was actually answered, which may itself be a reply.
-- Reads stay flat (parent_id on each row) so older clients keep rendering.

alter table public.site_update_comments
  add column if not exists parent_id uuid
    references public.site_update_comments (id) on delete cascade,
  add column if not exists reply_to_id uuid
    references public.site_update_comments (id) on delete set null;

alter table public.site_update_comments
  drop constraint if exists site_update_comments_reply_shape;
alter table public.site_update_comments
  add constraint site_update_comments_reply_shape check (
    (parent_id is null or parent_id <> id)
    and (reply_to_id is null or parent_id is not null)
  );

create index if not exists site_update_comments_parent_idx
  on public.site_update_comments (parent_id, created_at, id)
  where parent_id is not null;

create index if not exists site_update_comments_reply_to_idx
  on public.site_update_comments (reply_to_id)
  where reply_to_id is not null;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  comment_id uuid not null references public.site_update_comments (id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  read_at timestamptz,
  constraint user_notifications_kind_check check (
    kind = any (array['comment_reply'::text])
  ),
  constraint user_notifications_once unique (user_id, kind, comment_id)
);

create index if not exists user_notifications_user_idx
  on public.user_notifications (user_id, created_at desc, id desc);

create index if not exists user_notifications_comment_idx
  on public.user_notifications (comment_id);

alter table public.user_notifications enable row level security;
revoke all on table public.user_notifications from public, anon, authenticated;
grant all on table public.user_notifications to service_role;

comment on table public.user_notifications is
  'RPC-only in-app notifications. Rows are written by triggers, never by clients.';

-- Fires on publish, so a reply held for review notifies only once approved.
-- The unique key keeps edits, removals and restores from notifying twice.
create or replace function app_private.notify_site_update_comment_reply()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if new.status <> 'visible' or new.reply_to_id is null then
    return null;
  end if;

  insert into public.user_notifications (user_id, kind, comment_id)
  select target.author_id, 'comment_reply', new.id
  from public.site_update_comments target
  where target.id = new.reply_to_id
    and target.author_id <> new.author_id
  on conflict (user_id, kind, comment_id) do nothing;

  return null;
end;
$$;

revoke all on function app_private.notify_site_update_comment_reply()
  from public, anon, authenticated;

drop trigger if exists site_update_comments_notify_reply on public.site_update_comments;
create trigger site_update_comments_notify_reply
  after insert or update of status on public.site_update_comments
  for each row execute function app_private.notify_site_update_comment_reply();

create or replace function public.get_my_notifications(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_unread integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  -- The list and the count use the same joins, so the badge never counts a
  -- reply that has since been removed or whose post was unpublished.
  select count(*)::integer into v_unread
  from public.user_notifications n
  join public.site_update_comments c on c.id = n.comment_id and c.status = 'visible'
  join public.site_updates s on s.id = c.site_update_id and s.published = true
  join public.public_profiles pp on pp.user_id = c.author_id and pp.username is not null
  where n.user_id = v_uid and n.read_at is null;

  return jsonb_build_object(
    'ok', true,
    'unread_count', v_unread,
    'notifications', coalesce((
      select jsonb_agg(q.obj order by q.created_at desc, q.id desc)
      from (
        select
          jsonb_build_object(
            'id', n.id,
            'kind', n.kind,
            'created_at', n.created_at,
            'read', n.read_at is not null,
            'comment_id', c.id,
            'excerpt', left(c.body, 160),
            'username', pp.username,
            'is_owner', app_private.is_owner(c.author_id),
            'avatar_id', coalesce(uap.equipped_item_id, 'avatar_default_female'),
            'stage_id', coalesce(uap.equipped_stage_id, 'stage_blossom_courtyard'),
            'post_slug', s.slug,
            'post_title', s.title
          ) as obj,
          n.created_at,
          n.id
        from public.user_notifications n
        join public.site_update_comments c on c.id = n.comment_id and c.status = 'visible'
        join public.site_updates s on s.id = c.site_update_id and s.published = true
        join public.public_profiles pp on pp.user_id = c.author_id and pp.username is not null
        left join public.user_avatar_profiles uap on uap.user_id = c.author_id
        where n.user_id = v_uid
        order by n.created_at desc, n.id desc
        limit v_limit
      ) q
    ), '[]'::jsonb)
  );
end;
$$;

-- p_before is the newest notification the reader was shown, so one that lands
-- while the panel is open stays unread.
create or replace function public.mark_my_notifications_read(p_before timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  update public.user_notifications n
  set read_at = timezone('utc', now())
  where n.user_id = v_uid
    and n.read_at is null
    and n.created_at <= p_before;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.get_my_notifications(integer)
  from public, anon, authenticated;
revoke all on function public.mark_my_notifications_read(timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_my_notifications(integer)
  to authenticated, service_role;
grant execute on function public.mark_my_notifications_read(timestamptz)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Comment reads
-- ---------------------------------------------------------------------------

create or replace function app_private.site_update_comment_to_json(
  p_row public.site_update_comments,
  p_include_private boolean default false,
  p_viewer_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select jsonb_strip_nulls(
    jsonb_build_object(
      'id', p_row.id,
      'parent_id', p_row.parent_id,
      -- Only named when answering another reply; the thread already shows the rest.
      'reply_to_username', case
        when p_row.reply_to_id is distinct from p_row.parent_id then (
          select tp.username
          from public.site_update_comments t
          join public.public_profiles tp on tp.user_id = t.author_id
          where t.id = p_row.reply_to_id
            and (t.status = 'visible' or p_include_private)
        )
        else null
      end,
      'body', p_row.body,
      'status', p_row.status,
      'created_at', p_row.created_at,
      'updated_at', p_row.updated_at,
      'username', pp.username,
      -- From the role table, so a lookalike username cannot claim it.
      'is_owner', app_private.is_owner(p_row.author_id),
      'avatar_id', coalesce(uap.equipped_item_id, 'avatar_default_female'),
      'stage_id', coalesce(uap.equipped_stage_id, 'stage_blossom_courtyard'),
      'is_mine', p_viewer_id is not null and p_viewer_id = p_row.author_id,
      'author_id', case when p_include_private then p_row.author_id else null end,
      'removed_at', case when p_include_private then p_row.removed_at else null end,
      'removal_reason', case when p_include_private then p_row.removal_reason else null end,
      'removed_by_author',
        case when p_include_private then p_row.removed_by_author else null end,
      'filter_category',
        case when p_include_private then p_row.filter_category else null end,
      'filter_rule',
        case when p_include_private then p_row.filter_rule else null end
    )
  )
  from public.public_profiles pp
  left join public.user_avatar_profiles uap on uap.user_id = p_row.author_id
  where pp.user_id = p_row.author_id;
$$;

-- Pages by thread: limit, offset and total count top-level comments, and every
-- visible reply in those threads comes along. comment_total counts visible
-- comments and replies.
create or replace function public.get_site_update_comments(
  p_slug text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'app_private', 'public', 'auth'
as $$
declare
  v_slug text := nullif(trim(coalesce(p_slug, '')), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_update_id uuid;
  v_total integer;
  v_comment_total integer;
begin
  select s.id into v_update_id
  from public.site_updates s
  where s.slug = v_slug and s.published = true;

  if v_update_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select count(*)::integer into v_comment_total
  from public.site_update_comments c
  where c.site_update_id = v_update_id and c.status = 'visible';

  -- A hidden top-level comment keeps its place while it has visible replies.
  select count(*)::integer into v_total
  from public.site_update_comments c
  where c.site_update_id = v_update_id
    and c.parent_id is null
    and (
      c.status = 'visible'
      or exists (
        select 1 from public.site_update_comments r
        where r.parent_id = c.id and r.status = 'visible'
      )
    );

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'comment_total', v_comment_total,
    'comments', coalesce((
      with roots as (
        select c.id, c.created_at
        from public.site_update_comments c
        where c.site_update_id = v_update_id
          and c.parent_id is null
          and (
            c.status = 'visible'
            or exists (
              select 1 from public.site_update_comments r
              where r.parent_id = c.id and r.status = 'visible'
            )
          )
        order by c.created_at asc, c.id asc
        limit v_limit offset v_offset
      )
      select jsonb_agg(
        case
          when c.status = 'visible'
            then app_private.site_update_comment_to_json(c, false, auth.uid())
          -- Placeholder: no body, author or hidden status leaves the server.
          else jsonb_build_object(
            'id', c.id,
            'status', 'removed',
            'body', '',
            'username', '',
            'created_at', c.created_at,
            'updated_at', c.created_at,
            'is_mine', false
          )
        end
        order by roots.created_at asc, roots.id asc,
          (c.parent_id is not null), c.created_at asc, c.id asc
      )
      from roots
      join public.site_update_comments c
        on c.id = roots.id
        or (c.parent_id = roots.id and c.status = 'visible')
    ), '[]'::jsonb)
  );
end;
$$;

-- With a post and no status filter this is the staff view of that post's
-- discussion, so it pages by thread like the public read. Otherwise it is the
-- flat review queue.
create or replace function public.moderation_list_site_update_comments(
  p_actor_id uuid,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_post_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_status text := nullif(trim(coalesce(p_status, '')), '');
  v_threaded boolean;
  v_total integer;
  v_comment_total integer;
  v_pending_total integer;
begin
  perform app_private.assert_moderation_actor(p_actor_id, false);
  if v_status is not null and v_status not in ('visible', 'pending', 'removed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  v_threaded := v_status is null and p_post_slug is not null;

  select
    count(*) filter (where not v_threaded or c.parent_id is null)::integer,
    count(*)::integer
  into v_total, v_comment_total
  from public.site_update_comments c
  join public.site_updates s on s.id = c.site_update_id
  where (v_status is null or c.status = v_status)
    and (p_post_slug is null or s.slug = p_post_slug);

  select count(*)::integer into v_pending_total
  from public.site_update_comments c
  join public.site_updates s on s.id = c.site_update_id
  where c.status = 'pending'
    and (p_post_slug is null or s.slug = p_post_slug);

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'comment_total', v_comment_total,
    'pending_total', v_pending_total,
    'comments', coalesce((
      with page as (
        select c.id, c.created_at
        from public.site_update_comments c
        join public.site_updates s on s.id = c.site_update_id
        where (v_status is null or c.status = v_status)
          and (p_post_slug is null or s.slug = p_post_slug)
          and (not v_threaded or c.parent_id is null)
        order by c.created_at desc, c.id desc
        limit v_limit offset v_offset
      )
      select jsonb_agg(
        app_private.site_update_comment_to_json(c, true, p_actor_id)
          || jsonb_build_object(
            'post_title', s.title,
            'post_slug', s.slug,
            'post_id', s.id
          )
        order by page.created_at desc, page.id desc,
          (c.id <> page.id), c.created_at asc, c.id asc
      )
      from page
      join public.site_update_comments c
        on c.id = page.id
        or (v_threaded and c.parent_id = page.id)
      join public.site_updates s on s.id = c.site_update_id
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Posting
-- ---------------------------------------------------------------------------

-- Replaced rather than overloaded: two candidates would make two-argument
-- calls from older clients ambiguous.
drop function if exists public.post_site_update_comment(text, text);

create or replace function public.post_site_update_comment(
  p_slug text,
  p_body text,
  p_reply_to_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'app_private', 'public', 'auth'
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := trim(coalesce(p_body, ''));
  v_normalized text;
  v_fingerprint text;
  v_update_id uuid;
  v_parent_id uuid;
  v_classification jsonb;
  v_action text;
  v_category text;
  v_rule text;
  v_row public.site_update_comments%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;
  if char_length(v_body) < 1 then
    return jsonb_build_object('ok', false, 'error', 'body_required');
  end if;
  if char_length(v_body) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'body_too_long');
  end if;
  if app_private.is_comment_banned(v_uid) then
    return jsonb_build_object('ok', false, 'error', 'comment_banned');
  end if;
  if not app_private.can_appear_publicly(v_uid) then
    return jsonb_build_object('ok', false, 'error', 'public_profile_required');
  end if;

  if not app_private.consume_rpc_rate_limit(v_uid, 'post_site_update_comment', 5, 60)
     or not app_private.consume_rpc_rate_limit(v_uid, 'post_site_update_comment_hour', 10, 3600)
     or not app_private.consume_rpc_rate_limit(v_uid, 'post_site_update_comment_day', 20, 86400) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select s.id into v_update_id
  from public.site_updates s
  where s.slug = nullif(trim(coalesce(p_slug, '')), '')
    and s.published = true;
  if v_update_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if p_reply_to_id is not null then
    select coalesce(t.parent_id, t.id) into v_parent_id
    from public.site_update_comments t
    where t.id = p_reply_to_id
      and t.site_update_id = v_update_id
      and t.status = 'visible';
    if v_parent_id is null then
      return jsonb_build_object('ok', false, 'error', 'reply_target_unavailable');
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  v_normalized := app_private.normalize_comment_body(v_body);
  v_fingerprint := md5(v_normalized);

  if exists (
    select 1
    from public.site_update_comments c
    where c.author_id = v_uid
      and c.body_fingerprint = v_fingerprint
      and c.created_at >= timezone('utc', now()) - interval '24 hours'
  ) then
    perform app_private.record_comment_filter_event(
      v_uid, 'reject', 'spam', 'recent_duplicate', v_fingerprint
    );
    return jsonb_build_object('ok', false, 'error', 'spam_rejected');
  end if;

  v_classification := app_private.classify_comment_body(v_body);
  v_action := v_classification->>'action';
  v_category := v_classification->>'category';
  v_rule := v_classification->>'rule';

  if v_action = 'reject' then
    perform app_private.record_comment_filter_event(
      v_uid, 'reject', v_category, v_rule, v_fingerprint
    );
    return jsonb_build_object('ok', false, 'error', 'spam_rejected');
  end if;

  if v_action = 'quarantine' then
    insert into public.site_update_comments (
      site_update_id,
      author_id,
      parent_id,
      reply_to_id,
      body,
      status,
      filter_category,
      filter_rule,
      body_fingerprint
    ) values (
      v_update_id,
      v_uid,
      v_parent_id,
      p_reply_to_id,
      v_body,
      'pending',
      v_category,
      v_rule,
      v_fingerprint
    );

    perform app_private.record_comment_filter_event(
      v_uid, 'quarantine', v_category, v_rule, v_fingerprint
    );
    return jsonb_build_object('ok', true, 'outcome', 'pending');
  end if;

  insert into public.site_update_comments (
    site_update_id, author_id, parent_id, reply_to_id, body, body_fingerprint
  ) values (
    v_update_id, v_uid, v_parent_id, p_reply_to_id, v_body, v_fingerprint
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'outcome', 'visible',
    'comment', app_private.site_update_comment_to_json(v_row, false, v_uid)
  );
end;
$$;

revoke all on function public.post_site_update_comment(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.post_site_update_comment(text, text, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- News list: visible comment count per post (matches comment_total above).
-- Signature is unchanged, so existing grants carry over.
-- ---------------------------------------------------------------------------

create or replace function public.get_public_site_updates(
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'app_private', 'public'
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  return jsonb_build_object(
    'ok', true,
    'updates', coalesce(
      (
        select jsonb_agg(j.obj order by j.sticky desc, j.published_at desc nulls last, j.created_at desc)
        from (
          select
            app_private.site_update_to_json(s) || jsonb_build_object(
              'comment_count', (
                select count(*)::integer
                from public.site_update_comments c
                where c.site_update_id = s.id and c.status = 'visible'
              )
            ) as obj,
            s.sticky,
            s.published_at,
            s.created_at
          from public.site_updates s
          where s.published = true
          order by s.sticky desc, s.published_at desc nulls last, s.created_at desc
          limit v_limit
          offset v_offset
        ) j
      ),
      '[]'::jsonb
    )
  );
end;
$$;
