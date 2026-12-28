import React from 'react'
import ReactDOM from 'react-dom/client'
import { localStorageColorSchemeManager, MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import './index.css'
import App from './App'
import { CrashPage } from './components/CrashPage'

console.log('[renderer] main.tsx starting')

let colorSchemeManager: ReturnType<typeof localStorageColorSchemeManager> | undefined
try {
  colorSchemeManager = localStorageColorSchemeManager({
    key: 'hrs-color-scheme'
  })
} catch (error) {
  console.error('[renderer] color scheme manager failed', error)
}

window.addEventListener('error', event => {
  console.error('[renderer] window error', event.error ?? event.message)
})

window.addEventListener('unhandledrejection', event => {
  console.error('[renderer] unhandled rejection', event.reason)
})

console.log('[renderer] main.tsx loaded')

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    return { hasError: true, message }
  }

  componentDidCatch(error: unknown) {
    console.error('[renderer] app render crash', error)
  }

  render() {
    if (this.state.hasError) return <CrashPage message={this.state.message} />
    return this.props.children
  }
}

const root = document.getElementById('root')

if (!root) {
  throw new Error('Root element not found')
}

try {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <MantineProvider theme={{ respectReducedMotion: true, components: { Modal: { defaultProps: { closeButtonProps: { 'aria-label': 'Close' }, transitionProps: { transition: 'fade', duration: 160 } } } } }} colorSchemeManager={colorSchemeManager} defaultColorScheme="dark">
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </MantineProvider>
    </React.StrictMode>
  )
} catch (error) {
  console.error('[renderer] render failed', error)
  root.textContent = 'HRS Desktop did not start. Quit it and open it again.'
}
