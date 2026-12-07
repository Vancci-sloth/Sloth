import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icono } from './Iconos'
import './BarraTienda.css'

export interface Categoria {
  nombre: string
  cuantas: number
}

interface Props<O extends string> {
  categorias: Categoria[]
  categoria: string
  filtrar: (categoria: string) => void
  buscado: string
  buscar: (texto: string) => void
  /** Qué se busca, para el texto del buscador. */
  que: string
  ordenes: readonly O[]
  orden: O
  ordenar: (orden: O) => void
  /** Botones propios del producto, al final. */
  children?: ReactNode
}

/** Categorías, buscador y orden de un catálogo: la misma barra para cada producto de la tienda. */
export function BarraTienda<O extends string>({ categorias, categoria, filtrar, buscado, buscar, que, ordenes, orden, ordenar, children }: Props<O>) {
  return (
    <div className="tbarra">
      <div className="tbarra-categorias" role="group" aria-label="Categorías">
        {categorias.map((c) => (
          <button key={c.nombre} aria-pressed={categoria === c.nombre} onClick={() => filtrar(c.nombre)}>
            {c.nombre}{categoria === c.nombre && <small>{c.cuantas}</small>}
          </button>
        ))}
      </div>
      <div className="tbarra-herramientas">
        <label>
          <Icono de="buscar" />
          <input value={buscado} placeholder={`Buscar ${que}`} aria-label={`Buscar ${que}`} onChange={(e) => buscar(e.target.value)} />
        </label>
        <MenuOrden ordenes={ordenes} orden={orden} ordenar={ordenar} />
        {children}
      </div>
    </div>
  )
}

/** El orden, en un menú propio: el del sistema no se puede vestir. */
function MenuOrden<O extends string>({ ordenes, orden, ordenar }: { ordenes: readonly O[]; orden: O; ordenar: (orden: O) => void }) {
  const [abierto, abrir] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierto) return
    caja.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    const fuera = (e: PointerEvent) => !caja.current?.contains(e.target as Node) && abrir(false)
    addEventListener('pointerdown', fuera)
    return () => removeEventListener('pointerdown', fuera)
  }, [abierto])

  function cierra() {
    abrir(false)
    caja.current?.querySelector('button')?.focus()
  }
  function tecla(e: KeyboardEvent) {
    if (!abierto) return
    // Escape cierra el menú, no la tienda.
    if (e.key === 'Escape') {
      e.stopPropagation()
      return cierra()
    }
    if (e.key === 'Tab') return abrir(false)
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const opciones = [...caja.current!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    const n = opciones.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
    opciones[(n + opciones.length) % opciones.length]?.focus()
  }

  return (
    <div ref={caja} className="tbarra-orden" onKeyDown={tecla}>
      <button aria-haspopup="menu" aria-expanded={abierto} onClick={() => abrir(!abierto)}>
        <span>Ordenar</span><b>{orden}</b><i aria-hidden="true" />
      </button>
      {abierto && (
        <div className="tbarra-menu" role="menu" aria-label="Ordenar por">
          {ordenes.map((o) => (
            <button key={o} role="menuitemradio" aria-checked={o === orden} onClick={() => { ordenar(o); cierra() }}>
              {o}{o === orden && <Icono de="palomita" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
