import { useEffect, useRef } from 'react'

/**
 * Ctrl+V con una imagen copiada (una captura, «Copiar imagen» del navegador, un archivo del explorador), esté donde
 * esté el foco de la pantalla: no hace falta guardarla y elegirla desde el disco. Quien ya atendió el pegado (una caja
 * con su propio `onPaste`) manda, y el texto pegado en una caja de texto sigue siendo texto.
 */
export function usePegarImagenes(recibir: (imagenes: File[]) => void, activo = true) {
  const ultimo = useRef(recibir)
  ultimo.current = recibir
  useEffect(() => {
    if (!activo) return
    const pegar = (e: ClipboardEvent) => {
      const datos = e.clipboardData
      if (e.defaultPrevented || !datos) return
      const imagenes = Array.from(datos.files).filter((f) => f.type.startsWith('image/'))
      if (!imagenes.length) return
      // Lo copiado de Word o de una web trae su texto y además una imagen: en una caja de texto gana el texto.
      const caja = e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')
      if (caja && datos.getData('text/plain')) return
      e.preventDefault()
      ultimo.current(imagenes)
    }
    document.addEventListener('paste', pegar)
    return () => document.removeEventListener('paste', pegar)
  }, [activo])
}
