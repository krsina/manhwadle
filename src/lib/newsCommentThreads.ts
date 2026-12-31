export interface ThreadableComment {
  id: string
  parentId: string | null
  createdAt: string
}

export interface CommentThread<T extends ThreadableComment> {
  root: T
  /** Oldest first. */
  replies: T[]
}

/**
 * Group the API's flat rows into one-level threads, keeping top-level order.
 * A reply whose parent is missing stands on its own instead of disappearing.
 */
export function groupCommentThreads<T extends ThreadableComment>(rows: T[]): CommentThread<T>[] {
  const ids = new Set(rows.map((row) => row.id))
  const threads = new Map<string, CommentThread<T>>()
  for (const row of rows) {
    if (row.parentId === null || !ids.has(row.parentId)) {
      threads.set(row.id, { root: row, replies: [] })
    }
  }
  for (const row of rows) {
    if (row.parentId !== null) threads.get(row.parentId)?.replies.push(row)
  }
  for (const thread of threads.values()) {
    thread.replies.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    )
  }
  return [...threads.values()]
}
