import { settings } from './config.js'
import { stripHtml } from './text.js'

const BASE = 'https://squigly.link'
const SERVICES = ['spotify', 'apple', 'youtube', 'tidal', 'qobuz', 'deezer', 'amazon', 'bandcamp', 'soundcloud']
// Its slower services (Amazon, YouTube) land a few seconds after the link exists.
const WAITS = [2500, 2500, 3000]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// One answer from /api/v1/match or /api/v1/links/:slug.
export function parseSquigly(data) {
  if (!data?.slug) return null
  const links = {}
  for (const service of SERVICES) {
    if (data.services?.[service]?.url) links[service] = data.services[service].url
  }
  return {
    // Albums call it name.
    title: data.title ?? data.name,
    artist: data.artist,
    album: data.album ?? undefined,
    artUrls: [data.artwork_url].filter(Boolean),
    // Quiet services are still being looked for too; both are worth re-reading.
    pending: [...(data.pending ?? []), ...(data.quiet ?? [])],
    links,
    slug: data.slug,
    page: data.url,
    meta: {
      genre: data.genre ?? undefined,
      released: data.release_date ?? undefined,
      tracks: data.total_tracks ?? undefined,
      description: stripHtml(data.description).slice(0, 1200) || undefined,
    },
  }
}

async function call(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    signal: AbortSignal.timeout(12_000),
    headers: { 'User-Agent': settings.userAgent, ...init.headers },
  })
  // No match for the link: a miss, not an error.
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new Error(`HTTP ${res.status} from squigly.link`)
  return res.json()
}

// Creating a link needs a partner key (configure({ squiglyKey })); re-reading
// one by slug does not. Without a key this returns null without asking.
export async function expand(url) {
  if (!settings.squiglyKey) return null
  let found = parseSquigly(
    await call('/api/v1/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.squiglyKey}` },
      body: JSON.stringify({ url }),
    }),
  )
  if (!found) return null
  for (const wait of WAITS) {
    if (!found.pending.length) break
    await sleep(wait)
    found = parseSquigly(await call(`/api/v1/links/${encodeURIComponent(found.slug)}`)) ?? found
  }
  return found
}
