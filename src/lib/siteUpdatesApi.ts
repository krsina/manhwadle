import { getDevSiteUpdate, isNewsDevFakeActive, listDevSiteUpdates } from './newsDevFake'
import { isSupabaseConfigured, supabase } from './supabase'

export type SiteUpdateKind = 'update' | 'announcement'

export interface SiteUpdate {
  id: string
  slug: string
  title: string
  body: string
  kind: SiteUpdateKind
  version: string | null
  published: boolean
  sticky: boolean
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  /** Visible comments and replies. Only the list endpoint returns it. */
  commentCount?: number
}

export function parseSiteUpdate(raw: unknown): SiteUpdate | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' || typeof row.slug !== 'string') return null
  if (typeof row.title !== 'string' || typeof row.body !== 'string') return null
  if (typeof row.created_at !== 'string' || typeof row.updated_at !== 'string') return null
  if (row.kind !== undefined && row.kind !== 'update' && row.kind !== 'announcement') {
    return null
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    body: row.body,
    kind: row.kind === 'announcement' ? 'announcement' : 'update',
    version: typeof row.version === 'string' ? row.version : null,
    published: row.published === true,
    sticky: row.sticky === true,
    publishedAt: typeof row.published_at === 'string' ? row.published_at : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(typeof row.comment_count === 'number' ? { commentCount: row.comment_count } : {}),
  }
}

export function formatUpdateDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(date)
}

/** Pinned posts first, then newest published (or created) date. */
export function sortSiteUpdates(updates: SiteUpdate[]): SiteUpdate[] {
  return [...updates].sort((a, b) => {
    if (a.sticky !== b.sticky) return a.sticky ? -1 : 1
    const aDate = a.publishedAt ?? a.createdAt
    const bDate = b.publishedAt ?? b.createdAt
    const byDate = bDate.localeCompare(aDate)
    if (byDate !== 0) return byDate
    return b.createdAt.localeCompare(a.createdAt)
  })
}

/** Split changelog body into paragraphs (blank-line separated). */
export function splitUpdateBody(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
}

export async function fetchPublicSiteUpdates(limit = 50): Promise<
  { ok: true; updates: SiteUpdate[] } | { ok: false; error: string }
> {
  if (isNewsDevFakeActive()) {
    return { ok: true, updates: listDevSiteUpdates(limit) }
  }
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'unconfigured' }
  }
  const { data, error } = await supabase.rpc('get_public_site_updates', {
    p_limit: limit,
    p_offset: 0,
  })
  if (error) return { ok: false, error: error.message }
  if (!data || typeof data !== 'object' || (data as { ok?: boolean }).ok !== true) {
    return { ok: false, error: 'unexpected_response' }
  }
  const rows = (data as { updates?: unknown }).updates
  if (!Array.isArray(rows)) return { ok: false, error: 'unexpected_response' }
  const updates = sortSiteUpdates(
    rows.map(parseSiteUpdate).filter((row): row is SiteUpdate => row !== null),
  )
  return { ok: true, updates }
}

export async function fetchPublicSiteUpdate(slug: string): Promise<
  { ok: true; update: SiteUpdate } | { ok: false; error: string }
> {
  if (isNewsDevFakeActive()) {
    const update = getDevSiteUpdate(slug)
    return update ? { ok: true, update } : { ok: false, error: 'not_found' }
  }
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'unconfigured' }
  }
  const { data, error } = await supabase.rpc('get_public_site_update', {
    p_slug: slug,
  })
  if (error) return { ok: false, error: error.message }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'unexpected_response' }
  }
  const payload = data as { ok?: boolean; error?: string; update?: unknown }
  if (payload.ok !== true) {
    return { ok: false, error: typeof payload.error === 'string' ? payload.error : 'not_found' }
  }
  const update = parseSiteUpdate(payload.update)
  if (!update) return { ok: false, error: 'unexpected_response' }
  return { ok: true, update }
}
