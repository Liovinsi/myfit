import { Home, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react'
import { Component } from 'react'

// Catches errors thrown while rendering a screen (including in effects) and
// shows a recovery screen instead of a blank white app.
//
// Props:
// - resetKey: when it changes (e.g. the route), the error is cleared.
// - onGoHome: how "Go to Dashboard" navigates.
// - fullScreen: layout for the top-level, last-resort boundary.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
    this.reset = this.reset.bind(this)
    this.goHome = this.goHome.bind(this)
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('MyFit: a screen failed to render', error, info?.componentStack)
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.reset()
    }
  }

  reset() {
    this.setState({ error: null })
  }

  goHome() {
    this.reset()
    if (this.props.onGoHome) {
      this.props.onGoHome()
    } else {
      window.location.assign('/')
    }
  }

  render() {
    const { error } = this.state

    if (!error) {
      return this.props.children
    }

    return <ErrorFallback error={error} fullScreen={this.props.fullScreen} onRetry={this.reset} onGoHome={this.goHome} />
  }
}

function ErrorFallback({ error, fullScreen, onRetry, onGoHome }) {
  const buttonBase =
    'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition focus:outline-none focus:ring-2 focus:ring-navy/30'

  return (
    <div className={fullScreen ? 'flex min-h-screen items-center justify-center bg-slate-50 p-4' : ''}>
      <section
        role="alert"
        className="mx-auto w-full max-w-lg rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-card"
      >
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
          <TriangleAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-extrabold text-navy">Something went wrong on this screen</h2>
        <p className="mt-2 text-sm font-semibold leading-6 text-slate-500">
          Your saved data is safe. Try again, go back to the Dashboard, or reload the app.
        </p>

        {import.meta.env.DEV && error?.message && (
          <pre className="mt-4 overflow-x-auto rounded-xl bg-slate-100 p-3 text-left text-xs text-slate-600">
            {String(error.message)}
          </pre>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button type="button" onClick={onRetry} className={`${buttonBase} bg-navy text-white hover:bg-navy/90`}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className={`${buttonBase} border border-slate-200 bg-white text-navy hover:bg-slate-50`}
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Go to Dashboard
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={`${buttonBase} border border-slate-200 bg-white text-navy hover:bg-slate-50`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reload app
          </button>
        </div>
      </section>
    </div>
  )
}
