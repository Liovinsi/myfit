import { Flame } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getQuoteForWeekday, weekdayName, weekdayQuotes } from '../../data/motivationQuotes.js'

export function getWeekdayQuote(date = new Date()) {
  return getQuoteForWeekday(weekdayName(date)).text
}

export default function MotivationCard() {
  const [searchParams] = useSearchParams()
  const sectionRef = useRef(null)
  // Opened from the daily quote notification: /dashboard?quote=<Weekday>
  const notificationWeekday = searchParams.get('quote')
  const fromNotification = Boolean(notificationWeekday && weekdayQuotes[notificationWeekday])
  const quote = fromNotification ? weekdayQuotes[notificationWeekday] : getQuoteForWeekday(weekdayName())

  useEffect(() => {
    if (fromNotification) {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [fromNotification])

  return (
    <section
      ref={sectionRef}
      id="daily-motivation"
      className={`relative overflow-hidden rounded-3xl bg-gradient-to-r from-navy via-navy to-accent p-6 text-white shadow-card md:p-8 ${
        fromNotification ? 'ring-4 ring-accent/40' : ''
      }`}
    >
      <div
        className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-white/10 blur-2xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-white/10 blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex items-start gap-4">
        <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white">
          <Flame className="h-6 w-6" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-xs font-extrabold uppercase tracking-[0.18em] text-white/70">
            {fromNotification ? `Daily Motivation · ${notificationWeekday}` : 'Daily Motivation'}
          </h2>
          <p className="mt-2 text-xl font-extrabold leading-snug tracking-normal text-white md:text-2xl">
            "{quote.text}"
          </p>
          {quote.author && <p className="mt-2 text-sm font-bold text-white/70">— {quote.author}</p>}
        </div>
      </div>
    </section>
  )
}
