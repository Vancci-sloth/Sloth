import { useEffect, useState } from 'react'

/** Lee la pista de sonido local. Si el navegador no la decodifica, el reproductor sigue disponible. */
export function usePicos(src: string | undefined, barras: number, limiteBytes = Infinity) {
  const [picos, setPicos] = useState<number[]>([])
  useEffect(() => {
    setPicos([])
    if (!src) return
    const fuente = src
    const control = new AbortController()
    async function leer() {
      const respuesta = await fetch(fuente, { signal: control.signal })
      if (!respuesta.ok || Number(respuesta.headers.get('content-length')) > limiteBytes) return
      const bytes = await respuesta.arrayBuffer()
      if (control.signal.aborted || bytes.byteLength > limiteBytes) return
      const contexto = new AudioContext()
      try {
        const audio = await contexto.decodeAudioData(bytes)
        if (control.signal.aborted) return
        const canal = audio.getChannelData(0)
        const picos = Array.from({ length: barras }, (_, i) => {
          let pico = 0
          const fin = Math.floor((i + 1) * canal.length / barras)
          for (let k = Math.floor(i * canal.length / barras); k < fin; k += 8) pico = Math.max(pico, Math.abs(canal[k]))
          return pico
        })
        const mayor = Math.max(...picos, 0.01)
        setPicos(picos.map(p => p / mayor))
      } finally {
        await contexto.close()
      }
    }
    void leer().catch(() => {})
    return () => control.abort()
  }, [src, barras, limiteBytes])
  return picos
}
