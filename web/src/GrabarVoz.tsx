import { useEffect, useRef, useState } from 'react'
import { Icono } from './Iconos'

/** Lo más que se graba de una vez. */
export const TOPE_GRABACION = 5 * 60

/**
 * El micrófono: graba y entrega un archivo de audio, igual que si se hubiera subido. No transcribe ni manda nada a
 * nadie. Mientras graba, `alNivel` recibe el volumen y lo agudo de la voz (de 0 a 1) unas quince veces por segundo, medido sin reproducir,
 * así que no hay eco. Al salir de la página a medias, o con `descartar`, se suelta el micrófono y no se entrega nada.
 */
export function useGrabadora(onAudio: (f: File) => void, onError: (mensaje: string) => void, alNivel?: (nivel: number, agudo: number) => void) {
  const [segundos, setSegundos] = useState<number>()
  const grabador = useRef<MediaRecorder | null>(null)
  const micro = useRef<MediaStream | null>(null)
  const tirar = useRef(false)
  const entregar = useRef(onAudio)
  entregar.current = onAudio
  const medir = useRef(alNivel)
  medir.current = alNivel
  const grabando = segundos !== undefined
  useEffect(() => {
    if (!grabando || !micro.current) return
    const contexto = new AudioContext()
    const fuente = contexto.createMediaStreamSource(micro.current)
    const analizador = contexto.createAnalyser()
    analizador.fftSize = 256
    fuente.connect(analizador)
    void contexto.resume().catch(() => {})
    const muestras = new Float32Array(analizador.fftSize)
    const espectro = new Uint8Array(analizador.frequencyBinCount)
    let nivel = 0
    const timer = setInterval(() => {
      if (document.hidden) return
      analizador.getFloatTimeDomainData(muestras)
      const rms = Math.sqrt(muestras.reduce((s, v) => s + v * v, 0) / muestras.length)
      const objetivo = Math.min(1, Math.max(0, (rms - 0.008) * 12))
      nivel += (objetivo - nivel) * (objetivo > nivel ? 0.8 : 0.35)
      // El centro del espectro: dónde cae la voz, de grave (0) a aguda (1).
      analizador.getByteFrequencyData(espectro)
      let peso = 0
      let suma = 0
      espectro.forEach((v, i) => { peso += v; suma += v * i })
      medir.current?.(nivel, peso ? Math.min(1, (suma / peso / espectro.length) * 4) : 0)
    }, 66)
    return () => {
      clearInterval(timer)
      fuente.disconnect()
      void contexto.close().catch(() => {})
    }
  }, [grabando])
  const vivo = useRef(true)
  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
      if (grabador.current?.state === 'recording') grabador.current.stop()
    }
  }, [])

  async function empezar() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Aquí no se puede grabar audio.')
      // Sin los filtros de llamada: quitan el aire y las respiraciones, que aquí son parte de la voz.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: false, echoCancellation: false, autoGainControl: false } })
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t))
      const g = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 128_000 } : undefined)
      const trozos: Blob[] = []
      let cuenta = 0
      const reloj = setInterval(() => {
        cuenta++
        setSegundos(cuenta)
        if (cuenta >= TOPE_GRABACION && g.state === 'recording') g.stop()
      }, 1000)
      g.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data) }
      g.onstop = () => {
        clearInterval(reloj)
        stream.getTracks().forEach((t) => t.stop())
        grabador.current = null
        if (!vivo.current) return
        setSegundos(undefined)
        if (tirar.current) return
        const tipo = (g.mimeType || 'audio/webm').split(';')[0]
        const audio = new Blob(trozos, { type: tipo })
        if (!audio.size) return onError('No se grabó nada: prueba otra vez.')
        entregar.current(new File([audio], `voz-grabada.${tipo === 'audio/mp4' ? 'm4a' : tipo === 'audio/ogg' ? 'ogg' : 'weba'}`, { type: tipo }))
      }
      if (!vivo.current) return stream.getTracks().forEach((t) => t.stop())
      tirar.current = false
      grabador.current = g
      micro.current = stream
      g.start()
      setSegundos(0)
    } catch (e) {
      onError(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Permite el acceso al micrófono para grabar tu voz.' : e instanceof Error ? e.message : 'No se pudo abrir el micrófono.')
    }
  }

  return {
    segundos,
    grabando,
    empezar,
    terminar: () => grabador.current?.stop(),
    descartar: () => { tirar.current = true; grabador.current?.stop() }
  }
}

/** El botón de grabar de la caja de Modelos: graba ahí mismo, con cinco barritas que siguen la voz. */
export function GrabarVoz({ disabled, onAudio, onError }: { disabled?: boolean; onAudio(f: File): void; onError(mensaje: string): void }) {
  const ondas = useRef<HTMLSpanElement>(null)
  const g = useGrabadora(onAudio, onError, (nivel) => {
    Array.from(ondas.current?.children ?? []).forEach((barra, i) => { (barra as HTMLElement).style.transform = `scaleY(${0.14 + nivel * [0.55, 0.8, 1, 0.8, 0.55][i] * 0.86})` })
  })
  const s = g.segundos ?? 0
  return (
    <button type="button" className={`ugc-subir${g.grabando ? ' ugc-grabando' : ''}`} disabled={disabled && !g.grabando} aria-pressed={g.grabando}
      title={g.grabando ? 'Terminar la grabación' : 'Graba tu voz aquí: se usa tal cual, con sus pausas (hasta 5 minutos)'}
      onClick={() => (g.grabando ? g.terminar() : void g.empezar())}>
      {g.grabando ? <span ref={ondas} className="dictado-ondas" aria-hidden="true"><i /><i /><i /><i /><i /></span> : <Icono de="microfono" />}{g.grabando ? `Terminar · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Grabar voz'}
    </button>
  )
}
