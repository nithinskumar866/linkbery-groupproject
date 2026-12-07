import { useSyncExternalStore } from 'react'
import * as admin from '../lib/admin.js'

// courses / paths are stable arrays between changes (see lib/admin.js).
// Changes are applied to the rest of the site after a page reload (needsReload).
// Every action returns a Promise that rejects with a friendly message.
export function useAdmin() {
  const courses = useSyncExternalStore(admin.subscribeAdmin, admin.getAdminCourses, admin.getAdminCourses)
  const paths = useSyncExternalStore(admin.subscribeAdmin, admin.getAdminPaths, admin.getAdminPaths)
  const overrideCount = useSyncExternalStore(admin.subscribeAdmin, admin.getOverrideCount, admin.getOverrideCount)
  const needsReload = useSyncExternalStore(admin.subscribeAdmin, admin.needsReload, admin.needsReload)
  return {
    courses,
    paths,
    saveCourse: admin.saveCourse,
    removeCourse: admin.removeCourse,
    restoreCourse: admin.restoreCourse,
    savePath: admin.savePath,
    removePath: admin.removePath,
    restorePath: admin.restorePath,
    resetOverrides: admin.resetOverrides,
    overrideCount,
    needsReload,
    exportCoursesJson: admin.exportCoursesJson,
    exportPathsJson: admin.exportPathsJson,
    importOverrides: admin.importOverrides,
    getAdminStats: admin.getAdminStats,
  }
}
