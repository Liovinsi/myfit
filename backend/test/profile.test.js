// Regression tests for B2: the profile photo is stored in MongoDB (not on the
// server's temporary disk), so it survives restarts. In-memory MongoDB only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, beforeEach, describe, test } from 'node:test'
import express from 'express'
import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import Profile from '../src/models/Profile.js'
import ProfileImage from '../src/models/ProfileImage.js'
import profileRoutes from '../src/routes/profileRoutes.js'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// Smallest valid images of each allowed type.
const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf00000301010018dd8db00000000049454e44ae426082',
  'hex'
)
const JPEG_BYTES = Buffer.concat([Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex'), Buffer.alloc(64, 1), Buffer.from('ffd9', 'hex')])

let mongo
let uri
let server
let baseUrl

function createApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/profile', profileRoutes)
  app.use((error, _req, res, _next) => {
    res.status(500).json({ message: error.message })
  })
  return app
}

async function upload(bytes, { type = 'image/png', filename = 'photo.png' } = {}) {
  const form = new FormData()
  form.append('image', new Blob([bytes], { type }), filename)
  const response = await fetch(`${baseUrl}/api/profile/image`, { method: 'POST', body: form })
  return { status: response.status, body: await response.json() }
}

async function getImage(url = '/api/profile/image') {
  const response = await fetch(`${baseUrl}${url}`)
  return { response, bytes: Buffer.from(await response.arrayBuffer()) }
}

async function connect() {
  await mongoose.connect(uri)
  await Promise.all([Profile.init(), ProfileImage.init()])
}

function listUploadsDir() {
  const dir = path.join(backendDir, 'uploads')
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
}

before(async () => {
  mongo = await MongoMemoryServer.create()
  uri = mongo.getUri('myfit_profile_test')
  await connect()
  server = await new Promise((resolve) => {
    const s = createApp().listen(0, '127.0.0.1', () => resolve(s))
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await mongoose.disconnect()
  await mongo.stop()
})

beforeEach(async () => {
  await Promise.all([Profile.deleteMany({}), ProfileImage.deleteMany({})])
})

describe('profile photo storage (B2)', () => {
  test('upload stores the photo in MongoDB and serves the same bytes back securely', async () => {
    const uploadsBefore = listUploadsDir()
    const { status, body } = await upload(PNG_1X1)

    assert.equal(status, 200)
    assert.match(body.imageUrl, /^\/api\/profile\/image\?v=\d+$/)
    assert.equal(await ProfileImage.countDocuments(), 1)

    const { response, bytes } = await getImage(body.imageUrl)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/png')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.match(response.headers.get('content-security-policy'), /default-src 'none'/)
    assert.match(response.headers.get('cache-control'), /immutable/)
    assert.deepEqual(bytes, PNG_1X1)

    // Nothing is written to the server's disk.
    assert.deepEqual(listUploadsDir(), uploadsBefore)
  })

  test('the photo survives a backend restart (reconnect)', async () => {
    const { body } = await upload(JPEG_BYTES, { type: 'image/jpeg', filename: 'me.jpg' })

    await mongoose.disconnect()
    await connect()

    const profile = await (await fetch(`${baseUrl}/api/profile`)).json()
    assert.equal(profile.imageUrl, body.imageUrl)
    const { response, bytes } = await getImage(profile.imageUrl)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/jpeg')
    assert.deepEqual(bytes, JPEG_BYTES)
  })

  test('a new photo replaces the old one and gets a new versioned URL', async () => {
    const first = await upload(PNG_1X1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    const second = await upload(JPEG_BYTES, { type: 'image/jpeg', filename: 'new.jpg' })

    assert.notEqual(first.body.imageUrl, second.body.imageUrl)
    assert.equal(await ProfileImage.countDocuments(), 1)
    const { bytes } = await getImage(second.body.imageUrl)
    assert.deepEqual(bytes, JPEG_BYTES)
  })

  test('an HTML file disguised as an image is rejected and nothing is stored', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>')
    const disguised = await upload(html, { type: 'image/png', filename: 'x.html' })
    assert.equal(disguised.status, 415)

    const declaredHtml = await upload(html, { type: 'text/html', filename: 'x.html' })
    assert.equal(declaredHtml.status, 415)

    // Real JPEG bytes claiming to be PNG are also rejected.
    const mismatched = await upload(JPEG_BYTES, { type: 'image/png', filename: 'x.png' })
    assert.equal(mismatched.status, 415)

    assert.equal(await ProfileImage.countDocuments(), 0)
  })

  test('a file over 1 MB is rejected', async () => {
    const big = Buffer.concat([JPEG_BYTES.subarray(0, 20), Buffer.alloc(1024 * 1024 + 1)])
    const { status, body } = await upload(big, { type: 'image/jpeg', filename: 'big.jpg' })

    assert.equal(status, 413)
    assert.equal(body.code, 'IMAGE_TOO_LARGE')
    assert.equal(await ProfileImage.countDocuments(), 0)
  })

  test('missing file returns 400 and no photo returns 404', async () => {
    const response = await fetch(`${baseUrl}/api/profile/image`, { method: 'POST' })
    assert.equal(response.status, 400)

    const { response: imageResponse } = await getImage()
    assert.equal(imageResponse.status, 404)
  })

  test('an old /uploads photo link (lost on Render) is treated as no photo', async () => {
    await Profile.create({ name: 'Vidya', imageUrl: '/uploads/profile-1700000000000.jpg' })

    const profile = await (await fetch(`${baseUrl}/api/profile`)).json()
    assert.equal(profile.imageUrl, '')
    assert.equal((await Profile.findOne().lean()).imageUrl, '')
  })

  test('GET /api/profile never includes the image bytes', async () => {
    await upload(PNG_1X1)
    const response = await fetch(`${baseUrl}/api/profile`)
    const text = await response.text()
    const profile = JSON.parse(text)

    assert.deepEqual(Object.keys(profile).sort(), ['__v', '_id', 'createdAt', 'imageUrl', 'name', 'updatedAt'])
    assert.ok(text.length < 400)
  })

  test('changing the name still works and keeps the photo', async () => {
    const { body } = await upload(PNG_1X1)
    const response = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Vidya K' })
    })
    const profile = await response.json()

    assert.equal(profile.name, 'Vidya K')
    assert.equal(profile.imageUrl, body.imageUrl)
  })
})
