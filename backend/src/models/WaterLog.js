import mongoose from 'mongoose'

// Individual water intake entries (quick-add buttons, notification "I Drank"
// actions). DailyStats.waterMl stays the authoritative daily total that the
// rest of the app reads; every create/update/delete here adjusts that total by
// a delta so pre-existing totals (entered before entries existed) are never
// recomputed or overwritten.
const waterLogSchema = new mongoose.Schema(
  {
    // Client-generated id. Unique so a retried sync or a notification action
    // fired twice can never create the same entry twice.
    clientId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 120
    },
    dateKey: {
      type: String,
      required: true,
      index: true,
      match: /^\d{4}-\d{2}-\d{2}$/
    },
    amountMl: {
      type: Number,
      required: true,
      min: 1,
      max: 5000
    },
    loggedAt: {
      type: Date,
      default: Date.now
    },
    source: {
      type: String,
      enum: ['quick-add', 'notification', 'manual'],
      default: 'quick-add'
    },
    // Soft delete: keeps the clientId reserved so a late retry of the original
    // create cannot resurrect an entry the user removed.
    deletedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
)

export default mongoose.model('WaterLog', waterLogSchema)
