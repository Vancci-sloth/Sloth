import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Desplegable } from './Desplegable'
import { subirConAviso } from './api'
import { Icono } from './Iconos'
import './Modelos3DAcciones.css'

/**
 * Los botones de «Modelos 3D» además de mirar: «Importar modelo» (un .glb hecho fuera o un modelo de Blockbench, sin
 * agente; también se suelta el archivo encima) y «Nuevo modelo» (un
 * hilo que lo modela a partir de lo que describes y, si quieres, una imagen). Las rutas están en
 * `server/modelos3d-acciones.ts`.
 */

const TOPE_MB = 300
/** Lo que se importa: un .glb, o lo de Blockbench (su .bbmodel o el .gltf que exporta). Qué es, lo mira modelos.py por dentro. */
const ACEPTA = /\.(glb|gltf|bbmodel)$/i

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** `children`: otros botones de la biblioteca, delante («Compartir todos»). */
export function Acciones3D({ tipos, onImportado, children }: { tipos: string[]; onImportado(id: string): void; children?: ReactNode }) {
  const [abierta, setAbierta] = useState(false)
  const [soltado, setSoltado] = useState<File | null>(null)
  const cerrar = () => (setAbierta(false), setSoltado(null))
  return (
    <div className="m3d-acciones">
      {children}
      <button
        className="m3d-accion"
        title="Un .glb o un modelo de Blockbench (.bbmodel, .gltf). También puedes soltar el archivo aquí."
        onClick={() => setAbierta(true)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const f = e.dataTransfer.files?.[0]
          if (f) (setSoltado(f), setAbierta(true))
        }}
      >
        <Icono de="importar" />
        Importar modelo
      </button>
      {abierta && <Importar tipos={tipos} inicial={soltado} onCerrar={cerrar} onHecho={(id) => (cerrar(), onImportado(id))} />}
    </div>
  )
}

/** Una ventana sobre la biblioteca: Esc o un clic fuera la cierran, salvo mientras trabaja. */
function Ventana({ titulo, texto, onCerrar, children }: { titulo: string; texto: string; onCerrar?: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!onCerrar) return
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  }, [onCerrar])
  return createPortal(
    <div className="m3d-velo" onClick={onCerrar}>
      <div className="m3d-modal" role="dialog" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <h2>{titulo}</h2>
        <p className="m3d-modal-texto">{texto}</p>
        {children}
      </div>
    </div>,
    document.body
  )
}

function Importar({ tipos, inicial, onCerrar, onHecho }: { tipos: string[]; inicial?: File | null; onCerrar(): void; onHecho(id: string): void }) {
  const [archivo, setArchivo] = useState<File | null>(null)
  const [nombre, setNombre] = useState('')
  const [tipo, setTipo] = useState(tipos.includes('Objetos') ? 'Objetos' : (tipos[0] ?? 'Objetos'))
  const [licencia, setLicencia] = useState('')
  const [error, setError] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  // Importado, pero con algo que se dejó fuera (un localizador, una fórmula de Molang): se dice antes de ir a verlo.
  const [hecho, setHecho] = useState<{ id: string; avisos: string[] } | null>(null)
  function elegir(f: File | null) {
    setArchivo(f)
    setError(
      f && !ACEPTA.test(f.name) ? 'Elige un .glb, un .gltf o un .bbmodel de Blockbench.' : f && f.size > TOPE_MB * 1024 * 1024 ? `Pasa de ${TOPE_MB} MB.` : ''
    )
    if (f && !nombre.trim()) setNombre(f.name.replace(ACEPTA, '').replace(/[-_]+/g, ' '))
  }
  useEffect(() => {
    if (inicial) elegir(inicial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inicial])
  async function importar() {
    if (!archivo) return
    setTrabajando(true)
    setError('')
    try {
      const q = new URLSearchParams({ nombre: nombre.trim(), categoria: tipo })
      if (licencia.trim()) q.set('licencia', licencia.trim())
      // Si la máquina ya va cargada, antes pregunta (el aviso de sobrecarga); si dicen que no, no se importa nada.
      const res = await subirConAviso(`/api/modelos3d/importar?${q}`, archivo)
      if (!res) return setTrabajando(false)
      const datos = (await res.json().catch(() => ({}))) as {
        id?: string
        error?: string
        avisos?: string[]
      }
      if (!res.ok || !datos.id) throw new Error(datos.error ?? `Sloth respondió ${res.status}.`)
      if (datos.avisos?.length) return (setHecho({ id: datos.id, avisos: datos.avisos }), setTrabajando(false))
      onHecho(datos.id)
    } catch (e) {
      setError(mensaje(e))
      setTrabajando(false)
    }
  }
  return (
    <Ventana
      titulo="Importar un modelo"
      texto="Un .glb hecho fuera de Sloth (Sketchfab, Blender…) o un modelo de Blockbench (.bbmodel, o el .gltf que exporta). Se guarda en la biblioteca con sus texturas, sus animaciones y su vista; tarda un minuto."
      onCerrar={trabajando ? undefined : onCerrar}
    >
      {hecho ? (
        <>
          <p className="m3d-modal-texto">Ya está en la biblioteca, pero hubo cosas que no se pudieron leer:</p>
          <ul className="m3d-avisos">
            {hecho.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <div className="m3d-modal-pie">
            <button className="m3d-accion principal" onClick={() => onHecho(hecho.id)}>
              Ver el modelo
            </button>
          </div>
        </>
      ) : (
        <div
          className="m3d-soltar"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (!trabajando) elegir(e.dataTransfer.files?.[0] ?? null)
          }}
        >
          <label className="m3d-campo">
            <span>Archivo (.glb, .gltf o .bbmodel; también puedes soltarlo aquí)</span>
            <input
              type="file"
              accept=".glb,.gltf,.bbmodel,model/gltf-binary,model/gltf+json"
              disabled={trabajando}
              onChange={(e) => elegir(e.target.files?.[0] ?? null)}
            />
            {archivo && <small>{archivo.name}</small>}
          </label>
          <label className="m3d-campo">
            <span>Nombre</span>
            <input value={nombre} maxLength={60} disabled={trabajando} placeholder="Caja fuerte" onChange={(e) => setNombre(e.target.value)} />
          </label>
          <label className="m3d-campo">
            <span>Tipo</span>
            <Desplegable
              campo
              nombre="Tipo"
              valor={tipo}
              disabled={trabajando}
              opciones={(tipos.length ? tipos : ['Objetos']).map((t) => ({
                value: t,
                label: t,
              }))}
              onCambio={setTipo}
            />
          </label>
          <label className="m3d-campo">
            <span>Licencia (opcional)</span>
            <input value={licencia} disabled={trabajando} placeholder="CC0, CC BY 4.0, propio…" onChange={(e) => setLicencia(e.target.value)} />
          </label>
          {error && <p className="bad small">{error}</p>}
          <div className="m3d-modal-pie">
            <button className="m3d-accion" disabled={trabajando} onClick={onCerrar}>
              Cancelar
            </button>
            <button
              className="m3d-accion principal"
              disabled={trabajando || !archivo || !nombre.trim() || !ACEPTA.test(archivo.name) || archivo.size > TOPE_MB * 1024 * 1024}
              onClick={importar}
            >
              <Icono de="importar" />
              {trabajando ? 'Importando…' : 'Importar'}
            </button>
          </div>
        </div>
      )}
    </Ventana>
  )
}
