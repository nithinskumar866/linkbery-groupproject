import { useCallback, useEffect, useRef, useState } from 'react'
import { analyzeJob } from '../lib/skillGap.js'

// analyze(text, { haveSkills }) runs one analysis; a new call (or unmounting)
// aborts the request still in flight. Errors are user-friendly messages.
export function useSkillGap() {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const controllerRef = useRef(null)

  const abort = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
  }, [])

  useEffect(() => abort, [abort])

  const analyze = useCallback(
    async (text, { haveSkills = [] } = {}) => {
      abort()
      const controller = new AbortController()
      controllerRef.current = controller
      setLoading(true)
      setError(null)
      try {
        const next = await analyzeJob(text, { haveSkills, signal: controller.signal })
        if (controllerRef.current !== controller) return null
        setResult(next)
        return next
      } catch (err) {
        if (controllerRef.current !== controller || err?.name === 'AbortError') return null
        setError(err?.message || 'Something went wrong. Please try again.')
        return null
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null
          setLoading(false)
        }
      }
    },
    [abort],
  )

  const reset = useCallback(() => {
    abort()
    setResult(null)
    setError(null)
    setLoading(false)
  }, [abort])

  return { analyze, result, loading, error, reset }
}
