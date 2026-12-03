import { todayDateKey } from './dateKey.js'

// India-time "today" (see utils/dateKey.js); re-exported for existing imports.
export { todayDateKey }

export function calculateNutrition(food, quantityAmount) {
  const ratio = quantityAmount / food.defaultQuantity.amount

  return {
    calories: roundNutrition(food.nutrition.calories * ratio),
    protein: roundNutrition(food.nutrition.protein * ratio),
    fiber: roundNutrition(food.nutrition.fiber * ratio),
    carbs: roundNutrition((food.nutrition.carbs || 0) * ratio),
    fat: roundNutrition((food.nutrition.fat || 0) * ratio),
    sugar: roundNutrition((food.nutrition.sugar || 0) * ratio),
    caffeine: roundNutrition((food.nutrition.caffeine || 0) * ratio)
  }
}

export function roundNutrition(value) {
  return Math.round((Number(value) || 0) * 10) / 10
}

export function dateKeyFromRequest(req) {
  return req.query.date || req.body?.dateKey || todayDateKey()
}
