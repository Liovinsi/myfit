import { Router } from 'express'
import mongoose from 'mongoose'

const router = Router()

const DB_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting']

// Always 200 so a Render health check never restart-loops the service while
// Atlas is briefly unreachable; the `database` field reports the real state.
router.get('/', (_req, res) => {
  res.json({
    app: 'MyFit',
    status: 'ok',
    database: process.env.MONGODB_URI
      ? DB_STATES[mongoose.connection.readyState] || 'unknown'
      : 'not-configured'
  })
})

export default router
