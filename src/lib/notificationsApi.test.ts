import { afterEach, describe, expect, it } from 'vitest'
import {
  commentIdFromHash,
  fetchMyNotifications,
  markMyNotificationsRead,
  notificationPath,
  parseNotification,
} from './notificationsApi'
import { deleteDevMyNewsComment, resetNewsDevFakeForTests } from './newsDevFake'

const raw = {
  id: 'n1',
  kind: 'comment_reply',
  created_at: '2026-12-31T12:00:00Z',
  read: false,
  comment_id: '22222222-2222-4222-8222-222222222207',
  excerpt: 'Good call.',
  username: 'PanelHopper',
  post_slug: 'comments-launch',
  post_title: 'Comments',
}

describe('notifications API', () => {
  afterEach(() => resetNewsDevFakeForTests())

  it('links a reply to its comment', () => {
    const item = parseNotification(raw)!
    const path = notificationPath(item)
    expect(path).toBe('/news/comments-launch#comment-22222222-2222-4222-8222-222222222207')
    expect(commentIdFromHash(path.slice(path.indexOf('#')))).toBe(item.commentId)
  })

  it('ignores unknown kinds and unrelated hashes', () => {
    expect(parseNotification({ ...raw, kind: 'something_new' })).toBeNull()
    expect(commentIdFromHash('#main-content')).toBeNull()
  })

  it('only marks notifications up to the cut-off as read', async () => {
    const before = await fetchMyNotifications()
    if (!before.ok) throw new Error(before.error)
    expect(before.unreadCount).toBeGreaterThan(1)
    const unread = before.notifications.filter((item) => !item.read)
    await markMyNotificationsRead(unread[1]!.createdAt)
    expect(await fetchMyNotifications()).toMatchObject({ unreadCount: 1 })
    await markMyNotificationsRead(unread[0]!.createdAt)
    expect(await fetchMyNotifications()).toMatchObject({ unreadCount: 0 })
  })

  it('drops a notification once its reply is removed', async () => {
    const before = await fetchMyNotifications()
    if (!before.ok) throw new Error(before.error)
    const target = before.notifications[0]!
    deleteDevMyNewsComment(target.commentId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4')
    const after = await fetchMyNotifications()
    if (!after.ok) throw new Error(after.error)
    expect(after.notifications.some((item) => item.id === target.id)).toBe(false)
  })
})
