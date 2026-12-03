// Client-side food search for the Diet Library. The catalog is small (tens of
// foods) and already loaded, so filtering in the browser is instant and works
// offline. Every word typed must appear in the food's name or category.
// Notes are not searched: most starter foods share the same note text.

function normalize(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function filterFoods(foods, query) {
  const words = normalize(query).split(' ').filter(Boolean)

  if (words.length === 0) {
    return foods
  }

  return foods.filter((food) => {
    if (!food) {
      return false
    }

    const haystack = `${normalize(food.name)} ${normalize(food.category)}`
    return words.every((word) => haystack.includes(word))
  })
}
