// Session cookie (JWT { sub, v }) and the requireUser / requireAdmin /
// optionalUser middleware (API.md section 2, "Auth").
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { User } from '../models/User.js'
import { forbidden, unauthenticated } from './errors.js'

export const COOKIE_NAME = 'linkbery_session'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export function createAuth(config) {
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' }

  function issueCookie(res, user) {
    const token = jwt.sign({ sub: String(user._id), v: user.tokenVersion ?? 0 }, config.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: Math.floor(MAX_AGE_MS / 1000),
    })
    res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: MAX_AGE_MS })
  }

  function clearCookie(res) {
    res.clearCookie(COOKIE_NAME, cookieOptions)
  }

  /** The user for this request's cookie, or null (invalid, expired or revoked tokens count as logged out). */
  async function userFromRequest(req) {
    const token = req.cookies?.[COOKIE_NAME]
    if (!token || typeof token !== 'string') return null
    let payload
    try {
      payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] })
    } catch {
      return null
    }
    if (!payload || typeof payload.sub !== 'string' || !mongoose.isValidObjectId(payload.sub)) return null
    const user = await User.findById(payload.sub)
    if (!user || (user.tokenVersion ?? 0) !== payload.v) return null
    return user
  }

  async function optionalUser(req, res, next) {
    req.user = await userFromRequest(req)
    next()
  }

  async function requireUser(req, res, next) {
    req.user = await userFromRequest(req)
    if (!req.user) throw unauthenticated()
    next()
  }

  async function requireAdmin(req, res, next) {
    req.user = await userFromRequest(req)
    if (!req.user) throw unauthenticated()
    if (req.user.role !== 'admin') throw forbidden('Only Linkbery admins can do that.')
    next()
  }

  return { issueCookie, clearCookie, optionalUser, requireUser, requireAdmin }
}
