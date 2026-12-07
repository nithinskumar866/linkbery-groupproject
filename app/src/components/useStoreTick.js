import { useEffect, useReducer } from 'react'

/**
 * Re-render whenever a lib store notifies. For lib getters that do not promise
 * a stable reference (e.g. getReviewsByUser), so they are read during render.
 */
export function useStoreTick(subscribe) {
  const [tick, bump] = useReducer((n) => n + 1, 0)
  useEffect(() => subscribe(() => bump()), [subscribe])
  return tick
}
