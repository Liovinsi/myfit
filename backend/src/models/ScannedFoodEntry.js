import mongoose from 'mongoose'

// A user-confirmed AI food scan. Only the confirmed text and numbers are
// stored: never the image, base64 data or the raw AI response.
//
// Each item also gets a linked DietEntry (same pattern as Daily Routine
// extras), and those DietEntry rows are what every existing calorie/protein
// total reads. This document is the confirmation record and the duplicate
// guard (unique clientId).
const scannedItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    portion: { type: String, required: true, trim: true, maxlength: 60 },
    calories: { type: Number, required: true, min: 0, max: 3000 },
    protein: { type: Number, required: true, min: 0, max: 300 },
    carbs: { type: Number, required: true, min: 0, max: 300 },
    fat: { type: Number, required: true, min: 0, max: 300 },
    dietEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'DietEntry', index: true },
    // Set when the linked DietEntry is deleted from the food log.
    removedAt: { type: Date, default: null }
  },
  { _id: false }
)

const scannedFoodEntrySchema = new mongoose.Schema(
  {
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
    meal: {
      type: String,
      required: true,
      enum: ['Breakfast', 'Lunch', 'Mid Lunch', 'Evening Snack', 'Dinner', 'Snack', 'Other']
    },
    items: {
      type: [scannedItemSchema],
      validate: [(items) => items.length >= 1 && items.length <= 15, 'items must contain 1 to 15 foods']
    },
    totals: {
      calories: { type: Number, required: true, min: 0 },
      protein: { type: Number, required: true, min: 0 },
      carbs: { type: Number, required: true, min: 0 },
      fat: { type: Number, required: true, min: 0 }
    },
    // 'saving' while linked DietEntry rows are being created, 'saved' after.
    status: {
      type: String,
      enum: ['saving', 'saved'],
      default: 'saving'
    }
  },
  { timestamps: true }
)

export default mongoose.model('ScannedFoodEntry', scannedFoodEntrySchema)
