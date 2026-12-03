import mongoose from 'mongoose'

// Remembers which starter data has already been seeded, so seeding runs once
// per starter item and never overwrites, re-creates or deletes user data on a
// later restart. One document per seed set (e.g. "regularFoods") and one
// "migrations" document for one-time data fixes.
const seedStateSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    // Starter names already seeded (or deliberately skipped) for this set.
    names: {
      type: [String],
      default: []
    },
    // One-time migrations already applied (only on the "migrations" doc).
    migrations: {
      type: [String],
      default: []
    }
  },
  { timestamps: true }
)

export default mongoose.model('SeedState', seedStateSchema)
