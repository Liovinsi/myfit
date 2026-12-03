import Food from '../models/Food.js'
import SeedState from '../models/SeedState.js'
import { proteinFoodPayloads } from './proteinFoods.js'
import { OLD_STARTER_NAMES, regularFoodPayloads, STARTER_NOTE } from './regularFoods.js'

// Starter data is seeded ONCE per item. After that the food belongs to the
// user: a later restart never updates, re-creates or deletes it, even if the
// user edited, renamed or deleted it. What has been seeded is recorded in the
// `seedstates` collection.
export const SEED_SETS = [
  { key: 'regularFoods', payloads: regularFoodPayloads },
  { key: 'proteinFoods', payloads: proteinFoodPayloads }
]

const MIGRATIONS_KEY = 'migrations'

// One-time data fixes that earlier versions re-ran on every start.
export const MIGRATIONS = [
  {
    id: 'remove-old-starter-foods-v1',
    run: () => Food.deleteMany({ name: { $in: OLD_STARTER_NAMES }, notes: STARTER_NOTE })
  },
  {
    // Only fills fields that are missing; never touches a value the user set
    // (including an explicit 0).
    id: 'backfill-missing-carbs-fat-v1',
    run: async () => {
      await Food.updateMany({ 'nutrition.carbs': { $exists: false } }, { $set: { 'nutrition.carbs': 0 } })
      await Food.updateMany({ 'nutrition.fat': { $exists: false } }, { $set: { 'nutrition.fat': 0 } })
    }
  }
]

function ignoreDuplicateKey(error) {
  if (error?.code !== 11000) {
    throw error
  }
}

// Creates the state document for `key` if it does not exist yet.
async function ensureState(key, fields) {
  await SeedState.updateOne({ key }, { $setOnInsert: { key, ...fields } }, { upsert: true }).catch(ignoreDuplicateKey)
  return SeedState.findOne({ key }).lean()
}

async function runMigrations() {
  const state = await ensureState(MIGRATIONS_KEY, {})
  const applied = []

  for (const migration of MIGRATIONS) {
    if (state.migrations.includes(migration.id)) {
      continue
    }

    await migration.run()
    await SeedState.updateOne({ key: MIGRATIONS_KEY }, { $addToSet: { migrations: migration.id } })
    applied.push(migration.id)
  }

  return applied
}

async function seedSet({ key, payloads }, { existingInstall }) {
  const starters = payloads()

  // Upgrading a database that was seeded by the old (every-start) seeder:
  // record every starter as already seeded and insert nothing, so foods the
  // user deleted or renamed are not brought back.
  const state = await ensureState(key, { names: existingInstall ? starters.map((food) => food.name) : [] })
  const seeded = new Set(state.names)
  const inserted = []

  for (const food of starters) {
    if (seeded.has(food.name)) {
      continue
    }

    // $setOnInsert: if a food with this name already exists (e.g. the user
    // created one), it is left exactly as it is.
    const result = await Food.updateOne({ name: food.name }, { $setOnInsert: food }, { upsert: true }).catch(
      ignoreDuplicateKey
    )

    if (result?.upsertedCount) {
      inserted.push(food.name)
    }

    await SeedState.updateOne({ key }, { $addToSet: { names: food.name } })
  }

  return inserted
}

export async function runStartupSeeds() {
  // Decided once, before anything is written: a database that already has
  // foods but no seed state was seeded by the old seeder.
  const [hasSeedState, hasFoods] = await Promise.all([SeedState.exists({}), Food.exists({})])
  const existingInstall = !hasSeedState && Boolean(hasFoods)

  const migrations = await runMigrations()
  const inserted = {}

  for (const set of SEED_SETS) {
    inserted[set.key] = await seedSet(set, { existingInstall })
  }

  const insertedCount = Object.values(inserted).reduce((sum, names) => sum + names.length, 0)

  if (existingInstall) {
    console.log('Seed: existing database detected; recorded starter foods as seeded without changing any food')
  } else if (insertedCount) {
    console.log(`Seed: inserted ${insertedCount} starter food(s)`)
  }

  return { existingInstall, migrations, inserted }
}
