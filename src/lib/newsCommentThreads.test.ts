import { describe, expect, it } from 'vitest'
import { groupCommentThreads } from './newsCommentThreads'

const row = (id: string, createdAt: string, parentId: string | null = null) => ({
  id,
  createdAt,
  parentId,
})

describe('groupCommentThreads', () => {
  it('keeps top-level order and sorts replies oldest first', () => {
    const threads = groupCommentThreads([
      row('b', '2026-01-02'),
      row('a', '2026-01-01'),
      row('a2', '2026-01-04', 'a'),
      row('a1', '2026-01-03', 'a'),
    ])
    expect(threads.map((thread) => thread.root.id)).toEqual(['b', 'a'])
    expect(threads[1]?.replies.map((reply) => reply.id)).toEqual(['a1', 'a2'])
  })

  it('keeps a reply whose parent is missing', () => {
    const threads = groupCommentThreads([row('orphan', '2026-01-01', 'gone')])
    expect(threads.map((thread) => thread.root.id)).toEqual(['orphan'])
  })
})
