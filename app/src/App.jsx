import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import About from './pages/About.jsx'
import Admin from './pages/Admin.jsx'
import AdminCourseForm from './pages/AdminCourseForm.jsx'
import AdminPathForm from './pages/AdminPathForm.jsx'
import Category from './pages/Category.jsx'
import Compare from './pages/Compare.jsx'
import Contact from './pages/Contact.jsx'
import CourseDetail from './pages/CourseDetail.jsx'
import Courses from './pages/Courses.jsx'
import EditProfile from './pages/EditProfile.jsx'
import Home from './pages/Home.jsx'
import Insights from './pages/Insights.jsx'
import Login from './pages/Login.jsx'
import NotFound from './pages/NotFound.jsx'
import Notifications from './pages/Notifications.jsx'
import PathDetail from './pages/PathDetail.jsx'
import PathPlan from './pages/PathPlan.jsx'
import Paths from './pages/Paths.jsx'
import Profile from './pages/Profile.jsx'
import PublicProfile from './pages/PublicProfile.jsx'
import Recommend from './pages/Recommend.jsx'
import Register from './pages/Register.jsx'
import Search from './pages/Search.jsx'
import ShareProfile from './pages/ShareProfile.jsx'
import SkillGap from './pages/SkillGap.jsx'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/:id" element={<CourseDetail />} />
        <Route path="category/:slug" element={<Category />} />
        <Route path="search" element={<Search />} />
        <Route path="compare" element={<Compare />} />
        <Route path="paths" element={<Paths />} />
        <Route path="paths/:id" element={<PathDetail />} />
        <Route path="paths/:id/plan" element={<PathPlan />} />
        <Route path="skill-gap" element={<SkillGap />} />
        <Route path="u/:slug" element={<PublicProfile />} />
        <Route path="recommend" element={<Recommend />} />
        <Route path="insights" element={<Insights />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route
          path="profile"
          element={
            <ProtectedRoute message="Please log in to see your profile and saved courses.">
              <Profile />
            </ProtectedRoute>
          }
        />
        <Route
          path="profile/edit"
          element={
            <ProtectedRoute message="Please log in to edit your profile.">
              <EditProfile />
            </ProtectedRoute>
          }
        />
        <Route
          path="profile/share"
          element={
            <ProtectedRoute message="Please log in to share your learning profile.">
              <ShareProfile />
            </ProtectedRoute>
          }
        />
        <Route
          path="notifications"
          element={
            <ProtectedRoute message="Please log in to see your notifications.">
              <Notifications />
            </ProtectedRoute>
          }
        />
        <Route path="admin">
          <Route
            index
            element={
              <ProtectedRoute message="Please log in to open the admin page.">
                <Admin />
              </ProtectedRoute>
            }
          />
          <Route
            path="courses/new"
            element={
              <ProtectedRoute message="Please log in to open the admin page.">
                <AdminCourseForm />
              </ProtectedRoute>
            }
          />
          <Route
            path="courses/:id"
            element={
              <ProtectedRoute message="Please log in to open the admin page.">
                <AdminCourseForm />
              </ProtectedRoute>
            }
          />
          <Route
            path="paths/new"
            element={
              <ProtectedRoute message="Please log in to open the admin page.">
                <AdminPathForm />
              </ProtectedRoute>
            }
          />
          <Route
            path="paths/:id"
            element={
              <ProtectedRoute message="Please log in to open the admin page.">
                <AdminPathForm />
              </ProtectedRoute>
            }
          />
        </Route>
        <Route path="about" element={<About />} />
        <Route path="contact" element={<Contact />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
