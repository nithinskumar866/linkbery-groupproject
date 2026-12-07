// Tiny UI-only toast store (no data here). <Toaster /> in Layout renders it.
import { useSyncExternalStore } from 'react'

let toasts = []
let nextId = 1
const listeners = new Set()
const emit = () => listeners.forEach((l) => l())

export function dismissToast(id) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

/**
 * showToast("Saved", { type: "success" | "error" | "info", timeout: ms, action: { label, onClick } })
 * timeout 0 keeps the toast until it is dismissed.
 */
export function showToast(text, { type = 'info', timeout = 4500, action = null } = {}) {
  // Same message already showing: don't stack duplicates.
  if (toasts.some((t) => t.text === text)) return
  const id = nextId++
  toasts = [...toasts, { id, text, type, action }].slice(-3)
  emit()
  if (timeout) setTimeout(() => dismissToast(id), timeout)
}

const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const getSnapshot = () => toasts

export function useToasts() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * For fire-and-forget account actions (optimistic writes): shows the friendly
 * error as a toast instead of leaving an unhandled rejection. Resolves to
 * true on success, false on error.
 */
export function toastOnError(promise, fallback = 'Something went wrong. Please try again.') {
  return Promise.resolve(promise).then(
    () => true,
    (err) => {
      showToast(err?.message || fallback, { type: 'error' })
      return false
    },
  )
}
