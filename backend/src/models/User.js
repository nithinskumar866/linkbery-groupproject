// A Linkbery account plus all of its per-user data (API.md section 3).
// Map keys are catalogue slugs (kebab-case), so they never contain "." or "$".
import mongoose from 'mongoose'

const { Schema } = mongoose

export const STATUSES = Object.freeze(['planning', 'in-progress', 'completed'])
export const NOTIFICATION_TYPES = Object.freeze(['now-free', 'price-change', 'course-removed'])
export const SHOW_KEYS = Object.freeze(['completed', 'inProgress', 'paths', 'skills', 'reviews'])
export const MAX_NOTIFICATIONS = 50

const progressSchema = new Schema(
  { status: { type: String, enum: STATUSES, required: true }, updatedAt: { type: String, default: null } },
  { _id: false },
)
const noteSchema = new Schema({ text: { type: String, required: true }, updatedAt: { type: String, default: null } }, { _id: false })
const planSchema = new Schema(
  {
    hoursPerWeek: { type: Number, required: true },
    startDate: { type: String, required: true },
    includeOptional: { type: Boolean, default: false },
    hoursOverride: { type: Map, of: Number, default: () => ({}) },
    updatedAt: { type: String, default: null },
  },
  { _id: false },
)
const watchSchema = new Schema(
  {
    price: { type: String, default: null },
    title: { type: String, default: null },
    removed: { type: Boolean, default: false },
    watchedAt: { type: String, default: null },
  },
  { _id: false },
)
const notificationSchema = new Schema({
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  courseId: { type: String, required: true },
  courseTitle: { type: String, default: '' },
  from: { type: String, default: null },
  to: { type: String, default: null },
  createdAt: { type: String, required: true },
  read: { type: Boolean, default: false },
})
const showSchema = new Schema(Object.fromEntries(SHOW_KEYS.map((k) => [k, { type: Boolean, default: true }])), { _id: false })
const publicProfileSchema = new Schema(
  {
    username: { type: String, default: null },
    enabled: { type: Boolean, default: false },
    headline: { type: String, default: '' },
    bio: { type: String, default: '' },
    show: { type: showSchema, default: () => ({}) },
  },
  { _id: false },
)

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['student', 'admin'], default: 'student' },
    avatar: { type: String, default: null },
    tokenVersion: { type: Number, default: 0 },
    saved: { type: [String], default: () => [] },
    progress: { type: Map, of: progressSchema, default: () => ({}) },
    notes: { type: Map, of: noteSchema, default: () => ({}) },
    plans: { type: Map, of: planSchema, default: () => ({}) },
    watch: { type: Map, of: watchSchema, default: () => ({}) },
    notifications: { type: [notificationSchema], default: () => [] },
    publicProfile: { type: publicProfileSchema, default: () => ({}) },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false },
)

userSchema.index({ email: 1 }, { unique: true })
// Only real usernames are unique; null means "not chosen yet".
userSchema.index(
  { 'publicProfile.username': 1 },
  { unique: true, partialFilterExpression: { 'publicProfile.username': { $type: 'string' } } },
)

export const User = mongoose.models.User ?? mongoose.model('User', userSchema)

/** Public user JSON: never includes the password hash. */
export function toUserDTO(user) {
  if (!user) return null
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    avatar: user.avatar ?? null,
    createdAt: new Date(user.createdAt).toISOString(),
  }
}
