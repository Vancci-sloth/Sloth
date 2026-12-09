import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Estado {
  error: Error | null
}

/** Atrapa errores de render en la interfaz para no dejar la app en pantalla blanca. */
export class ErrorBoundary extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { error: null }

  static getDerivedStateFromError(error: Error): Estado {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error en la interfaz de La Fábrica:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ padding: 32, maxWidth: 520, margin: '48px auto', color: 'var(--text)', fontFamily: 'inherit' }}>
        <h1 style={{ margin: '0 0 10px', fontSize: 20 }}>Algo falló en la pantalla</h1>
        <p style={{ margin: '0 0 16px', color: 'var(--muted)', lineHeight: 1.5 }}>{this.state.error.message || 'Ocurrió un error inesperado.'}</p>
        <button type="button" className="primary" onClick={() => location.reload()}>
          Recargar La Fábrica
        </button>
      </div>
    )
  }
}
