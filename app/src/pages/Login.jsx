import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import DemoNotice from '../components/DemoNotice.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { EMAIL_RE, returnPath, usePageTitle } from '../components/utils.js'
import { AuthCard, Note } from './parts.jsx'

function validate({ email, password }) {
  const errors = {}
  if (!email.trim()) errors.email = 'Please enter your email.'
  else if (!EMAIL_RE.test(email.trim())) errors.email = 'Please enter a valid email address.'
  if (!password) errors.password = 'Please enter your password.'
  return errors
}

export default function Login() {
  usePageTitle('Log in')
  const { user, logIn } = useAuth()
  const location = useLocation()
  const [values, setValues] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const target = returnPath(location.state)
  if (user) return <Navigate to={target} replace />

  const message = location.state?.message
  const onChange = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))

  const onSubmit = async (e) => {
    e.preventDefault()
    setFormError('')
    const errs = validate(values)
    setErrors(errs)
    if (Object.keys(errs).length) {
      document.getElementById(`login-${Object.keys(errs)[0]}`)?.focus()
      return
    }
    setBusy(true)
    try {
      await logIn({ email: values.email.trim(), password: values.password })
      // The <Navigate> above takes over once the user is set.
    } catch (err) {
      setFormError(err?.message || 'Could not log in. Please try again.')
      if (err?.fields && typeof err.fields === 'object') setErrors((cur) => ({ ...cur, ...err.fields }))
      setBusy(false)
    }
  }

  return (
    <AuthCard title="Log in to Linkbery" sub="Welcome back. Your saved courses and progress are waiting.">
      {message && (
        <Note type="warn" role="status">
          {message}
        </Note>
      )}
      {formError && (
        <Note type="error" role="alert">
          {formError}
        </Note>
      )}

      <form className="pg-form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            className="input"
            autoComplete="email"
            value={values.email}
            onChange={onChange}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'login-email-err' : undefined}
            required
          />
          {errors.email && (
            <span id="login-email-err" className="field-error">
              {errors.email}
            </span>
          )}
        </div>
        <div className="field">
          <label className="field-label" htmlFor="login-password">
            Password
          </label>
          <PasswordInput
            id="login-password"
            name="password"
            autoComplete="current-password"
            value={values.password}
            onChange={onChange}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'login-password-err' : undefined}
            required
          />
          {errors.password && (
            <span id="login-password-err" className="field-error">
              {errors.password}
            </span>
          )}
        </div>
        <button type="submit" className="btn btn-primary pg-btn-block pg-btn-lg" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>

      <p className="pg-auth-switch">
        New to Linkbery?{' '}
        <Link to="/register" state={location.state}>
          Create a free account
        </Link>
      </p>
      <DemoNotice />
    </AuthCard>
  )
}
