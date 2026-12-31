import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { StagedAvatar } from './StagedAvatar'
import {
  fetchMyNotifications,
  markMyNotificationsRead,
  notificationPath,
  type AppNotification,
} from '../lib/notificationsApi'

const POLL_MS = 2 * 60 * 1000

function formatAge(value: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000))
  if (Number.isNaN(minutes)) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d ago`
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
}

/** Header bell for a signed-in reader. Opening it marks what it shows as read. */
export function NotificationsButton() {
  const panelId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  /** null until the first successful load. */
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const [unreadCount, setUnreadCount] = useState(0)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(async () => {
    const result = await fetchMyNotifications()
    setFailed(!result.ok)
    if (!result.ok) return null
    setItems(result.notifications)
    setUnreadCount(result.unreadCount)
    return result
  }, [])

  // Paused while open so the unread dots stay put as the reader looks at them.
  useEffect(() => {
    if (open) return
    function refreshIfVisible() {
      if (document.visibilityState === 'visible') void refresh()
    }
    refreshIfVisible()
    const timer = window.setInterval(refreshIfVisible, POLL_MS)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [open, refresh])

  useEffect(() => {
    if (!open) return

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && wrapRef.current?.contains(target)) return
      setOpen(false)
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  async function openPanel() {
    setOpen(true)
    const result = await refresh()
    const newest = result?.notifications[0]
    if (!result || result.unreadCount === 0 || !newest) return
    const marked = await markMyNotificationsRead(newest.createdAt)
    if (marked.ok) setUnreadCount(0)
  }

  const label = unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'

  return (
    <div className="notify-menu" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="site-icon-btn notify-trigger"
        aria-label={label}
        title="Notifications"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (open) setOpen(false)
          else void openPanel()
        }}
      >
        <BellIcon />
        {unreadCount > 0 && (
          <span className="notify-count" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section id={panelId} className="notify-panel" aria-label="Notifications">
          <p className="notify-title">Notifications</p>
          {failed && (
            <p className="notify-empty" role="alert">
              Could not load notifications. Please try again.
            </p>
          )}
          {!failed && items === null && (
            <p className="notify-empty" role="status">
              Loading…
            </p>
          )}
          {!failed && items?.length === 0 && (
            <p className="notify-empty">Nothing yet. Replies to your comments show up here.</p>
          )}
          {!failed && items !== null && items.length > 0 && (
            <ul className="notify-list">
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    to={notificationPath(item)}
                    className="notify-item"
                    onClick={() => setOpen(false)}
                  >
                    <StagedAvatar avatarId={item.avatarId} stageId={item.stageId} />
                    <span className="notify-item-text">
                      <span>
                        <strong>{item.username}</strong>{' '}
                        {item.isOwner && <span className="owner-badge">Owner</span>} replied to your comment
                      </span>
                      <span className="notify-item-excerpt">{item.excerpt}</span>
                      <span className="notify-item-meta">
                        {formatAge(item.createdAt)} · {item.postTitle}
                      </span>
                    </span>
                    {!item.read && (
                      <span className="notify-item-dot">
                        <span className="visually-hidden">Unread</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

function BellIcon() {
  return (
    <svg className="site-icon-svg" viewBox="0 0 24 24" aria-hidden="true" fill="none">
      <path
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.86 17.08a23.85 23.85 0 0 0 5.45-1.31A8.97 8.97 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.97 8.97 0 0 1-2.31 6.02c1.73.64 3.56 1.09 5.45 1.31m5.72 0a24.26 24.26 0 0 1-5.72 0m5.72 0a3 3 0 1 1-5.72 0"
      />
    </svg>
  )
}
