/**
 * Extracts a YouTube video id from common watch, embed, shorts, and youtu.be URLs.
 */
export function parseYoutubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const u = new URL(withScheme)
    const host = u.hostname.replace(/^www\./i, '').toLowerCase()

    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0]
      return id || null
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v')
      if (v) return v

      const embed = u.pathname.match(/^\/embed\/([^/?]+)/)
      if (embed?.[1]) return embed[1]

      const live = u.pathname.match(/^\/live\/([^/?]+)/)
      if (live?.[1]) return live[1]

      const shorts = u.pathname.match(/^\/shorts\/([^/?]+)/)
      if (shorts?.[1]) return shorts[1]
    }
  } catch {
    return null
  }

  return null
}

const THUMB_QUALITIES = ['hqdefault', 'mqdefault', 'default', 'sddefault'] as const
const THUMB_HOSTS = ['https://i.ytimg.com', 'https://img.youtube.com'] as const

/**
 * Ordered fallbacks: some browsers block ytimg when a strict referrer is sent from localhost;
 * qualities vary by video age.
 */
export function youtubeThumbnailCandidates(videoId: string): string[] {
  const id = videoId.trim()
  if (!id) return []
  const urls: string[] = []
  for (const host of THUMB_HOSTS) {
    for (const q of THUMB_QUALITIES) {
      urls.push(`${host}/vi/${id}/${q}.jpg`)
    }
  }
  return urls
}

export function youtubeThumbnailUrl(videoId: string): string {
  const [first] = youtubeThumbnailCandidates(videoId)
  return first ?? ''
}
