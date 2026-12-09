/**
 * Los avisos por correo a quienes apoyan hoy o tienen un lugar gratis de por vida, uno por persona: los términos piden
 * avisarles 30 días antes de un cambio. `POST /aviso-correo` `{aviso, probar?, prueba?, limite?}`, solo del creador
 * (`node scripts/aviso-correo.mjs <aviso>`):
 * - `probar`: a quiénes les falta, sin mandar nada.
 * - `prueba`: lo manda solo a ese correo (o, con `true`, a soporte), sin anotarlo, para verlo antes.
 * - si no, se lo manda a los siguientes `limite` y anota cada uno en `avisos_correo` (migración 0039): repetirlo sigue
 *   donde se quedó y nadie lo recibe dos veces (Resend tampoco, por su llave de idempotencia).
 * El texto de cada aviso vive aquí, en `AVISOS`, con su id; uno nuevo es otra entrada.
 */
import { correo, cuerpo, delCreador, json, Rechazo, type Env } from './index.ts'
import { DE_APOYO } from './planes.ts'

export const AVISOS: Record<string, { asunto: string; parrafos: string[] }> = {
  'terminos-2026-11-24': {
    asunto: 'Actualizamos los términos y el aviso de privacidad de La Fábrica',
    parrafos: [
      'Hola:',
      'Actualizamos los términos y condiciones y el aviso de privacidad de La Fábrica para que digan lo que La Fábrica hace hoy: las trece IA con que funciona (ya no hace falta Claude Pro o Max), sus ocho estilos, que su código es abierto con licencia MIT, el dictado por voz (tu audio pasa por nuestro servidor hacia Deepgram, que lo convierte en texto, y nadie lo guarda), La Fábrica en la web y en la nube, y que ya no aceptamos pagos con PayPal.',
      'Tu precio y tus beneficios no cambian. Los cambios aplican desde el 24 de diciembre de 2026. Si no estás de acuerdo, puedes cancelar tu apoyo sin penalización desde La Fábrica (Opciones, Apoyo, «Cancelar apoyo») y te devolvemos la parte no usada de lo que pagaste.',
      'Léelos en lafabrica.invalid/terminos y lafabrica.invalid/privacidad. Si tienes dudas, responde a este correo.',
      'Gracias por apoyar a La Fábrica.'
    ]
  },
  // Los estilos de la comunidad solo están en tu computadora mientras apoyas (ADR 0030).
  'terminos-2026-11-28': {
    asunto: 'Cambia cómo funcionan los estilos de la comunidad en La Fábrica',
    parrafos: [
      'Hola:',
      'Actualizamos los términos y condiciones de La Fábrica en lo que toca a los estilos de la comunidad, los que instalas desde su tienda. Los usas dentro de La Fábrica mientras tu apoyo esté activo, y no se pueden copiar, compartir, vender ni usar fuera de La Fábrica. Cuando tu apoyo termina, La Fábrica los quita de tu computadora, y vuelven solos si apoyas otra vez. Los videos que hiciste con ellos son tuyos y se quedan.',
      'Tu precio y tus demás beneficios no cambian. Los cambios aplican desde el 28 de diciembre de 2026. Si no estás de acuerdo, puedes cancelar tu apoyo sin penalización desde La Fábrica (Opciones, Apoyo, «Cancelar apoyo») y te devolvemos la parte no usada de lo que pagaste.',
      'Léelos en lafabrica.invalid/terminos. Si tienes dudas, responde a este correo.',
      'Gracias por apoyar a La Fábrica.'
    ]
  },
  // La 0.5.3 se cerraba al abrir y solo la recibió quien apoya: quien la instaló no ve nada dentro de La Fábrica, ni el anuncio.
  'arreglo-0.5.3': {
    asunto: 'Si La Fábrica no abre después de actualizar, así se arregla',
    parrafos: [
      'Hola:',
      'La versión 0.5.3 de La Fábrica, que llegó primero a quienes apoyan, traía un error: al abrirla sale «A JavaScript error occurred in the main process» y se cierra. La retiramos a la media hora, y ya salió la 0.5.4, que lo arregla.',
      'Si no actualizaste en ese rato, no tienes que hacer nada: La Fábrica te ofrece la 0.5.4 en «Actualizar».',
      'Si te pasó, La Fábrica no puede actualizarse sola. Entra a lafabrica.invalid, baja La Fábrica e instálala encima de la que tienes, sin desinstalar: tus estilos, videos, chats y cuentas se quedan. En Mac, arrastra la nueva a Aplicaciones y elige «Reemplazar».',
      'Perdón por la molestia. Si algo sigue sin funcionar, responde a este correo.'
    ]
  }
}

/**
 * A quiénes les llega: un apoyo de producción pagado y sin vencer (también el que ya canceló y sigue en su periodo), o un
 * lugar gratis de por vida. Las rifas dan apoyos con un correo de La Fábrica: no son de nadie.
 */
export const DESTINATARIOS = `SELECT DISTINCT lower(email) AS email FROM licencias
  WHERE modo = 'produccion' AND email IS NOT NULL AND email NOT LIKE '%@lafabrica.invalid'
    AND ((plan IN (${DE_APOYO}) AND autorizada IS NOT NULL AND julianday(pagado_hasta) > julianday('now'))
      OR (plan = 'gratis' AND estado = 'gratis'))`

/** A quiénes les falta el aviso `aviso`, en orden. */
export async function faltan(env: Pick<Env, 'DB'>, aviso: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT email FROM (${DESTINATARIOS}) WHERE email NOT IN (SELECT email FROM avisos_correo WHERE aviso = ?) ORDER BY email`
  )
    .bind(aviso)
    .all<{ email: string }>()
  return results.map((r) => r.email)
}

export async function avisoCorreo(req: Request, env: Env): Promise<Response> {
  if (!delCreador(req, env)) throw new Rechazo(401, 'No autorizado.')
  const c = await cuerpo(req)
  const id = String(c.aviso ?? '')
  const aviso = AVISOS[id]
  if (!aviso) throw new Rechazo(400, `No hay aviso «${id}». Los que hay: ${Object.keys(AVISOS).join(', ')}.`)
  if (c.prueba) {
    // A soporte llega con su forma de correo interno (sin firma ni «respóndeme»); a otro correo, como lo verá cada quien.
    const para = typeof c.prueba === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.prueba) ? c.prueba : env.CORREO_RESPUESTA
    const salio = await correo(env, para, `[Prueba] ${aviso.asunto}`, aviso.parrafos)
    return json({ prueba: para, salio })
  }
  const pendientes = await faltan(env, id)
  if (c.probar === true) return json({ quedan: pendientes.length, emails: pendientes })
  const limite = Math.min(20, Math.max(1, Number(c.limite) || 10))
  const hechos: { email: string; salio: boolean; error?: string }[] = []
  for (const email of pendientes.slice(0, limite)) {
    try {
      const salio = await correo(env, email, aviso.asunto, aviso.parrafos, `aviso-${id}-${email}`)
      if (salio) await env.DB.prepare('INSERT OR IGNORE INTO avisos_correo (aviso, email, enviado) VALUES (?, ?, ?)').bind(id, email, new Date().toISOString()).run()
      hechos.push({ email, salio })
    } catch (e) {
      hechos.push({ email, salio: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return json({ quedan: pendientes.length - hechos.filter((h) => h.salio).length, hechos })
}
