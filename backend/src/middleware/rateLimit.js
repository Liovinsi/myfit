// Minimal fixed-window, per-IP rate limiter (in memory). It only slows down
// bursts from a single client; it is not authentication and it resets when
// the server restarts. The persistent daily cap lives in ScanUsage.
export function rateLimit({ windowMs, max, message }) {
  const hits = new Map()

  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) {
        hits.delete(key)
      }
    }
  }, windowMs)
  sweep.unref()

  return function rateLimitMiddleware(req, res, next) {
    const key = req.ip || 'unknown'
    const now = Date.now()
    let entry = hits.get(key)

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs }
      hits.set(key, entry)
    }

    entry.count += 1

    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      return res.status(429).json({ code: 'RATE_LIMITED', message })
    }

    next()
  }
}
