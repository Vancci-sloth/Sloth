// Primero: desde la web, lo que se guarda en el navegador sube a la computadora (web.ts), antes de que nada lo lea.
import { enLaWeb } from './web'
import { createRoot } from 'react-dom/client'
import { COBRAR } from '../../shared/cobro'
import { VENTA } from '../../shared/venta'
import { App } from './App'
import { ConexionWeb } from './ConexionWeb'
import { ErrorBoundary } from './ErrorBoundary'
import { Recordatorio } from './Licencia'
import { TraerSloth } from './Respaldo'
import { VentanasRemotas } from './VentanasRemotas'
import './styles.css'
// Los temas (`temas.ts`): cada uno cambia la interfaz solo bajo su atributo en la raíz, que se pone antes de dibujar.
import './temas/cristal.css'
import './temas/claro.css'
import { aplicarTema } from './temas'
import { Movimiento } from './Movimiento'

aplicarTema()

// La app que se vende recuerda, cada tantos inicios, que se puede apoyar a La Fábrica.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <Movimiento />
    {VENTA && COBRAR && <Recordatorio />}
    {/* Con la misma clave en otra computadora, ofrece traer lo de allá. */}
    <TraerSloth />
    {/* Desde la web, si se pierde la conexión con la computadora. */}
    {enLaWeb && <ConexionWeb />}
    {/* Desde la web, los inicios de sesión que se abren en la pantalla de la computadora. */}
    {enLaWeb && <VentanasRemotas />}
  </ErrorBoundary>
)
