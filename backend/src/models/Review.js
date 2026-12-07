// A student review of one course; one per user per course (API.md section 3).
import mongoose from 'mongoose'

const { Schema } = mongoose

const reviewSchema = new Schema(
  {
    courseId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: '' },
    body: { type: String, required: true },
    helpful: { type: [Schema.Types.ObjectId], default: () => [] },
  },
  { timestamps: true },
)

reviewSchema.index({ courseId: 1, userId: 1 }, { unique: true })
reviewSchema.index({ userId: 1, createdAt: -1 })

export const Review = mongoose.models.Review ?? mongoose.model('Review', reviewSchema)
