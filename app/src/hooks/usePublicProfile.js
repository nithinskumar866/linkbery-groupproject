import { useMemo, useSyncExternalStore } from 'react'
import * as auth from '../lib/auth.js'
import * as progress from '../lib/progress.js'
import * as pp from '../lib/publicProfile.js'
import * as reviews from '../lib/reviews.js'

const getMyReviews = () => reviews.getReviewsByUser()

// profileUrl ("/u/<slug>?p=...", relative; "" for guests) is recomputed when the
// user, their progress, their reviews or the settings change.
export function usePublicProfile() {
  const user = useSyncExternalStore(auth.subscribeAuth, auth.getCurrentUser, auth.getCurrentUser)
  const settings = useSyncExternalStore(pp.subscribePublicSettings, pp.getPublicSettings, pp.getPublicSettings)
  const progressMap = useSyncExternalStore(progress.subscribeProgress, progress.getProgress, progress.getProgress)
  const myReviews = useSyncExternalStore(reviews.subscribeReviews, getMyReviews, getMyReviews)
  const profileUrl = useMemo(() => {
    // The URL is built from these stores; listing them makes it recompute.
    void settings
    void progressMap
    void myReviews
    try {
      return user ? pp.getPublicProfileUrl() : ''
    } catch {
      return ''
    }
  }, [user, settings, progressMap, myReviews])
  return { settings, saveSettings: pp.savePublicSettings, profileUrl }
}
