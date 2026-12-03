import { Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import AfreshCounter from '../components/diet/AfreshCounter.jsx'
import FoodCard from '../components/diet/FoodCard.jsx'
import FoodForm from '../components/diet/FoodForm.jsx'
import MealSelector from '../components/diet/MealSelector.jsx'
import TodaysDiet from '../components/diet/TodaysDiet.jsx'
import { EmptyState, ErrorState, LoadingState } from '../components/common/StatusState.jsx'
import Toast from '../components/common/Toast.jsx'
import { api, getTodayKey } from '../lib/api.js'
import { useToast } from '../lib/useToast.js'
import { isValidDateKey } from '../lib/dateKey.js'
import { filterFoods } from '../lib/foodSearch.js'

export default function DietFood() {
  const [foods, setFoods] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [diet, setDiet] = useState({ entries: [], meals: {}, totals: {} })
  const [selectedFoodIds, setSelectedFoodIds] = useState([])
  const [isLoading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editingFood, setEditingFood] = useState(null)
  const [isSaving, setSaving] = useState(false)
  const [isAdding, setAdding] = useState(false)
  const [selectedMeal, setSelectedMeal] = useState('')
  const [showMealSelector, setShowMealSelector] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [selectedDate, setSelectedDate] = useState(getTodayKey())
  const [afreshCount, setAfreshCount] = useState(0)
  const [isSavingAfresh, setSavingAfresh] = useState(false)
  const { toastMessage, showToast } = useToast()

  const addedFoodIds = useMemo(
    () => new Set((diet.entries || []).map((entry) => entry.food)),
    [diet.entries]
  )

  async function loadPage(dateKey = selectedDate) {
    setError('')
    setLoading(true)

    try {
      const [foodList, todayDiet, dailyStats] = await Promise.all([
        api.getFoods(),
        api.getTodayDiet(dateKey),
        api.getDailyStats(dateKey)
      ])
      setFoods(foodList)
      setDiet(todayDiet)
      setAfreshCount(dailyStats.afreshCount || 0)
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPage(selectedDate)
  }, [selectedDate])

  function toggleFood(id) {
    setSelectedFoodIds((current) =>
      current.includes(id) ? current.filter((foodId) => foodId !== id) : [...current, id]
    )
  }

  function startAddFood() {
    setEditingFood(null)
    setShowForm(true)
  }

  function startEditFood(food) {
    setEditingFood(food)
    setShowForm(true)
  }

  async function saveFood(foodPayload) {
    setSaving(true)
    setError('')

    try {
      const wasEditing = Boolean(editingFood)
      const savedFood = editingFood
        ? await api.updateFood(editingFood._id, foodPayload)
        : await api.createFood(foodPayload)

      setFoods((current) =>
        editingFood
          ? current.map((food) => (food._id === savedFood._id ? savedFood : food))
          : [...current, savedFood]
      )
      setShowForm(false)
      setEditingFood(null)
      await loadPage(selectedDate)
      showToast(wasEditing ? 'Food updated successfully' : 'Food added successfully')
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function deleteFood(id) {
    setError('')

    try {
      await api.deleteFood(id)
      setFoods((current) => current.filter((food) => food._id !== id))
      setSelectedFoodIds((current) => current.filter((foodId) => foodId !== id))
    } catch (deleteError) {
      setError(deleteError.message)
    }
  }

  function openMealSelector(foodIds = selectedFoodIds) {
    setSelectedFoodIds(foodIds)
    setShowMealSelector(true)
  }

  async function addToDiet() {
    setAdding(true)
    setError('')

    try {
      const todayDiet = await api.addTodayFoods({
        dateKey: selectedDate,
        meal: selectedMeal,
        foodIds: selectedFoodIds
      })
      setDiet(todayDiet)
      setSelectedFoodIds([])
      setShowMealSelector(false)
      setSelectedMeal('')
    } catch (addError) {
      setError(addError.message)
    } finally {
      setAdding(false)
    }
  }

  async function updateQuantity(entryId, quantityAmount) {
    setUpdatingId(entryId)
    setError('')

    try {
      await api.updateDietQuantity(entryId, quantityAmount)
      setDiet(await api.getTodayDiet(selectedDate))
    } catch (quantityError) {
      setError(quantityError.message)
    } finally {
      setUpdatingId('')
    }
  }

  async function removeEntry(entryId) {
    setUpdatingId(entryId)
    setError('')

    try {
      await api.removeDietEntry(entryId)
      setDiet(await api.getTodayDiet(selectedDate))
    } catch (removeError) {
      setError(removeError.message)
    } finally {
      setUpdatingId('')
    }
  }

  async function changeAfresh(delta) {
    setSavingAfresh(true)
    setError('')

    try {
      const stats = await api.saveDailyStats({ dateKey: selectedDate, afreshCountDelta: delta })
      setAfreshCount(stats.afreshCount || 0)
    } catch (afreshError) {
      setError(afreshError.message)
    } finally {
      setSavingAfresh(false)
    }
  }

  const visibleFoods = useMemo(() => filterFoods(foods, searchQuery), [foods, searchQuery])

  if (isLoading) {
    return <LoadingState label="Loading Diet Food..." />
  }

  return (
    <div className="space-y-6">
      <Toast message={toastMessage} />
      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card md:flex-row md:items-center md:justify-between md:p-8">
        <div>
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-accent">Diet Library</p>
          <h1 className="mt-2 text-3xl font-extrabold text-navy">My Regular Foods</h1>
          <p className="mt-2 max-w-2xl text-sm font-semibold leading-6 text-slate-500">
            Tick the foods eaten today, choose a meal, and add them to Today's Diet.
          </p>
        </div>
        <button
          type="button"
          onClick={startAddFood}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-5 py-3 text-sm font-extrabold text-white shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Add Food
        </button>
      </section>

      {error && <ErrorState message={error} />}

      {showForm && (
        <FoodForm
          editingFood={editingFood}
          isSaving={isSaving}
          onCancel={() => {
            setShowForm(false)
            setEditingFood(null)
          }}
          onSave={saveFood}
        />
      )}

      <section className="dashboard-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-navy">Today's Diet</h2>
            <label className="mt-3 flex flex-col gap-2 text-sm font-bold text-slate-700 sm:flex-row sm:items-center">
              Date:
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => {
                  // Ignore a cleared/invalid field: keep the current date and selection.
                  if (!isValidDateKey(event.target.value)) {
                    return
                  }
                  setSelectedDate(event.target.value)
                  setSelectedFoodIds([])
                  setShowMealSelector(false)
                  setSelectedMeal('')
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold outline-none focus:border-accent sm:w-auto"
              />
            </label>
            <p className="mt-3 text-base font-extrabold text-navy">
              Selected today: {selectedFoodIds.length} foods
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={selectedFoodIds.length === 0}
              onClick={() => openMealSelector()}
              className="rounded-xl bg-accent px-5 py-3 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              Add Selected Foods
            </button>
            <button
              type="button"
              onClick={() => setSelectedFoodIds([])}
              className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-extrabold text-slate-700 hover:bg-slate-100"
            >
              Clear Selection
            </button>
          </div>
        </div>
      </section>

      <AfreshCounter count={afreshCount} onChange={changeAfresh} isSaving={isSavingAfresh} />

      {showMealSelector && (
        <MealSelector
          selectedMeal={selectedMeal}
          onMealChange={setSelectedMeal}
          onConfirm={addToDiet}
          onCancel={() => setShowMealSelector(false)}
          isAdding={isAdding}
        />
      )}

      {foods.length > 0 && (
        <section className="dashboard-card p-4">
          <label className="flex flex-col gap-2 text-sm font-bold text-slate-700">
            Search foods
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="e.g. chapathi, dosa, breakfast"
                autoComplete="off"
                enterKeyHint="search"
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-10 font-semibold outline-none focus:border-accent"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </span>
          </label>
          {searchQuery.trim() && (
            <p className="mt-2 text-xs font-semibold text-slate-500" aria-live="polite">
              Showing {visibleFoods.length} of {foods.length} foods
            </p>
          )}
        </section>
      )}

      {foods.length === 0 ? (
        <EmptyState title="No regular foods yet" message="Use Add Food to create your first reusable food." />
      ) : visibleFoods.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            title={`No foods match "${searchQuery.trim()}"`}
            message="Try another word, or use Add Food to create it."
          />
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-extrabold text-slate-700 hover:bg-slate-100"
          >
            Clear search
          </button>
        </div>
      ) : (
        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleFoods.map((food) => (
            <FoodCard
              key={food._id}
              food={food}
              checked={selectedFoodIds.includes(food._id)}
              alreadyAdded={addedFoodIds.has(food._id)}
              onToggle={toggleFood}
              onEdit={startEditFood}
              onDelete={deleteFood}
              onQuickAdd={(id) => openMealSelector([id])}
            />
          ))}
        </section>
      )}

      <TodaysDiet
        diet={diet}
        updatingId={updatingId}
        onQuantityChange={updateQuantity}
        onRemove={removeEntry}
      />
    </div>
  )
}
