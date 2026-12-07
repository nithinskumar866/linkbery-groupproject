import { Fragment } from 'react'

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi
const TRAILING = /[.,;:!?)\]]+$/

/**
 * Plain text with http(s) URLs turned into links. Built from React text nodes
 * and <a> elements only (no HTML injection). Line breaks are kept by CSS
 * (white-space: pre-wrap) on the container.
 */
export default function Linkify({ text }) {
  const out = []
  let last = 0
  const s = String(text ?? '')
  for (const m of s.matchAll(URL_RE)) {
    let url = m[0]
    const trail = url.match(TRAILING)?.[0] ?? ''
    if (trail) url = url.slice(0, -trail.length)
    const start = m.index
    if (start > last) out.push(s.slice(last, start))
    out.push(
      <a key={start} href={url} target="_blank" rel="noopener noreferrer nofollow">
        {url}
      </a>,
    )
    last = start + url.length
  }
  if (last < s.length) out.push(s.slice(last))
  return out.map((part, i) => (typeof part === 'string' ? <Fragment key={`t${i}`}>{part}</Fragment> : part))
}
