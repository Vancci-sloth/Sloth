/** Páginas HTML sueltas que sirve el Worker: `/gracias`, `/renovar` y el aviso de descarga para Mac. */
import { deUnaVez, pasarela, vigencia, type Env, type Fila } from './base.ts'
import { escapar } from './plantilla-correo.ts'

/** `ultima.json` en `DESCARGAS`. */
export interface Ultima {
  archivo: string
  version: string
  bytes: number
  publicado: string
  /** Desde cuándo la recibe todo el mundo; antes, solo quien apoya. Sin él (las de antes), ya es de todos. */
  todos?: string
  /** La de Mac, firmada con el certificado de Apple: se actualiza sola, y solo se le pone encima otra firmada. */
  firmada?: boolean
  /** Firmada, pero Apple no la había notarizado al publicarla (scripts/notarizar.mjs): aún pide «Abrir de todos modos». */
  sinTicket?: boolean
}

export type SistemaMac = 'mac' | 'mac-arm64' | 'mac12'

/** La de Mac que abre a la primera, sin «Abrir de todos modos». */
export const abreALaPrimera = (u: Ultima) => !!u.firmada && !u.sinTicket

/**
 * Adonde vuelve el cliente tras pagar, o al salir sin pagar (`?s=` es su suscripción).
 * Mientras no se confirme el pago, se recarga sola y vuelve a preguntar; confirmado, dice a qué correo llegó la clave y
 * da el instalador de cada sistema.
 */
export async function gracias(env: Env, url: URL, revisarPendiente: number, refrescar: (env: Env, f: Fila) => Promise<Fila>): Promise<Response> {
  const id = url.searchParams.get('s') ?? ''
  let fila = /^[\w-]{36}$/.test(id) ? await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<Fila>() : null
  if (fila?.estado === 'pending' && !(Date.now() - Date.parse(fila.revisada ?? '') < revisarPendiente)) {
    const vieja = fila
    fila = await refrescar(env, vieja).catch(() => vieja)
  }
  if (!fila)
    return pagina(
      '¡Listo!',
      `${correoAviso('tu correo')}<p>Tu clave te llega por correo en cuanto se confirme tu pago: pégala en La Fábrica, en Opciones.</p>`
    )
  if (vigencia(fila, Date.now()).activa)
    return pagina(
      '¡Gracias por apoyar a La Fábrica!',
      `${correoAviso(escapar(fila.email))}
<a class="boton" href="/descargar">Descargar La Fábrica para Windows</a>
<p class="otros">También para <a href="/descargar?so=mac">Mac</a> y <a href="/descargar?so=linux">Linux</a>.</p>
<ol><li>Instálala. Si Windows dice «Windows protegió tu PC», da clic en <b>Más información</b> y luego en <b>Ejecutar de todas formas</b>.</li>
<li>Ábrela y pega en Opciones la clave de tu correo: deja de salirte el recordatorio. Sirve en dos computadoras a la vez.</li>
<li>Conecta tu IA en Opciones, en Agentes (Claude, ChatGPT, OpenCode, que tiene modelos gratis, u otra), elige un estilo y escribe el tema.</li></ol>`
    )
  // Quien sale sin pagar también vuelve aquí: puede volver al pago.
  if (fila.estado === 'pending')
    return pagina(
      'Esperando tu pago…',
      `<p>En cuanto ${pasarela(fila)} lo confirme, tu clave te llega por correo y aquí aparece el instalador. ${fila.cripto ? 'Con cripto tarda lo que la red en confirmar el pago: unos minutos.' : 'Suele tardar unos segundos.'}</p>${correoAviso(escapar(fila.email))}${fila.enlace ? `<p class="otros">¿Saliste sin pagar? <a href="${escapar(fila.enlace)}">Volver al pago</a></p>` : ''}`,
      5
    )
  return pagina(
    `${pasarela(fila)} no confirmó el pago`,
    '<p>Vuelve a <a href="https://lafabrica.invalid">lafabrica.invalid</a> e inténtalo otra vez, o escríbenos desde ahí.</p>'
  )
}

