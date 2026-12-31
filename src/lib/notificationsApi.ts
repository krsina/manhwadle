import { normalizeEquippedStageId } from './avatarStages'
import {
  isNewsDevFakeActive,
  listDevNotifications,
  markDevNotificationsRead,
} from './newsDevFake'
import { newsPath } from './routes'
import { supabase } from './supabase'

export interface AppNotification {
  id: string
  kind: 'comment_reply'
  createdAt: string
  read: boolean
  commentId: string
  excerpt: string
  username: string
  isOwner: boolean
  avatarId: string
  stageId: string
  postSlug: string
  postTitle: string
}

export function parseNotification(raw: unknown): AppNotification | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (
    typeof row.id !== 'string' ||
    // Skip kinds this build does not know how to describe.
    row.kind !== 'comment_reply' ||
    typeof row.created_at !== 'string' ||
    typeof row.comment_id !== 'string' ||
    typeof row.excerpt !== 'string' ||
    typeof row.username !== 'string' ||
    typeof row.post_slug !== 'string' ||
    typeof row.post_title !== 'string'
  ) {
    return null
  }
  return {
    id: row.id,
    kind: row.kind,
    createdAt: row.created_at,
    read: row.read === true,
    commentId: row.comment_id,
    excerpt: row.excerpt,
    username: row.username,
    isOwner: row.is_owner === true,
    avatarId: typeof row.avatar_id === 'string' ? row.avatar_id : 'avatar_default_female',
    stageId: normalizeEquippedStageId(row.stage_id),
    postSlug: row.post_slug,
    postTitle: row.post_title,
  }
}

export function commentAnchorId(commentId: string): string {
  return `comment-${commentId}`
}

/** Comment id from a `#comment-…` hash, or null. */
export function commentIdFromHash(hash: string): string | null {
  return /^#comment-([0-9a-f-]{36})$/i.exec(hash)?.[1] ?? null
}

export function notificationPath(item: AppNotification): string {
  return `${newsPath(item.postSlug)}#${commentAnchorId(item.commentId)}`
}

export async function fetchMyNotifications(
  limit = 20,
): Promise<
  | { ok: true; notifications: AppNotification[]; unreadCount: number }
  | { ok: false; error: string }
> {
  if (isNewsDevFakeActive()) return { ok: true, ...listDevNotifications(limit) }
  if (!supabase) return { ok: false, error: 'unconfigured' }
  const { data, error } = await supabase.rpc('get_my_notifications', { p_limit: limit })
  if (error) return { ok: false, error: error.message }
  const payload = (data ?? {}) as {
    ok?: boolean
    notifications?: unknown
    unread_count?: unknown
  }
  if (payload.ok !== true || !Array.isArray(payload.notifications)) {
    return { ok: false, error: 'unexpected_response' }
  }
  return {
    ok: true,
    notifications: payload.notifications
      .map(parseNotification)
      .filter((row): row is AppNotification => row !== null),
    unreadCount: typeof payload.unread_count === 'number' ? payload.unread_count : 0,
  }
}

/** Mark everything up to and including `before` (a notification's createdAt) as read. */
export async function markMyNotificationsRead(before: string): Promise<{ ok: boolean }> {
  if (isNewsDevFakeActive()) {
    markDevNotificationsRead(before)
    return { ok: true }
  }
  if (!supabase) return { ok: false }
  const { data, error } = await supabase.rpc('mark_my_notifications_read', { p_before: before })
  return { ok: !error && (data as { ok?: boolean } | null)?.ok === true }
}
