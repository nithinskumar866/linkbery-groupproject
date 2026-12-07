import { useSyncExternalStore } from 'react'
import * as watch from '../lib/watch.js'

// notifications is a stable array (newest first) between changes (see lib/watch.js).
// The actions return Promises that reject with a friendly message.
export function useNotifications() {
  const notifications = useSyncExternalStore(watch.subscribeNotifications, watch.getNotifications, watch.getNotifications)
  const unreadCount = useSyncExternalStore(watch.subscribeNotifications, watch.getUnreadCount, watch.getUnreadCount)
  return {
    notifications,
    unreadCount,
    markRead: watch.markRead,
    markAllRead: watch.markAllRead,
    clearNotifications: watch.clearNotifications,
    refresh: watch.refreshNotifications,
  }
}
