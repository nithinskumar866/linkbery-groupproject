import { useCallback, useSyncExternalStore } from 'react'
import * as planner from '../lib/planner.js'

// plans is a stable object reference between changes (see lib/planner.js).
// savePlan / deletePlan throw for guests; buildSchedule works for everyone.
export function usePlans() {
  const plans = useSyncExternalStore(planner.subscribePlans, planner.getPlans, planner.getPlans)
  const getPlan = useCallback((pathId) => plans[pathId] ?? null, [plans])
  return { plans, getPlan, savePlan: planner.savePlan, deletePlan: planner.deletePlan }
}
