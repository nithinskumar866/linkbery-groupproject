// Admin edits on top of the bundled catalogue: a single document with _id "catalog"
// (API.md section 3). `version` increments on every change.
import mongoose from 'mongoose'

const { Schema } = mongoose

const sectionSchema = new Schema(
  { upsert: { type: Schema.Types.Mixed, default: () => ({}) }, removed: { type: [String], default: () => [] } },
  { _id: false, minimize: false },
)

const catalogOverridesSchema = new Schema(
  {
    _id: { type: String, default: 'catalog' },
    courses: { type: sectionSchema, default: () => ({}) },
    paths: { type: sectionSchema, default: () => ({}) },
    version: { type: Number, default: 0 },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { minimize: false, versionKey: false },
)

export const CatalogOverrides =
  mongoose.models.CatalogOverrides ?? mongoose.model('CatalogOverrides', catalogOverridesSchema, 'catalogoverrides')
