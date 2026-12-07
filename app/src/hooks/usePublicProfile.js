import { useEffect, useMemo, useSyncExternalStore } from 'react'
import * as auth from '../lib/auth.js'
import * as progress from '../lib/progress.js'
import * as pp from '../lib/publicProfile.js'
import * as reviews from '../lib/reviews.js'

const getMyReviews = () => reviews.getReviewsByUser()

// settings = { username, enabled, headline, bio, show }. profileUrl is "/u/<username>"
// (relative) while the profile is public, otherwise "". preview is the payload the
// server will show, built locally from the same data (null for guests).
export function usePublicProfile() {
  const user = useSyncExternalStore(auth.subscribeAuth, auth.getCurrentUser, auth.getCurrentUser)
  const settings = useSyncExternalStore(pp.subscribePublicSettings, pp.getPublicSettings, pp.getPublicSettings)
  const progressMap = useSyncExternalStore(progress.subscribeProgress, progress.getProgress, progress.getProgress)
  const myReviews = useSyncExternalStore(reviews.subscribeReviews, getMyReviews, getMyReviews)
  const userId = user?.id ?? null
  useEffect(() => {
    if (userId) reviews.loadMyReviews()
  }, [userId])
  const profileUrl = useMemo(() => (user && settings.enabled && settings.username ? `/u/${settings.username}` : ''), [user, settings])
  const preview = useMemo(() => {
    // Built from these stores; listing them makes it recompute.
    void settings
    void progressMap
    void myReviews
    try {
      return user ? pp.buildPublicProfile() : null
    } catch {
      return null
    }
  }, [user, settings, progressMap, myReviews])
  return { settings, saveSettings: pp.savePublicSettings, profileUrl, preview }
}
