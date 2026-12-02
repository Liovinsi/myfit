import mongoose from 'mongoose'

// How long a request may wait for an in-progress (re)connect before giving up
// with 503. Covers the window right after a Render cold start, when the HTTP
// port is already open but the Atlas connection has not finished yet.
const MONGO_WAIT_MS = Number(process.env.MONGO_WAIT_MS) || 15000

// One shared "connected" listener for every request waiting at the same time,
// instead of one listener per request.
let connectedPromise = null

function onceConnected() {
  if (!connectedPromise) {
    connectedPromise = new Promise((resolve) => {
      mongoose.connection.once('connected', () => {
        connectedPromise = null
        resolve()
      })
    })
  }
  return connectedPromise
}

function waitForConnection(timeoutMs) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  return Promise.race([onceConnected().then(() => true), timeout]).finally(() => clearTimeout(timer))
}

export async function requireMongoConnection(_req, res, next) {
  if (mongoose.connection.readyState === 1) {
    return next()
  }

  // No URI configured: the connection can never come up, so fail fast.
  if (process.env.MONGODB_URI && (await waitForConnection(MONGO_WAIT_MS))) {
    return next()
  }

  res.status(503).json({ message: 'MongoDB is not connected' })
}
