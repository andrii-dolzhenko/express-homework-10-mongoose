import { vi } from 'vitest'

export function mockQuery({ exec = vi.fn().mockResolvedValue([]), cursor } = {}) {
  const query = { exec }
  for (const method of ['sort', 'skip', 'limit', 'maxTimeMS', 'lean']) {
    query[method] = vi.fn().mockReturnValue(query)
  }
  if (cursor) query.cursor = vi.fn().mockReturnValue(cursor)
  return query
}
