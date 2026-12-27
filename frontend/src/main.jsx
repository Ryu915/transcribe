import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto-mono/400.css' // the font ships with the app, so it works offline
import '@fontsource/roboto-mono/700.css'
import './index.css'
import App from './App.jsx'
import ToastProvider from './components/Toasts.jsx'
import { applyTheme, savedTheme } from './themes'

// Paint the saved theme before the first render, so the default theme never flashes
applyTheme(savedTheme())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
)
