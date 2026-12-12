import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GROSOR, lineasDe, type Marca } from './anotaciones'
import { Icono } from './Iconos'
import { LienzoZonas, puntosSvg } from './LienzoZonas'
import './Anotar.css'

/** Lo más que mide de lado la imagen que se manda: una foto de 12 megapíxeles marcada no necesita llegar entera. */
const LADO_MAXIMO = 2560
/** El borde oscuro alrededor de cada trazo, en píxeles de pantalla: sin él, el rojo se pierde sobre una imagen roja. */
const HALO = 2.5

/** El color que vale una variable de la paleta ahora mismo (cambia con el tema), como lo entiende un `canvas`. */
function colorDe(variable: string): string {
  const sonda = document.createElement('span')
  sonda.style.color = `var(${variable})`
  document.body.append(sonda)
  const color = getComputedStyle(sonda).color
  sonda.remove()
  return color
}

/**
 * Dibujar sobre una imagen adjunta antes de mandarla (como en T3 Code): un trazo a mano o una flecha para señalar «esto».
 * Las marcas se guardan en porcentaje de la imagen (`anotaciones.ts`) y solo al «Usar así» se pintan sobre ella, a su
 * tamaño de verdad; lo que devuelve reemplaza al adjunto.
 */
export function Anotar({ src, onUsar, onCerrar }: { src: string; onUsar(imagen: Blob): Promise<void>; onCerrar(): void }) {
  const [marcas, setMarcas] = useState<Marca[]>([])
  const [herramienta, setHerramienta] = useState<Marca['tipo']>('trazo')
  // Lo que mide la imagen como se ve: de ahí salen la punta de las flechas y el grosor con que se pinta al final.
  const [caja, setCaja] = useState({ ancho: 0, alto: 0 })
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const img = useRef<HTMLImageElement>(null)
  const raiz = useRef<HTMLDivElement>(null)

  // El foco sale del campo de detrás: un Enter aquí no debe mandar el mensaje a medio dibujar.
  useEffect(() => raiz.current?.focus(), [])

  useEffect(() => {
    const el = img.current!
    const ojo = new ResizeObserver(() => setCaja({ ancho: el.clientWidth, alto: el.clientHeight }))
    ojo.observe(el)
    return () => ojo.disconnect()
  }, [])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCerrar()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        // Deshace la última marca, no lo escrito en el campo de detrás.
        e.preventDefault()
        e.stopPropagation()
        setMarcas((m) => m.slice(0, -1))
      }
    }
    addEventListener('keydown', tecla, true)
    return () => removeEventListener('keydown', tecla, true)
  }, [onCerrar])

  async function usar() {
    const el = img.current
    if (!el || !marcas.length || guardando || !caja.ancho) return
    setGuardando(true)
    setError('')
    try {
      const escala = Math.min(1, LADO_MAXIMO / Math.max(el.naturalWidth, el.naturalHeight))
      const lienzo = document.createElement('canvas')
      lienzo.width = Math.round(el.naturalWidth * escala)
      lienzo.height = Math.round(el.naturalHeight * escala)
      const c = lienzo.getContext('2d')
      if (!c) throw new Error('No se pudo preparar la imagen para dibujar.')
      c.drawImage(el, 0, 0, lienzo.width, lienzo.height)
      // La imagen entera mide `k` veces lo que se ve: lo dibujado se pinta igual de grueso que en pantalla.
      const k = lienzo.width / caja.ancho
      c.lineCap = c.lineJoin = 'round'
      const capas = [
        [colorDe('--bg'), (GROSOR + HALO * 2) * k],
        [colorDe('--bad'), GROSOR * k]
      ] as const
      for (const marca of marcas) {
        const lineas = lineasDe(marca, caja.ancho, caja.alto)
        for (const [color, grosor] of capas) {
          c.strokeStyle = color
          c.lineWidth = grosor
          for (const linea of lineas) {
            c.beginPath()
            linea.forEach((p, i) => c[i ? 'lineTo' : 'moveTo']((p.x * lienzo.width) / 100, (p.y * lienzo.height) / 100))
            c.stroke()
          }
        }
      }
      // Una foto sigue siendo JPEG (en PNG pesaría varias veces más); una captura, PNG, que no emborrona el texto.
      const original = await fetch(src).then((r) => r.blob()).catch(() => null)
      const tipo = original?.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
      const imagen = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, tipo, 0.92))
      if (!imagen) throw new Error('No se pudo guardar la imagen con lo dibujado.')
      await onUsar(imagen)
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setGuardando(false)
    }
  }

  // En el `body`, no dentro del compositor: con el tema Cristal su fondo es un filtro, y una capa fija se quedaría
  // encerrada en su caja.
  return createPortal(
    <div ref={raiz} tabIndex={-1} className="anotar" role="dialog" aria-modal="true" aria-label="Dibujar sobre la imagen">
      <div className="anotar-marco">
        <img ref={img} src={src} alt="" draggable={false} />
        <LienzoZonas
          className="anotar-capa"
          etiqueta={herramienta === 'flecha' ? 'Arrastra para dibujar una flecha' : 'Arrastra para dibujar sobre la imagen'}
          herramienta={herramienta}
          habilitado={!guardando}
          abierta
          recta={herramienta === 'flecha'}
          onZona={(puntos) => setMarcas((m) => [...m, { tipo: herramienta, puntos }])}
        >
          {marcas.map((marca, i) => {
            const lineas = lineasDe(marca, caja.ancho, caja.alto)
            return (
              <g key={i}>
                {lineas.map((l, j) => (
                  <polyline key={`halo-${j}`} className="anotar-halo" points={puntosSvg(l)} vectorEffect="non-scaling-stroke" />
                ))}
                {lineas.map((l, j) => (
                  <polyline key={`tinta-${j}`} className="anotar-tinta" points={puntosSvg(l)} vectorEffect="non-scaling-stroke" />
                ))}
              </g>
            )
          })}
        </LienzoZonas>
      </div>
      <div className="anotar-barra" role="toolbar" aria-label="Herramientas para dibujar">
        <button type="button" aria-pressed={herramienta === 'trazo'} onClick={() => setHerramienta('trazo')}>
          <Icono de="lapiz" className="icon-trazo" />
          Trazo
        </button>
        <button type="button" aria-pressed={herramienta === 'flecha'} onClick={() => setHerramienta('flecha')}>
          <Icono de="flecha" className="icon-trazo" />
          Flecha
        </button>
        <button type="button" disabled={!marcas.length || guardando} title="Deshacer la última marca (Ctrl+Z)" onClick={() => setMarcas((m) => m.slice(0, -1))}>
          <Icono de="deshacer" className="icon-trazo" />
          Deshacer
        </button>
        <span className="spacer" />
        {error && <span className="bad small">{error}</span>}
        <button type="button" disabled={guardando} onClick={onCerrar}>
          Cancelar
        </button>
        <button type="button" className="anotar-usar" disabled={!marcas.length || guardando} onClick={() => void usar()}>
          <Icono de="palomita" className="icon-trazo" />
          {guardando ? 'Guardando…' : 'Usar así'}
        </button>
      </div>
    </div>,
    document.body
  )
}
