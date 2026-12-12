/**
 * Mientras algo trabaja, la computadora no se suspende: un render o un lote largo se quedaba a medias cuando la laptop
 * se dormía sola (T3 Code, `KeepAwake`). «Algo trabaja» es lo mismo que no deja reiniciar el servidor (`ocupado` en
 * `server/index.ts`): un agente, lo que dejó de fondo, una subida, una voz. Se pregunta cada medio minuto, que es
 * mucho menos de lo que tarda cualquier equipo en dormirse solo; al acabar se suelta y vuelve a dormirse como siempre.
 *
 * No impide apagar la pantalla ni lo que haces tú: cerrar la tapa o «Suspender» siguen suspendiendo.
 */

/** Cada cuánto se pregunta si algo trabaja. */
const CADA = 30_000

/** Lo que se usa de `powerSaveBlocker` de Electron. */
export interface Bloqueo {
  start(tipo: 'prevent-app-suspension'): number
  stop(id: number): void
}

/** Empieza a vigilar; devuelve cómo dejar de hacerlo (y soltar la computadora). Si no se pudo preguntar, nada trabaja. */
export function mantenerDespierta(trabaja: () => Promise<boolean>, bloqueo: Bloqueo, cada = CADA): () => void {
  let id: number | undefined
  let parado = false
  const soltar = () => {
    if (id === undefined) return
    bloqueo.stop(id)
    id = undefined
  }
  const mirar = async () => {
    const si = await trabaja().catch(() => false)
    if (parado) return
    if (!si) soltar()
    else if (id === undefined) id = bloqueo.start('prevent-app-suspension')
  }
  const reloj = setInterval(() => void mirar(), cada)
  reloj.unref?.()
  void mirar()
  return () => {
    parado = true
    clearInterval(reloj)
    soltar()
  }
}
