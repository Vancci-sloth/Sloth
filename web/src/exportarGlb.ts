import type { Modelo3D } from '../../shared/types'

/**
 * El modelo 3D de verdad para su publicación en la comunidad, que ahí se gira (`VisorGlb.tsx`): el visor de la biblioteca
 * (`skills/modelos-3d/visor.tsx`, con `?exportar=1`) lo arma quieto en el cuadro de su foto y lo da como `.glb`. Va en un
 * marco aparte, invisible y sin tocarse, que sirve para varios seguidos («Compartir todos»), uno a la vez; `cerrar` lo
 * quita. Sin visor, o si en `ESPERA` no salió o pesa de más, da `null`: se comparte con su video, como antes.
 */

/** La primera vez arma la escena y compila lo común: unos segundos. Un modelo pesado, unos más. */
const ESPERA = 90_000
/** Lo que acepta la comunidad (`PESO.glb` de `licencias/src/comunidad.ts`): una ciudad entera llega a unos 18 MB. */
export const PESO_GLB = 25 * 1024 * 1024

export interface ExportadorGlb {
  exportar(modelo: Modelo3D): Promise<Blob | null>
  cerrar(): void
}

export function exportadorGlb(): ExportadorGlb {
  let marco: HTMLIFrameElement | null = null
  let cola: Promise<unknown> = Promise.resolve()
  const cerrar = () => {
    marco?.remove()
    marco = null
  }

  function uno(modelo: Modelo3D): Promise<Blob | null> {
    const visor = modelo.visor
    if (!visor) return Promise.resolve(null)
    return new Promise((listo) => {
      const nuevo = !marco
      if (!marco) {
        marco = document.createElement('iframe')
        marco.title = 'Exportando el modelo 3D'
        marco.tabIndex = -1
        marco.setAttribute('aria-hidden', 'true')
        marco.setAttribute('sandbox', 'allow-scripts')
        // A la vista pero transparente: uno escondido o fuera de la pantalla puede dejar de dibujar, y sin dibujar no sale.
        Object.assign(marco.style, { position: 'fixed', left: '0', top: '0', width: '320px', height: '320px', border: '0', opacity: '0', pointerEvents: 'none', zIndex: '-1' })
        const u = new URL(visor, location.origin)
        u.searchParams.set('exportar', '1')
        marco.src = `${u.pathname}${u.search}`
        document.body.append(marco)
      }
      const m = marco
      const fin = (b: Blob | null) => {
        clearTimeout(reloj)
        removeEventListener('message', oir)
        listo(b)
      }
      // Si no contestó, el marco se quita: el siguiente empieza con otro.
      const reloj = window.setTimeout(() => (cerrar(), fin(null)), ESPERA)
      const oir = (e: MessageEvent) => {
        if (e.source !== m.contentWindow) return
        const d = e.data as { visor3d?: boolean; que?: string; id?: string; glb?: unknown }
        if (!d?.visor3d || d.id !== modelo.id) return
        if (d.que === 'falta') fin(null)
        if (d.que === 'glb') fin(d.glb instanceof ArrayBuffer && d.glb.byteLength <= PESO_GLB ? new Blob([d.glb], { type: 'model/gltf-binary' }) : null)
      }
      addEventListener('message', oir)
      // El marco nuevo ya abre con este modelo (su `id`); al que ya estaba se le pide.
      if (!nuevo) m.contentWindow?.postMessage({ mostrar: modelo.id }, '*')
    })
  }

  return {
    exportar(modelo) {
      const hecho = cola.then(() => uno(modelo))
      cola = hecho.catch(() => undefined)
      return hecho
    },
    cerrar
  }
}

/**
 * Lo sube a la comunidad y da su llave, para `POST /api/modelos3d/comunidad/compartir` (`glb`). Va comprimido con gzip,
 * y así lo sirve la comunidad: la ciudad costera baja en 1,5 MB en vez de 18 (`glbComprimido` en `licencias/`).
 */
export async function subirGlb(glb: Blob): Promise<string> {
  const comprimido = await new Response(glb.stream().pipeThrough(new CompressionStream('gzip'))).blob()
  const r = await fetch('/api/comunidad/archivo?tipo=model%2Fgltf-binary', { method: 'POST', body: comprimido })
  const d = (await r.json().catch(() => ({}))) as { llave?: string; error?: string }
  if (!r.ok || !d.llave) throw new Error(d.error ?? `La comunidad respondió ${r.status}.`)
  return d.llave
}

/**
 * Comparte un modelo tuyo: su `.glb`, si sale, y luego su paquete y su publicación. Si el `.glb` no sale o no sube, va
 * con su video: lo que importa es que se comparta.
 */
export async function compartirModelo<T>(modelo: Modelo3D, exportador: ExportadorGlb, compartir: (glb?: string) => Promise<T>): Promise<T> {
  const glb = await exportador.exportar(modelo).catch(() => null)
  const llave = glb ? await subirGlb(glb).catch(() => undefined) : undefined
  return compartir(llave)
}