/**
 * El enlace del correo de que se acaba el año (`?s=` es la fila, como en `/gracias`): abre el pago del año siguiente,
 * con la misma clave.
 */
export async function renovacion(env: Env, url: URL, renovar: (env: Env, f: Fila) => Promise<string>): Promise<Response> {
  const id = url.searchParams.get('s') ?? ''
  const fila = /^[\w-]{36}$/.test(id) ? await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<Fila>() : null
  if (!fila || !deUnaVez(fila) || fila.estado !== 'pagado')
    return pagina('Este enlace ya no sirve', '<p>Para apoyar a La Fábrica, entra a <a href="https://lafabrica.invalid">lafabrica.invalid</a>, o responde al correo y te ayudamos.</p>')
  return Response.redirect(await renovar(env, fila), 303)
}

/**
 * Lo que se lee antes de bajar la de Mac: cuál de las dos, si están la de Apple Silicon (`arm`) y la de Intel
 * (`intel`), y cómo se abre la primera vez la que aún no lleva la firma de Apple (docs/adr/0006-mac-y-linux.md): sin
 * ella, macOS no la deja abrir a la primera ni se actualiza sola.
 */
export function avisoMac(intel: Ultima | undefined, arm: Ultima | undefined, viejo?: Ultima): Response {
  const boton = (u: Ultima, so: SistemaMac, cual: string, principal: boolean) =>
    `<a class="${principal ? 'boton' : 'boton otro'}" href="/descargar?so=${so}&amp;visto">Descargar La Fábrica ${u.version} para ${cual}</a>`
  const elegir = intel && arm
  const sinFirma = [intel, arm, viejo].some((u) => u && !abreALaPrimera(u))
  // Las que se enseñan y no van firmadas; si son todas, se dice de «La Fábrica para Mac».
  const macs: [string, Ultima | undefined][] = [['La de Apple Silicon', arm], ['La de Intel', intel], ['La de macOS 12', viejo]]
  const vistas = macs.filter(([, u]) => u)
  const sinFirmaDe = vistas.filter(([, u]) => u && !abreALaPrimera(u)).map(([n]) => n)
  const quien = sinFirmaDe.length === vistas.length ? 'La Fábrica para Mac' : sinFirmaDe.join(' y ').replace(' y La', ' y la')
  const deMac12 = viejo
    ? intel || arm
      ? '<p>¿Tu Mac se quedó en <b>macOS 12 (Monterey)</b> y no se puede actualizar? Baja la de macOS 12: abre, pero es probable que <b>Claude</b> y otras funciones no anden ahí.</p>'
      : '<p>Para Mac con <b>macOS 12 (Monterey)</b>. Abre, pero es probable que <b>Claude</b> y otras funciones no anden ahí: si tu Mac se puede actualizar a macOS 13 o más nuevo, mejor actualízala y baja la normal.</p>'
    : ''
  const pasos = sinFirma
    ? `<ol><li>Abre el archivo que se baja y arrastra <b>La Fábrica</b> a <b>Aplicaciones</b>.</li>
<li>Ábrela. macOS dirá que no puede comprobarla: cierra ese aviso, ve a <b>Configuración del Sistema → Privacidad y seguridad</b> y pulsa <b>«Abrir de todos modos»</b>. Solo la primera vez.</li>
<li>Cuando salga una versión nueva, La Fábrica te avisa y la bajas aquí otra vez, encima de la que tienes: tus videos y tus hilos se quedan.</li></ol>`
    : `<ol><li>Abre el archivo que se baja y arrastra <b>La Fábrica</b> a <b>Aplicaciones</b>.</li>
<li>Ábrela. Las versiones nuevas se ponen solas: La Fábrica te avisa y basta con «Actualizar».</li></ol>`
  return pagina(
    'La Fábrica para Mac',
    `${elegir ? '<p>Elige la de tu Mac: en el menú de Apple → <b>Acerca de esta Mac</b>, si dice <b>Chip Apple M1</b> o más nuevo, es Apple Silicon; si dice <b>Procesador Intel</b>, es Intel. Las dos piden macOS 13 o más nuevo.</p>' : intel || arm ? '<p>Pide macOS 13 o más nuevo.</p>' : ''}
${deMac12}
${sinFirma ? `<p>${quien} todavía no ${sinFirmaDe.length > 1 && quien !== 'La Fábrica para Mac' ? 'llevan' : 'lleva'} la firma de Apple: macOS pide un paso más la primera vez.</p>` : ''}
${arm ? boton(arm, 'mac-arm64', elegir ? 'Mac con Apple Silicon (M1 o más nuevo)' : 'Mac', true) : ''}
${intel ? boton(intel, 'mac', elegir ? 'Mac con Intel (i5, i7 o i9)' : 'Mac', !arm) : ''}
${viejo ? boton(viejo, 'mac12', 'Mac con macOS 12', !arm && !intel) : ''}
${pasos}
${!elegir && intel ? '<p class="otros">Para Mac con Intel. En un Mac con M1 o más nuevo también abre: la primera vez, macOS pide instalar Rosetta.</p>' : ''}`
  )
}

