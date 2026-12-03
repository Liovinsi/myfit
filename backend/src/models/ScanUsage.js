import mongoose from 'mongoose'

// One tiny document per India-time day counting AI food scans. Kept in
// MongoDB (not memory) so the daily cap survives Render restarts/sleeps.
const scanUsageSchema = new mongoose.Schema(
  {
    dateKey: {
      type: String,
      required: true,
      unique: true,
      match: /^\d{4}-\d{2}-\d{2}$/
    },
    count: {
      type: Number,
      required: true,
      default: 0,
      min: 0
    }
  },
  { timestamps: true }
)

export default mongoose.model('ScanUsage', scanUsageSchema)
