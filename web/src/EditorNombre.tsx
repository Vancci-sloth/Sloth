import { useState, type CSSProperties } from 'react'
import type { Autor } from '../../shared/types'
import { EFECTOS_NOMBRE, type EstiloNombre, FUENTES_NOMBRE } from '../../shared/redes-perfil'
import { Cara } from './Comunidad'
import { conEstilo, NOMBRE_EFECTO, NOMBRE_FUENTE } from './estiloNombre'
import { Icono } from './Iconos'
import './EditorNombre.css'

/**
 * Cómo se escribe tu nombre (`EstiloNombre`), en la sección «Estilo del nombre» de «Mi perfil»:
 * - `EditorNombre`, en el panel de edición: su fuente, su efecto y sus dos colores (los dos cuadritos sobre la pastilla:
 *   el de la izquierda y el de la derecha del degradado, o uno ya hecho), «Sorpréndeme» y «Dejarlo como siempre».
 * - `VistaNombre`, junto a tu tarjeta: cómo queda en los tres sitios donde sale (tu perfil, un comentario y el feed),
 *   sobre fondo oscuro o claro.
 *
 * Cada cambio va al momento a lo que editas en «Mi perfil», y se guarda o se descarta con lo demás.
 */
export const DEGRADADOS: { nombre: string; colores: [string, string] }[] = [
  { nombre: 'Aurora', colores: ['#b9aff2', '#90d6cb'] },
  { nombre: 'Brasa', colores: ['#e06c55', '#f5ab65'] },
  { nombre: 'Bosque', colores: ['#8fc177', '#90d6cb'] },
  { nombre: 'Noche', colores: ['#8cbcff', '#b9aff2'] },
  { nombre: 'Neón', colores: ['#25f4ee', '#fe2c55'] },
  { nombre: 'Atardecer', colores: ['#e87ab9', '#f5ab65'] }
]

const alAzar = <T,>(lista: readonly T[]) => lista[Math.floor(Math.random() * lista.length)]
const colorAlAzar = () => `#${[0, 0, 0].map(() => (90 + Math.floor(Math.random() * 166)).toString(16).padStart(2, '0')).join('')}`

/**
 * Los dos cuadritos de un degradado sobre su pastilla: cada uno abre el selector de su color. En horizontal (el nombre),
 * el primero es el de la izquierda; en `vertical` (la tarjeta), el de arriba.
 */
export function DosColores({ colores, onCambio, vertical }: { colores: [string, string]; onCambio(i: 0 | 1, color: string): void; vertical?: boolean }) {
  const cual = (i: number) => (vertical ? (i ? 'El color de abajo' : 'El color de arriba') : i ? 'El color de la derecha' : 'El color de la izquierda')
  return (
    <div className={`dos-colores${vertical ? ' vertical' : ''}`} style={{ '--a': colores[0], '--b': colores[1] } as CSSProperties}>
      {([0, 1] as const).map((i) => (
        <label key={i} className="dos-colores-cuadro" style={{ '--c': colores[i] } as CSSProperties} title={cual(i)}>
          <input type="color" value={colores[i]} aria-label={cual(i)} onChange={(e) => onCambio(i, e.target.value)} />
        </label>
      ))}
    </div>
  )
}