/** Que la clave llega también por correo, bien a la vista: es lo que queda si se cierra la página. */
function correoAviso(para: string): string {
  return `<div class="correo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg><div><b>Tu clave te llega a ${para}</b>, con el enlace para descargar La Fábrica. Puedes cerrar esta página: la tienes ahí. Si no la ves en unos minutos, revisa spam o promociones.</div></div>`
}

/** Una página suelta con los colores de La Fábrica. Con `recargar`, se recarga sola cada tantos segundos. */
export function pagina(titulo: string, cuerpo: string, recargar?: number): Response {
  return new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">${recargar ? `<meta http-equiv="refresh" content="${recargar}">` : ''}<title>${titulo} · La Fábrica</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f0e0c;color:#ede6d6;font:16px/1.55 system-ui,sans-serif}
main{max-width:460px;padding:32px}h1{font-size:22px;margin:0 0 10px}p,li{color:#9a907f}p{margin:0 0 16px}b{color:#ede6d6}a{color:#e8a33d}ol{margin:20px 0 0;padding-left:20px}li{margin:6px 0}
.clave{display:flex;gap:10px;align-items:center;margin:0 0 16px;padding:12px 14px;border:1px solid #2e2a24;border-radius:10px;background:#171512}
.clave code{flex:1;font:600 17px/1.3 ui-monospace,Consolas,monospace;letter-spacing:.04em}
.clave button{padding:6px 12px;border:1px solid #2e2a24;border-radius:8px;background:#221f1b;color:#ede6d6;font:inherit;font-size:14px;cursor:pointer}
.correo{display:flex;gap:12px;align-items:flex-start;margin:0 0 16px;padding:14px 16px;border:1px solid #e8a33d;border-radius:10px;background:rgba(232,163,61,.13);color:#ede6d6;font-size:15px}
.correo svg{flex:none;width:22px;height:22px;margin-top:1px;color:#e8a33d}.correo b{color:#e8a33d}
.boton{display:block;padding:14px;border-radius:10px;background:#e8a33d;color:#1b1408;font-weight:800;text-align:center;text-decoration:none}
.boton.otro{margin-top:10px;background:none;border:1px solid #e8a33d;color:#e8a33d}
.otros{margin:10px 0 0;font-size:14px;text-align:center}</style></head>
<body><main><h1>${titulo}</h1>${cuerpo}</main></body></html>`,
    // Con la clave a la vista: que no se guarde en ninguna caché.
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }
  )
}
