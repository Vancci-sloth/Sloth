/**
 * Quién puede qué en la ventana de Sloth (main.ts y navegador.ts), sin nada de Electron para probarlo con Node: solo la
 * interfaz de Sloth, en su dirección y en el marco principal de su ventana, habla con este proceso (`window.sloth`) y
 * pide permisos. Una página de fuera que llegara a la ventana (una redirección, una ventana hija que hereda el preload)
 * no recibe nada.
 */

/** Si una dirección es de la interfaz de Sloth (`base`, como `http://localhost:4848`). */
export const propiaDe = (base: string) => (url: string) => url === base || url.startsWith(`${base}/`)

/** Lo mínimo de un mensaje IPC (`IpcMainEvent` o `IpcMainInvokeEvent`) para saber de dónde viene. */
export interface Remitente {
  sender: unknown
  senderFrame?: { url: string; parent: unknown } | null
}

/** Si un mensaje IPC viene de la interfaz: de la ventana de Sloth, de su marco principal y de una dirección suya. */
export function deLaInterfaz(e: Remitente, ventana: unknown, propia: (url: string) => boolean): boolean {
  const marco = e.senderFrame
  return !!ventana && e.sender === ventana && !!marco && !marco.parent && propia(marco.url)
}

/**
 * Los permisos que pide la ventana de Sloth (avisos, portapapeles, micrófono) se dan a su interfaz. Abrir otro programa
 * por un esquema (`openExternal`: `ms-msdt:`, `search-ms:`, `file:`…) a nadie: lo de fuera va al navegador por `fuera`.
 */
export const permitir = (permiso: string, url: string, propia: (url: string) => boolean) => permiso !== 'openExternal' && propia(url)

/** Si la ventana de Sloth debe dejar de ir a una dirección: una de fuera en su marco principal (va al navegador). */
export const salirDeSloth = (url: string, principal: boolean, propia: (url: string) => boolean) => principal && !propia(url)
