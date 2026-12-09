/**
 * Lo que la ventana de La Fábrica (main.ts) le da a la interfaz: `window.sloth` (`PuenteSloth`). Corre antes que la página,
 * aislado de ella.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EstadoNavegador, PuenteSloth } from '../shared/types.ts'

/** La de macOS 12 (scripts/compilar.mjs). */
declare const __MAC12__: boolean

const puente: PuenteSloth = {
  macViejo: __MAC12__,
  actualizacion: () => ipcRenderer.invoke('actualizacion'),
  actualizar: () => ipcRenderer.invoke('actualizar'),
  traer: () => ipcRenderer.send('traer'),
  pintar: (fondo, claro) => ipcRenderer.send('pintar', fondo, claro),
  anclada: () => ipcRenderer.invoke('anclada'),
  anclar: () => ipcRenderer.invoke('anclar'),
  disco: {
    donde: () => ipcRenderer.invoke('disco:donde'),
    llevar: () => ipcRenderer.invoke('disco:llevar')
  },
  // El navegador integrado (navegador.ts).
  navegador: {
    ver: (hilo, caja, pantalla) => ipcRenderer.send('navegador:ver', hilo, caja, pantalla),
    ir: (hilo, url) => ipcRenderer.send('navegador:ir', hilo, url),
    hacer: (hilo, accion) => ipcRenderer.send('navegador:hacer', hilo, accion),
    oir: (cb) => {
      const oir = (_e: IpcRendererEvent, estado: EstadoNavegador) => cb(estado)
      ipcRenderer.on('navegador:estado', oir)
      return () => void ipcRenderer.off('navegador:estado', oir)
    },
    oirPestana: (cb) => {
      const oir = (_e: IpcRendererEvent, hilo: string, url: string) => cb(hilo, url)
      ipcRenderer.on('navegador:pestana', oir)
      return () => void ipcRenderer.off('navegador:pestana', oir)
    },
    estados: () => ipcRenderer.invoke('navegador:estados')
  }
}

contextBridge.exposeInMainWorld('sloth', puente)
