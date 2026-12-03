// MyFit's daily motivation quotes (one per weekday). Single source of truth
// for the dashboard MotivationCard and the 07:00 daily quote notification.
// Add an `author` field to an entry to show it in both places.
export const weekdayQuotes = {
  Monday: { text: 'Nothing looks as good as healthy feels.' },
  Tuesday: { text: 'Stop wishing. Start doing.' },
  Wednesday: { text: 'Make it happen. Shock every single one of them.' },
  Thursday: { text: "Excuses don't burn calories." },
  Friday: { text: 'Small steps every day create big changes.' },
  Saturday: { text: 'Discipline today. Results tomorrow.' },
  Sunday: { text: 'Rest, reset and get ready for another week.' }
}

export function weekdayName(date = new Date()) {
  return date.toLocaleDateString('en-US', { weekday: 'long' })
}

export function getQuoteForWeekday(weekday) {
  return weekdayQuotes[weekday] ?? weekdayQuotes.Monday
}
