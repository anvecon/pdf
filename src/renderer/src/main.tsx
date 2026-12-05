import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initI18n } from './i18n'
import { loadSettings } from './state/settingsStore'
import './styles.css'

// Load the language and settings before the first render so the UI never flashes in another state.
void Promise.allSettled([initI18n(), loadSettings()]).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
})
