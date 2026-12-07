// Admin overrides (CONTRACT.md section 20; backend/API.md "Catalogue overrides").
// The server stores them; main.jsx calls loadCatalogOverrides() before the app
// (and so courses.js / paths.js) is imported, and those modules apply the
// overrides once at load. Without a server the bundled data is used as is.
// This module imports nothing but api.js, so courses.js can depend on it safely.
//
// Shape: { courses: { upsert: { [id]: Course }, removed: [id] },
//          paths:   { upsert: { [id]: Path },   removed: [id] } }
import { api } from './api.js'

const IS_DEV = (() => {
  try {
    return Boolean(import.meta.env?.DEV)
  } catch {
    return false
  }
})()

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export const emptyOverrides = () => ({ courses: { upsert: {}, removed: [] }, paths: { upsert: {}, removed: [] } })

function normalizeSection(section) {
  const upsert = {}
  const removed = []
  if (isObject(section)) {
    if (isObject(section.upsert)) {
      for (const [id, item] of Object.entries(section.upsert)) {
        if (isObject(item) && item.id === id) upsert[id] = item
      }
    }
    if (Array.isArray(section.removed)) {
      for (const id of section.removed) if (typeof id === 'string' && id && !removed.includes(id)) removed.push(id)
    }
  }
  return { upsert, removed }
}

/** Normalise an overrides object into the full shape. Never throws: anything corrupt becomes empty. */
export function parseOverrides(data) {
  let parsed = data
  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data)
    } catch {
      parsed = null
    }
  }
  if (!isObject(parsed)) return emptyOverrides()
  return { courses: normalizeSection(parsed.courses), paths: normalizeSection(parsed.paths) }
}

// The overrides applied at this page load, and their server version.
let loaded = emptyOverrides()
let loadedVersion = null

/** Set the overrides to apply. Must run before courses.js / paths.js are imported. */
export function setOverrides(data, version = null) {
  loaded = parseOverrides(data)
  loadedVersion = typeof version === 'number' ? version : null
}

export const readOverrides = () => loaded
export const getOverridesVersion = () => loadedVersion

/**
 * Fetch GET /api/catalog/overrides. Never throws: on any failure the bundled
 * data is used. Resolves to true when the server's overrides were applied.
 */
export async function loadCatalogOverrides({ timeoutMs = 4000 } = {}) {
  try {
    const data = await api('/api/catalog/overrides', { timeoutMs })
    setOverrides(data, data?.version)
    return true
  } catch (err) {
    if (IS_DEV && err?.code !== 'NETWORK') console.warn('[linkbery] could not load the catalogue overrides:', err?.message)
    return false
  }
}

/**
 * Apply one section ({ upsert, removed }) to an original list of records with
 * an `id`. Edited records keep their position, added ones are appended, and
 * removed ids are dropped. `isValid(record)` returns true for usable records;
 * invalid upserts are skipped (the original stays).
 */
export function mergeSection(original, section, isValid = () => true, label = 'item') {
  const { upsert, removed } = section ?? { upsert: {}, removed: [] }
  const removedSet = new Set(removed)
  const ok = (item) => {
    let valid = false
    try {
      valid = isValid(item)
    } catch {
      valid = false
    }
    if (!valid && IS_DEV) console.warn(`[linkbery] skipped an invalid admin override for ${label} "${item?.id}".`)
    return valid
  }
  const originalIds = new Set()
  const out = []
  for (const item of original) {
    originalIds.add(item.id)
    if (removedSet.has(item.id)) continue
    const replacement = upsert[item.id]
    out.push(replacement && ok(replacement) ? replacement : item)
  }
  for (const [id, item] of Object.entries(upsert)) {
    if (originalIds.has(id) || removedSet.has(id)) continue
    if (ok(item)) out.push(item)
  }
  return out
}
