import mongoose from 'mongoose'

// Lifecycle logging (messages only, never the URI) so Render logs show when
// the driver drops and regains the Atlas connection after the initial connect.
mongoose.connection.on('disconnected', () => console.warn('MongoDB disconnected'))
mongoose.connection.on('reconnected', () => console.log('MongoDB reconnected'))
mongoose.connection.on('error', (error) => console.error('MongoDB connection error:', error.message))

export async function connectDB() {
  const mongoUri = process.env.MONGODB_URI

  if (!mongoUri) {
    console.error(
      'MONGODB_URI is not set. Backend will start without a database connection; all database routes will return 503.'
    )
    return
  }

  try {
    await mongoose.connect(mongoUri)
    console.log('MongoDB connected')
  } catch (error) {
    console.error('MongoDB connection failed:', error.message)
    throw error
  }
}
