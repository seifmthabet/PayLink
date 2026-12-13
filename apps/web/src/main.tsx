import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import { App } from './App'
import { observe } from '@nestjs/observe-browser'
import {
  ObserveErrorBoundary,
  observeRootErrorHandlers
} from "@nestjs/observe-browser/react"

const rootContainer = document.getElementById('root')

if (!rootContainer) {
  throw new Error('Root element not found')
}

const root = rootContainer

async function bootstrap() {
  if (import.meta.env.VITE_USE_MOCKS === 'true') {
    const { worker } = await import('./mocks/browser')
    await worker.start({ onUnhandledFrame: 'bypass' })
  }

  observe.init({
    publicKey: "pk_ogSeSAFeg9p1d1h7lzL7vM6y2VjE5IT5",
    tracePropagationTargets: ["http://localhost:3000"],
  });

  createRoot(root, observeRootErrorHandlers()).render(
    <StrictMode>
      <ObserveErrorBoundary fallback={<p>Something went wrong.</p>}>
        <App />
      </ObserveErrorBoundary>
    </StrictMode>,
  )
}

void bootstrap()
