import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './theme/global.css'
import './i18n'
import { App } from './app/App'
import { config } from './config'
import { useUi } from './stores/ui'
import { applyPalette } from './theme/tokens'

applyPalette(useUi.getState().theme)

async function start() {
  // With VITE_API_MOCK=true (the default) the browser answers API calls from mock data.
  if (config.apiMock) {
    const { startMocking } = await import('./mocks/browser')
    await startMocking()
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void start()
