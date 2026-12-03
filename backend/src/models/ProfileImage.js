import mongoose from 'mongoose'

// The profile photo, stored in MongoDB so it survives restarts on hosts with
// a temporary disk (Render free tier). Kept apart from Profile so GET
// /api/profile never carries the image bytes. Single-user app: one document,
// identified by `key`.
const profileImageSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'profile'
    },
    data: {
      type: Buffer,
      required: true
    },
    // Detected from the file's own bytes, never from the client's claim.
    contentType: {
      type: String,
      required: true,
      enum: ['image/jpeg', 'image/png', 'image/webp']
    },
    size: {
      type: Number,
      required: true,
      min: 1
    }
  },
  { timestamps: true }
)

export default mongoose.model('ProfileImage', profileImageSchema)
