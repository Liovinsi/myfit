// Regression tests for B1: starter-food seeding must never overwrite user
// edits or restore deleted foods when the backend restarts.
// Uses an in-memory MongoDB only.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import Food from '../src/models/Food.js'
import SeedState from '../src/models/SeedState.js'
import { proteinFoodPayloads } from '../src/seed/proteinFoods.js'
import { regularFoodPayloads } from '../src/seed/regularFoods.js'
import { runStartupSeeds } from '../src/seed/runSeeds.js'

const STARTER_COUNT = regularFoodPayloads().length + proteinFoodPayloads().length
let mongo
let uri

async function connect() {
  await mongoose.connect(uri)
  await Promise.all([Food.init(), SeedState.init()])
}

// A real restart drops the connection and runs the startup seed again.
async function restartBackend() {
  await mongoose.disconnect()
  await connect()
  return runStartupSeeds()
}

before(async () => {
  mongo = await MongoMemoryServer.create()
  uri = mongo.getUri('myfit_seed_test')
  await connect()
})

after(async () => {
  await mongoose.disconnect()
  await mongo.stop()
})

beforeEach(async () => {
  await Promise.all([Food.deleteMany({}), SeedState.deleteMany({})])
})

describe('starter food seeding (B1)', () => {
  test('fresh database gets every starter food exactly once', async () => {
    const result = await runStartupSeeds()

    assert.equal(result.existingInstall, false)
    assert.equal(await Food.countDocuments(), STARTER_COUNT)
    assert.ok(await Food.findOne({ name: 'Chapathi' }))
    assert.ok(await Food.findOne({ name: 'Chicken Breast', category: 'Protein' }))
  })

  test('an edited starter food survives a restart', async () => {
    await runStartupSeeds()
    await Food.updateOne({ name: 'Chapathi' }, { $set: { 'nutrition.calories': 250, 'defaultQuantity.amount': 3 } })

    await restartBackend()
    await restartBackend()

    const chapathi = await Food.findOne({ name: 'Chapathi' }).lean()
    assert.equal(chapathi.nutrition.calories, 250)
    assert.equal(chapathi.defaultQuantity.amount, 3)
  })

  test('a deleted starter food stays deleted after a restart', async () => {
    await runStartupSeeds()
    await Food.deleteOne({ name: 'Oats' })
    await Food.deleteOne({ name: 'Whole Egg' })

    await restartBackend()

    assert.equal(await Food.findOne({ name: 'Oats' }), null)
    assert.equal(await Food.findOne({ name: 'Whole Egg' }), null)
    assert.equal(await Food.countDocuments(), STARTER_COUNT - 2)
  })

  test('a renamed starter food is not re-created under its old name', async () => {
    await runStartupSeeds()
    await Food.updateOne({ name: 'Chapathi' }, { $set: { name: 'Wheat Chapathi' } })

    await restartBackend()

    assert.equal(await Food.findOne({ name: 'Chapathi' }), null)
    assert.ok(await Food.findOne({ name: 'Wheat Chapathi' }))
  })

  test('a protein food the user set to 0 carbs and 0 fat keeps those values', async () => {
    await runStartupSeeds()
    await Food.updateOne({ name: 'Chicken Breast' }, { $set: { 'nutrition.carbs': 0, 'nutrition.fat': 0 } })

    await restartBackend()

    const chicken = await Food.findOne({ name: 'Chicken Breast' }).lean()
    assert.equal(chicken.nutrition.carbs, 0)
    assert.equal(chicken.nutrition.fat, 0)
  })

  test('upgrading an existing database (old seeder, no seed state) changes and inserts nothing', async () => {
    // State left by the old seeder: some starters edited, one deleted, plus a
    // food the user added.
    const starters = regularFoodPayloads().filter((food) => food.name !== 'Curd')
    await Food.insertMany(starters)
    await Food.updateOne({ name: 'Chapathi' }, { $set: { 'nutrition.calories': 275 } })
    await Food.create({
      name: 'My Smoothie',
      defaultQuantity: { amount: 1, unit: 'glass' },
      nutrition: { calories: 180, protein: 8, fiber: 2 }
    })
    const before = await Food.find().sort({ name: 1 }).lean()

    const result = await runStartupSeeds()

    assert.equal(result.existingInstall, true)
    assert.deepEqual(result.inserted, { regularFoods: [], proteinFoods: [] })
    assert.deepEqual(await Food.find().sort({ name: 1 }).lean(), before)
    assert.equal(await Food.findOne({ name: 'Curd' }), null)
    assert.equal(await Food.findOne({ name: 'Chicken Breast' }), null)

    // And it stays that way on every later restart.
    await restartBackend()
    assert.deepEqual(await Food.find().sort({ name: 1 }).lean(), before)
  })

  test('a user food with a starter name is never overwritten', async () => {
    await Food.create({
      name: 'Paneer',
      category: 'Protein',
      defaultQuantity: { amount: 50, unit: 'g' },
      nutrition: { calories: 150, protein: 10, fiber: 0 },
      notes: ''
    })
    // No seed state yet and foods exist -> treated as an existing install;
    // simulate a brand-new set instead by creating the state first.
    await SeedState.create({ key: 'migrations' })

    await runStartupSeeds()

    const paneer = await Food.find({ name: 'Paneer' }).lean()
    assert.equal(paneer.length, 1)
    assert.equal(paneer[0].nutrition.calories, 150)
    assert.equal(paneer[0].defaultQuantity.amount, 50)
  })

  test('running twice, or twice at the same time, never duplicates', async () => {
    await Promise.all([runStartupSeeds(), runStartupSeeds()])
    await runStartupSeeds()

    assert.equal(await Food.countDocuments(), STARTER_COUNT)
    const states = await SeedState.find().lean()
    assert.equal(states.length, 3)
    const regular = states.find((state) => state.key === 'regularFoods')
    assert.equal(regular.names.length, new Set(regular.names).size)
  })

  test('one-time migrations run once and are recorded', async () => {
    await Food.create({
      name: 'Milk',
      defaultQuantity: { amount: 200, unit: 'ml' },
      nutrition: { calories: 120, protein: 6, fiber: 0 },
      notes: 'Editable starter value.'
    })

    const first = await runStartupSeeds()
    assert.deepEqual(first.migrations, ['remove-old-starter-foods-v1', 'backfill-missing-carbs-fat-v1'])
    assert.equal(await Food.findOne({ name: 'Milk' }), null)

    // A food the user later creates with an old starter name is kept.
    await Food.create({
      name: 'Milk',
      defaultQuantity: { amount: 200, unit: 'ml' },
      nutrition: { calories: 130, protein: 7, fiber: 0 },
      notes: 'Editable starter value.'
    })
    const second = await restartBackend()
    assert.deepEqual(second.migrations, [])
    assert.ok(await Food.findOne({ name: 'Milk' }))
  })
})
