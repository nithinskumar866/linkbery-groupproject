import { useCallback, useSyncExternalStore } from 'react'
import * as n from '../lib/notes.js'

// notes is a stable object reference between changes and switches with the
// logged-in user (see lib/notes.js). setNote throws for guests.
export function useNotes() {
  const notes = useSyncExternalStore(n.subscribeNotes, n.getAllNotes, n.getAllNotes)
  const getNote = useCallback((courseId) => notes[courseId] ?? null, [notes])
  return { notes, getNote, setNote: n.setNote }
}
