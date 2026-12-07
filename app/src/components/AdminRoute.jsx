import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import PageBand from './PageBand.jsx'
import ProtectedRoute from './ProtectedRoute.jsx'
import { usePageTitle } from './utils.js'

/** Friendly 403 for logged-in users who are not admins. */
function AdminsOnly() {
  usePageTitle('Admins only')
  return (
    <div className="pg-notfound">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Admin' }]}
        title="Admins only"
        desc="This part of Linkbery is for the team that looks after the course catalogue."
      />
      <div className="pg-wrap pg-page-body">
        <div className="pg-notfound-body">
          <p>
            Your account doesn’t have admin access. If a course looks wrong, let us know and we’ll fix it.
          </p>
          <div className="pg-notfound-actions">
            <Link className="btn btn-primary" to="/contact">
              Report a problem
            </Link>
            <Link className="btn btn-secondary" to="/courses">
              Browse all courses
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Logged-in admins see the page; guests go to /login; everyone else gets "Admins only". */
export default function AdminRoute({ children }) {
  const { user, isAdmin } = useAuth()
  if (!user) return <ProtectedRoute message="Please log in to open the admin page.">{children}</ProtectedRoute>
  return isAdmin ? children : <AdminsOnly />
}
