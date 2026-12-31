import type { FormEvent } from 'react'
import { StagedAvatar } from './StagedAvatar'
import { NEWS_COMMENT_MAX_LENGTH } from '../lib/newsCommentsApi'

export function NewsCommentComposer({
  value,
  onChange,
  onSubmit,
  avatarId,
  stageId,
  busy = false,
  inputId = 'news-comment-body',
  label = 'Add a comment',
  placeholder = 'Share a thought. Tag spoilers.',
  submitLabel = 'Post',
  error,
  onCancel,
}: {
  value: string
  onChange: (next: string) => void
  onSubmit: (event: FormEvent) => void
  avatarId?: string | null
  stageId?: string | null
  busy?: boolean
  inputId?: string
  label?: string
  placeholder?: string
  submitLabel?: string
  error?: string | null
  /** Makes this a dismissible inline composer: focused on mount, with a Cancel button. */
  onCancel?: () => void
}) {
  const nearLimit = value.length >= NEWS_COMMENT_MAX_LENGTH * 0.9

  return (
    <form className="news-composer news-composer-bubble" onSubmit={onSubmit}>
      <span className="news-composer-avatar">
        <StagedAvatar avatarId={avatarId} stageId={stageId} />
      </span>
      <div className="news-composer-main">
        <div className="news-composer-head">
          <label htmlFor={inputId} className="news-composer-label">
            {label}
          </label>
        </div>
        <textarea
          id={inputId}
          className="news-composer-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={NEWS_COMMENT_MAX_LENGTH}
          rows={3}
          placeholder={placeholder}
          disabled={busy}
          autoFocus={onCancel !== undefined}
        />
        {error && <p className="auth-modal-error" role="alert">{error}</p>}
        <div className="news-composer-footer">
          <span className={`news-composer-count${nearLimit ? ' is-near-limit' : ''}`}>
            {value.length > 0 ? `${value.length} / ${NEWS_COMMENT_MAX_LENGTH}` : ''}
          </span>
          <div className="news-comment-edit-actions">
            {onCancel && (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || value.trim().length === 0}
            >
              {busy ? 'Posting…' : submitLabel}
            </button>
          </div>
        </div>
      </div>
    </form>
  )
}
