// Admin overrides (CONTRACT.md section 20), stored in localStorage under
// "linkbery.admin.overrides". This module has no imports from other lib
// modules: courses.js and paths.js read it at load time, and admin.js writes it.
//
// Shape: { courses: { upsert: { [id]: Course }, removed: [id] },
//          paths:   { upsert: { [id]: Path },   removed: [id] } }

export const OVERRIDES_KEY = 'linkbery.admin.overrides'

const IS_DEV = (() => {
  try {
    return Boolean(import.meta.env?.DEV)
  } catch {
    return false
  }
})()

function storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage
  } catch {
    // Access can throw (e.g. blocked storage); treat as unavailable.
  }
  return null
}

export function readOverridesRaw() {
  try {
    return storage()?.getItem(OVERRIDES_KEY) ?? null
  } catch {
    return null
  }
}

/** The raw value when this module was first loaded (i.e. what courses.js / paths.js applied). */
export const OVERRIDES_RAW_AT_LOAD = readOverridesRaw()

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

/** Parse a stored value into the full shape. Never throws: anything corrupt becomes empty. */
export function parseOverrides(raw) {
  let parsed = null
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = null
  }
  if (!isObject(parsed)) return emptyOverrides()
  return { courses: normalizeSection(parsed.courses), paths: normalizeSection(parsed.paths) }
}

export const readOverrides = () => parseOverrides(readOverridesRaw())

export function writeOverrides(overrides) {
  const s = storage()
  if (!s) throw new Error('Saving is not available in this browser.')
  try {
    s.setItem(OVERRIDES_KEY, JSON.stringify(overrides))
  } catch {
    throw new Error('Could not save the admin changes in this browser.')
  }
}

export function clearOverrides() {
  try {
    storage()?.removeItem(OVERRIDES_KEY)
  } catch {
    // Nothing stored.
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
