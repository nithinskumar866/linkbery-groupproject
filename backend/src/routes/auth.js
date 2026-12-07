// POST /api/auth/register, /login, /logout and GET /api/auth/me.
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { User, toUserDTO } from '../models/User.js'
import { AppError, conflict, parseBody } from '../middleware/errors.js'
import { emailSchema, nameSchema, passwordSchema } from '../services/validators.js'

const registerSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema() })

const INVALID_LOGIN = 'Invalid email or password'

export function authRoutes({ config, auth, limits }) {
  const router = Router()
  const isAdminEmail = (email) => config.adminEmails.includes(email)
  // Compared against when the email is unknown, so both failures take similar time.
  const dummyHash = bcrypt.hashSync('linkbery-no-such-user', config.bcryptCost)

  router.post('/register', limits.auth, async (req, res) => {
    const { name, email, password } = parseBody(registerSchema, req.body)
    if (await User.exists({ email })) {
      throw conflict('An account with this email already exists. Try logging in instead.', { email: 'An account with this email already exists.' })
    }
    const passwordHash = await bcrypt.hash(password, config.bcryptCost)
    const user = await User.create({ name, email, passwordHash, role: isAdminEmail(email) ? 'admin' : 'student' })
    auth.issueCookie(res, user)
    res.status(201).json({ user: toUserDTO(user) })
  })

  router.post('/login', limits.auth, async (req, res) => {
    const body = req.body ?? {}
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password) {
      throw new AppError('VALIDATION', 'Please enter your email and password.', {
        fields: { ...(!email && { email: 'Please enter your email address.' }), ...(!password && { password: 'Please enter your password.' }) },
      })
    }
    const user = await User.findOne({ email }).select('+passwordHash')
    const ok = await bcrypt.compare(password.slice(0, 200), user?.passwordHash ?? dummyHash)
    if (!user || !ok) throw new AppError('UNAUTHENTICATED', INVALID_LOGIN)
    if (isAdminEmail(email) && user.role !== 'admin') {
      user.role = 'admin'
      await user.save()
    }
    auth.issueCookie(res, user)
    res.json({ user: toUserDTO(user) })
  })

  router.post('/logout', (req, res) => {
    auth.clearCookie(res)
    res.status(204).end()
  })

  router.get('/me', auth.optionalUser, (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json({ user: toUserDTO(req.user) })
  })

  return router
}
