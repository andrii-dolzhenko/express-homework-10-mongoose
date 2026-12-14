// Логуємо HTTP-запити, не виводячи потенційні секрети з тіла запиту
export function logRequests(req, res, next) {
  const timestamp = new Date().toISOString()
  const ip = req.ip || req.socket?.remoteAddress || 'Unknown'
  const userAgent = req.get('user-agent') || 'Unknown'

  console.log(`[${timestamp}] ${req.method} ${req.path} - IP: ${ip} - User-Agent: ${userAgent}`)

  const requestPath = req.path.toLowerCase()
  const isDatabaseRoute = requestPath === '/articles/database' ||
    requestPath.startsWith('/articles/database/')

  if (!isDatabaseRoute &&
      (req.method === 'POST' || req.method === 'PUT') &&
      req.body && typeof req.body === 'object') {
    const safeBody = JSON.stringify(req.body, (key, value) =>
      /(password|token|secret|authorization|api[_-]?key)/i.test(key) ? '[REDACTED]' : value
    )

    console.log(`  Request body: ${safeBody}`)
  }

  next()
}
