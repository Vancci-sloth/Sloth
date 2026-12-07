import { useEffect, useState } from 'react'
import { VIDEOS_SIN_AVISO } from '../../shared/limites'
import { alPreguntar } from './api'
import { Confirm } from './Confirm'
import { Icono } from './Iconos'

/**
 * Los avisos de lo que aguanta la máquina (ADR 0032), los dos sin frenar a nadie:
 * - Antes de arrancar algo de más, el servidor pide confirmar y aquí se pregunta. Cualquier cosa que arranque un video
 *   pasa por `api` (un hilo nuevo, un lote, la voz que le llega a un video quieto, «Empezar ya»), y también lo demás que
 *   carga la máquina (una imagen, un modelo UGC, un audio que se transcribe, un modelo 3D): entonces el servidor manda su
 *   `titulo`, el de la sobrecarga. Un hilo nuevo también se puede poner en la cola: arranca solo cuando acabe uno de los
 *   que trabajan.
 * - Si la máquina ya va pasada (`server/carga.ts` lo mira cada 10 s y lo manda por el WebSocket), sale abajo un aviso que
 *   no tapa nada y se cierra con «Entendido» o solo, cuando la carga vuelve a lo normal.
 */
export function AvisoVideos() {
  const [aviso, setAviso] = useState<{ texto: string; cola: boolean; titulo?: string; decide(sigue: boolean | 'cola'): void } | null>(null)
  const [carga, setCarga] = useState<string | null>(null)

  useEffect(() => {
    alPreguntar((texto, cola, titulo) => new Promise((decide) => setAviso({ texto, cola, titulo, decide })))
    return () => alPreguntar(undefined)
  }, [])

  useEffect(() => {
    const oir = (e: Event) => setCarga((e as CustomEvent<string | null>).detail)
    addEventListener('sloth-carga', oir)
    return () => removeEventListener('sloth-carga', oir)
  }, [])

  return (
    <>
      {aviso && (
        <Confirm
          title={aviso.titulo ?? `¿Más de ${VIDEOS_SIN_AVISO} videos a la vez?`}
          action={aviso.titulo ? 'Continuar' : 'Empezar ya'}
          otra={aviso.cola ? { texto: 'Ponerlo en cola', title: 'Empieza solo cuando acabe uno de los que trabajan', onClick: () => (aviso.decide('cola'), setAviso(null)) } : undefined}
          onConfirm={async () => aviso.decide(true)}
          onClose={() => (aviso.decide(false), setAviso(null))}
        >
          {aviso.texto}
          {aviso.cola && ' En la cola, empieza solo cuando acabe uno de los que trabajan.'}
        </Confirm>
      )}
      {carga && (
        <div className="aviso-carga" role="status">
          <Icono de="alerta" />
          <div>
            <b>Tu PC va muy cargada</b>
            <p>{carga}</p>
          </div>
          <button className="ghost" onClick={() => setCarga(null)}>Entendido</button>
        </div>
      )}
    </>
  )
}
