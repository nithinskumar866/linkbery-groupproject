import { useCallback, useSyncExternalStore } from 'react'
import * as watch from '../lib/watch.js'

// watchedIds is a stable array reference between changes (see lib/watch.js).
export function useWatch() {
  const watchedIds = useSyncExternalStore(watch.subscribeWatch, watch.getWatchedIds, watch.getWatchedIds)
  const isWatched = useCallback((id) => watchedIds.includes(id), [watchedIds])
  return { watchedIds, isWatched, toggleWatch: watch.toggleWatch }
}
