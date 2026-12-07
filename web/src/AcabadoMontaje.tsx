import { useEffect, useRef, useState, type RefObject } from 'react'
import { Icono } from './Iconos'
import { Picker } from './Composer'

export function MenuMontaje({ nombre, valor, valores, texto, cambiar }: {
  nombre: string; valor: number; valores: number[]; texto(n: number): string; cambiar(n: number): void
}) {
  return <Picker flotante seguirAncla className="montaje-picker" menuClassName="montaje-menu" menuWidth={184}
    etiqueta={nombre} label={texto(valor)} value={String(valor)} onChange={v => cambiar(Number(v))}
    groups={[{ label: nombre, options: valores.map(n => ({ value: String(n), label: texto(n) })) }]} />
}

export const gananciaMontaje = (t: number, dura: number, entrada: number, salida: number) =>
  Math.max(0, Math.min(1, entrada ? t / entrada : 1, salida ? (dura - t) / salida : 1))

export interface PortadaMontaje { url: string; jpeg: Blob; nombre: string }

export function AcabadoMontaje({ id, titulo, foto, video, portada, elegir, entrada, salida, cambiarEntrada, cambiarSalida, duracion }: {
  id: string; titulo: string; foto?: string; video: RefObject<HTMLVideoElement | null>
  portada?: PortadaMontaje; elegir(p?: PortadaMontaje): void
  entrada: number; salida: number; cambiarEntrada(n: number): void; cambiarSalida(n: number): void; duracion: number
}) {
  const subir = useRef<HTMLInputElement>(null)
  const [ocupado, setOcupado] = useState('')
  const [aviso, setAviso] = useState('')
  useEffect(() => () => { if (portada) URL.revokeObjectURL(portada.url) }, [portada])
  const elegirImagen = async (origen: File | 'foto' | 'cuadro') => {
    const v = video.current
    if (!v?.videoWidth || !v.videoHeight || ocupado) return
    setOcupado('portada')
    setAviso('')
    let temporal: string | undefined
    try {
      let fuente: HTMLVideoElement | HTMLImageElement = v
      let ancho = v.videoWidth, alto = v.videoHeight
      if (origen !== 'cuadro') {
        const img = new Image()
        if (origen === 'foto') img.src = foto!
        else {
          temporal = URL.createObjectURL(origen)
          img.src = temporal
        }
        await img.decode()
        fuente = img
        ancho = img.naturalWidth
        alto = img.naturalHeight
      }
      const c = document.createElement('canvas')
      c.width = v.videoWidth
      c.height = v.videoHeight
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('No se pudo preparar la imagen.')
      ctx.fillStyle = 'black'
      ctx.fillRect(0, 0, c.width, c.height)
      const escala = Math.min(c.width / ancho, c.height / alto)
      ctx.drawImage(fuente, (c.width - ancho * escala) / 2, (c.height - alto * escala) / 2, ancho * escala, alto * escala)
      const jpeg = await new Promise<Blob | null>(listo => c.toBlob(listo, 'image/jpeg', .94))
      if (!jpeg) throw new Error('No se pudo leer la portada.')
      elegir({ url: URL.createObjectURL(jpeg), jpeg, nombre: origen === 'foto' ? 'Foto original' : origen === 'cuadro' ? 'Fotograma elegido' : origen.name })
    } catch { setAviso('No se pudo abrir la imagen. Prueba con un JPG, PNG o WebP.') }
    finally { if (temporal) URL.revokeObjectURL(temporal); setOcupado('') }
  }
  const exportar = async () => {
    setOcupado('exportar')
    setAviso('')
    try {
      const params = new URLSearchParams({ id, entrada: String(entrada), salida: String(salida) })
      const res = await fetch('/api/ugc/estudio/exportar?' + params, { method: 'POST', body: portada?.jpeg })
      if (!res.ok) throw new Error((await res.json()).error || 'No se pudo exportar el MP4.')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = titulo + '-montaje.mp4'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      setAviso('Copia lista para descargar.')
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo exportar el MP4.') }
    finally { setOcupado('') }
  }
  const duraciones = [0, .5, 1, 2, 3, 5].filter(s => s <= duracion / 2)
  const texto = (n: number) => n ? String(n).replace('.', ',') + ' s' : 'Sin fundido'
  const bloqueado = !!ocupado || !duracion
  return <>
    <div className="montaje-acabado">
      <section className="montaje-ajuste">
        <h4><Icono de="sonido" /> Fundidos de audio</h4>
        <div className="montaje-fila"><span>Entrada</span><MenuMontaje nombre="Fundido de entrada" valor={entrada} valores={duraciones} texto={texto} cambiar={cambiarEntrada} /></div>
        <div className="montaje-fila"><span>Salida</span><MenuMontaje nombre="Fundido de salida" valor={salida} valores={duraciones} texto={texto} cambiar={cambiarSalida} /></div>
      </section>
      <section className="montaje-ajuste">
        <h4><Icono de="imagen" /> Portada</h4>
        <div className="montaje-selector-portada">
          <div className="montaje-mini-portada">{portada ? <img src={portada.url} alt={portada.nombre} /> : <Icono de="imagen" />}</div>
          <div><small>Se muestra en el primer fotograma.</small>
            <div className="montaje-herramientas">
              {foto && <button disabled={bloqueado} onClick={() => void elegirImagen('foto')}>Foto original</button>}
              <button disabled={bloqueado} onClick={() => void elegirImagen('cuadro')}>Fotograma actual</button>
              <button disabled={bloqueado} onClick={() => subir.current?.click()}>Elegir imagen…</button>
              {portada && <button disabled={bloqueado} onClick={() => { elegir(); setAviso('') }}>Quitar portada</button>}
            </div>
          </div>
          <input ref={subir} type="file" hidden aria-label="Imagen de portada" accept="image/jpeg,image/png,image/webp" onChange={e => {
            const f = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (f) void elegirImagen(f)
          }} />
        </div>
      </section>
    </div>
    <div className="montaje-exportar montaje-herramientas"><small role="status">{aviso}</small>
      <button type="button" disabled={bloqueado} onClick={() => void exportar()}><Icono de="descargar" />{ocupado === 'exportar' ? 'Exportando…' : 'Exportar copia MP4'}</button>
    </div>
  </>
}