/** `onCambio` recibe cómo cambiar el estilo a partir del que haya: dos cambios seguidos (arrastrar un color) no se pisan. */
export function EditorNombre({ estilo, onCambio }: { estilo: EstiloNombre | null; onCambio(cambio: (antes: EstiloNombre) => EstiloNombre): void }) {
  const e = estilo ?? {}
  const colores = e.colores ?? DEGRADADOS[0].colores
  const poner = (parte: Partial<EstiloNombre>) => onCambio((v) => ({ ...v, ...parte }))
  const ponerColor = (i: 0 | 1, color: string) =>
    onCambio((v) => {
      const nuevos: [string, string] = [...(v.colores ?? DEGRADADOS[0].colores)]
      nuevos[i] = color
      return { ...v, colores: nuevos }
    })
  const sorpresa = () => onCambio(() => ({ fuente: alAzar(FUENTES_NOMBRE), efecto: alAzar(EFECTOS_NOMBRE), colores: Math.random() < 0.5 ? alAzar(DEGRADADOS).colores : [colorAlAzar(), colorAlAzar()] }))

  return (
    <div className="en">
      <section>
        <h3>La fuente</h3>
        <div className="en-rejilla fuentes" role="radiogroup" aria-label="La fuente">
          {FUENTES_NOMBRE.map((f) => (
            <button key={f} role="radio" aria-checked={(e.fuente ?? 'normal') === f} className="en-opcion" title={NOMBRE_FUENTE[f]} onClick={() => poner({ fuente: f })}>
              <span className={`en-muestra nombre-estilo${f === 'normal' ? '' : ` fuente-${f}`}`}>Gg</span>
              <small>{NOMBRE_FUENTE[f]}</small>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>El efecto</h3>
        <div className="en-rejilla efectos" role="radiogroup" aria-label="El efecto">
          {EFECTOS_NOMBRE.map((x) => {
            // Cada uno, dibujado con su propio efecto y con tus colores.
            const d = conEstilo({ efecto: x, colores }, 'claro')
            return (
              <button key={x} role="radio" aria-checked={(e.efecto ?? 'liso') === x} className="en-opcion" onClick={() => poner({ efecto: x })}>
                <span className={`en-muestra${d.className}`} style={d.style}>
                  {NOMBRE_EFECTO[x]}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section>
        <h3>Los colores</h3>
        <div className="en-colores">
          <DosColores colores={colores} onCambio={ponerColor} />
          <div className="en-degradados" role="group" aria-label="Degradados ya hechos">
            {DEGRADADOS.map((d) => (
              <button key={d.nombre} className="en-degradado" aria-pressed={e.colores?.join() === d.colores.join()} title={d.nombre} aria-label={d.nombre} style={{ '--a': d.colores[0], '--b': d.colores[1] } as CSSProperties} onClick={() => poner({ colores: d.colores })} />
            ))}
            <button className="com-vidrio chico" aria-pressed={!e.colores} onClick={() => poner({ colores: undefined })}>
              Sin color
            </button>
          </div>
        </div>
      </section>

      <div className="en-pie">
        <button className="com-vidrio" onClick={sorpresa}>
          <Icono de="estrella" /> Sorpréndeme
        </button>
        <button className="com-vidrio" disabled={!estilo} onClick={() => onCambio(() => ({}))}>
          Dejarlo como siempre
        </button>
      </div>
    </div>
  )
}

/** Cómo queda el nombre de `de` con ese estilo, en los tres sitios donde sale. */
export function VistaNombre({ de, estilo }: { de: Autor; estilo: EstiloNombre | null }) {
  const [fondo, setFondo] = useState<'oscuro' | 'claro'>('oscuro')
  // Sobre fondo claro el texto de alrededor es oscuro, y al revés.
  const dibujo = conEstilo(estilo, fondo === 'claro' ? 'oscuro' : 'claro')
  const nombre = de.nombre || 'Tu nombre'
  return (
    <div className={`en-vista ${fondo}`}>
      <div className="en-vista-cabeza">
        <span>Así se ve tu nombre</span>
        <button className="com-vidrio chico" onClick={() => setFondo((f) => (f === 'oscuro' ? 'claro' : 'oscuro'))}>
          <Icono de="ver" /> {fondo === 'oscuro' ? 'Sobre claro' : 'Sobre oscuro'}
        </button>
      </div>
      <div className="en-caso">
        <small>En tu perfil</small>
        <div>
          <Cara autor={de} />
          {/* Con `key`, al cambiar de fuente o de efecto el nombre entra con su fundido. */}
          <strong className={`en-nombre grande${dibujo.className}`} style={dibujo.style} key={dibujo.className}>
            {nombre}
          </strong>
        </div>
      </div>
      <div className="en-caso">
        <small>En un comentario</small>
        <div>
          <Cara autor={de} tam="chica" />
          <p>
            <strong className={`en-nombre${dibujo.className}`} style={dibujo.style}>
              {nombre}
            </strong>
            <span>Así queda cuando comentas algo.</span>
          </p>
        </div>
      </div>
      <div className="en-caso">
        <small>En el feed</small>
        <div>
          <Cara autor={de} tam="chica" />
          <strong className={`en-nombre chico${dibujo.className}`} style={dibujo.style}>
            {nombre}
          </strong>
        </div>
      </div>
    </div>
  )
}
