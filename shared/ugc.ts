/**
 * Los proveedores de video UGC que Sloth usa con la llave de cada quien: los que alojan modelos, los modelos de video,
 * los de avatares que hablan y los de anuncios. Salen en Opciones → Agentes de IA, en su propia tarjeta. No son agentes:
 * no tienen hilos ni actividad, solo una llave y lo que su API diga de la cuenta (`server/ugc.ts`).
 *
 * Solo entran los que cualquiera puede conectar: una llave que se saca y se pega, sin contrato ni aprobación. Lo que
 * pide un vendedor o una cuenta de empresa se queda fuera, porque en Opciones no se podría conectar.
 */
export type TipoUgc = 'alojamiento' | 'modelos' | 'avatares' | 'anuncios'

/** Lo que sabe hacer, para elegir sin leerse su documentación. */
export type CapacidadUgc = 'movimiento' | 'imagen-video' | 'video-video' | 'lipsync' | 'avatar' | 'voz'

export const CAPACIDADES_UGC: Record<CapacidadUgc, string> = {
  movimiento: 'Copia el movimiento de un video',
  'imagen-video': 'Imagen a video',
  'video-video': 'Video a video',
  lipsync: 'Sincronía labial',
  avatar: 'Avatares que hablan',
  voz: 'Voz'
}

export const TIPOS_UGC: Record<TipoUgc, string> = {
  alojamiento: 'Plataformas de modelos',
  modelos: 'Modelos de video',
  avatares: 'Avatares y hablantes',
  anuncios: 'Anuncios UGC'
}

/**
 * Lo que la API del proveedor cuenta de tu cuenta. En números, no en una frase, para poder dibujarlo: el panel enseña
 * el saldo en grande y, cuando el proveedor dice también de cuánto era, una barra de lo gastado (`web/src/OpcionesUgc.tsx`).
 */
export interface DatosUgc {
  /** Lo que queda. */
  saldo?: number
  /** De cuánto era, si lo dice: sin esto no hay barra, solo la cifra. */
  total?: number
  /** En qué: «USD», «créditos», «réplicas»… */
  unidad?: string
  plan?: string
  /** De quién es la cuenta, cuando lo dice. */
  quien?: string
  /** La letra pequeña: que el saldo va atrasado, que hay créditos gratis aparte. */
  aviso?: string
  /** Cuándo se preguntó, en ms. Lo pone el servidor. */
  cuando?: number
}

/** Lo mismo en una línea, para la fila de conexión, donde no cabe el bloque entero. */
export function resumenUgc(d: DatosUgc): string {
  const partes: string[] = []
  if (typeof d.saldo === 'number') {
    const cifra = d.unidad === 'USD' ? d.saldo.toFixed(2) : String(Math.round(d.saldo))
    partes.push(`${cifra}${d.total ? ` de ${Math.round(d.total)}` : ''}${d.unidad ? ` ${d.unidad}` : ''}`)
  }
  if (d.plan) partes.push(`plan ${d.plan}`)
  if (!partes.length && d.quien) partes.push(d.quien)
  return partes.join(' · ')
}

export interface ProveedorUgc {
  id: string
  nombre: string
  tipo: TipoUgc
  /** Qué hace, en una línea. */
  para: string
  /** Dónde saca el usuario su llave. */
  url: string
  /** Su documentación, para quien quiera mirarla. */
  docs: string
  capacidades: CapacidadUgc[]
  /** El paquete de npm con su SDK; sin él, Sloth lo llama por HTTP. */
  sdk?: string
  /** Lo que se pide además de la llave, cuando su API necesita dos partes (el id de la cuenta). */
  segunda?: string
  /** Lo que hay que saber al sacar la llave: un permiso que marcar, un plan que hace falta. */
  nota?: string
  /**
   * La API con la que Sloth genera, cuando además se puede entrar con la cuenta en vez de pegar la llave
   * (`server/ugc-oauth.ts`). Solo va aquí si el proveedor declara esa misma API como su recurso protegido: los que
   * protegen con su cuenta únicamente su servidor MCP se quedan fuera, porque su token no sirve para generar.
   */
  oauth?: string
}

export const PROVEEDORES_UGC: ProveedorUgc[] = [
  {
    id: 'fal',
    nombre: 'fal.ai',
    tipo: 'alojamiento',
    para: 'Kling, Wan, Seedance y Veo con un solo SDK y una sola llave. Lo más directo para empezar.',
    url: 'https://fal.ai/dashboard/keys',
    docs: 'https://docs.fal.ai/',
    sdk: '@fal-ai/client',
    nota: 'Dale el permiso de lectura de facturación (preset READONLY o FULL) para que Sloth pueda ver tu saldo. La llave se enseña una sola vez.',
    capacidades: ['movimiento', 'imagen-video', 'video-video', 'lipsync']
  },
  {
    id: 'replicate',
    nombre: 'Replicate',
    tipo: 'alojamiento',
    para: 'Wan Animate copia el movimiento; los modelos de Sync hacen la boca. Se paga por segundo de cómputo.',
    url: 'https://replicate.com/account/api-tokens',
    docs: 'https://replicate.com/collections/lipsync',
    sdk: 'replicate',
    nota: 'Su llave empieza por r8_. Los modelos de Sync (lipsync-2) piden plan Scale o mayor; los de Wan, no. Replicate no publica tu saldo: Sloth solo puede ver de quién es la llave.',
    capacidades: ['movimiento', 'imagen-video', 'lipsync']
  },
  {
    id: 'segmind',
    nombre: 'Segmind',
    tipo: 'alojamiento',
    para: 'APIs de modelos de imagen y video, con créditos prepagados.',
    url: 'https://platform.segmind.com/api-keys',
    docs: 'https://docs.segmind.com/docs/serverless-api/model-catalog',
    nota: 'Su llave empieza por SG_. El saldo es del espacio de trabajo, no de la llave.',
    capacidades: ['imagen-video', 'lipsync']
  },
  {
    id: 'pika',
    nombre: 'Pika',
    tipo: 'alojamiento',
    para: 'Una llave para Veo 3.1, Kling (con su control de movimiento), Seedance y Hailuo. El atajo a los que por su cuenta son difíciles.',
    url: 'https://dev.pika.art/keys',
    docs: 'https://dev.pika.art/docs',
    nota: 'El alta es de autoservicio, pero es de prepago: sin fondos, el primer pedido falla. Leer el saldo y el catálogo no se cobra.',
    capacidades: ['movimiento', 'imagen-video', 'video-video', 'lipsync', 'avatar']
  },
  {
    id: 'kling',
    nombre: 'Kling',
    tipo: 'modelos',
    para: 'Motion Control copia el movimiento de un video guía sobre tu personaje. También sincronía labial y avatares.',
    url: 'https://kling.ai/dev/api-key',
    docs: 'https://kling.ai/document-api',
    nota: 'La llave se enseña una sola vez. Lo que te queda se compra por paquetes, y Kling avisa de que ese número va 12 horas atrasado.',
    capacidades: ['movimiento', 'imagen-video', 'video-video', 'lipsync', 'avatar', 'voz']
  },
  {
    id: 'magichour',
    nombre: 'Magic Hour',
    tipo: 'modelos',
    para: 'El más fácil de probar: tiene plan gratis. Sincronía labial, foto parlante, cambiar de personaje y anuncios UGC.',
    url: 'https://magichour.ai/developer?tab=api-keys',
    docs: 'https://docs.magichour.ai/',
    sdk: 'magic-hour',
    nota: 'No hace falta plan de pago para usar su API. Trae un servidor de prueba que no gasta créditos.',
    capacidades: ['movimiento', 'imagen-video', 'video-video', 'lipsync', 'avatar', 'voz']
  },
  {
    id: 'runway',
    nombre: 'Runway',
    tipo: 'modelos',
    para: 'Act-Two copia la actuación de un video guía sobre tu personaje. También Gen-4.',
    url: 'https://dev.runway.com/',
    docs: 'https://docs.dev.runwayml.com/',
    sdk: '@runwayml/sdk',
    nota: 'La llave es de un proyecto del portal de desarrollo y empieza por «key_». Es de prepago: hay que meterle 10 USD antes del primer video, y no da créditos gratis. Se enseña una sola vez.',
    capacidades: ['movimiento', 'imagen-video', 'video-video', 'avatar', 'voz']
  },
  {
    id: 'minimax',
    nombre: 'Hailuo (MiniMax)',
    tipo: 'modelos',
    para: 'Video económico de MiniMax, con su propia API.',
    url: 'https://www.minimax.io/platform/user-center/basic-information/interface-key',
    docs: 'https://www.minimax.io/platform/document',
    capacidades: ['imagen-video', 'voz']
  },
  {
    id: 'hedra',
    nombre: 'Hedra',
    tipo: 'avatares',
    para: 'Character-3: una foto y un audio, y la persona habla. No copia el cuerpo.',
    url: 'https://www.hedra.com/develop/api-keys',
    docs: 'https://www.hedra.com/docs/pages/developer/v3/authentication',
    sdk: '@hedra/sdk',
    // El único de los 17 que declara su propia API como recurso protegido, y no solo su MCP: por eso se puede entrar.
    oauth: 'https://api.hedra.com',
    nota: 'Su API cobra de un monedero en dólares aparte de los créditos de tu plan Studio: hay que ponerle fondos en hedra.com/develop/billing. No tiene nivel gratis.',
    capacidades: ['avatar', 'lipsync', 'voz']
  },
  {
    id: 'heygen',
    nombre: 'HeyGen',
    tipo: 'avatares',
    para: 'Lo más completo: avatares de stock o clonados, con voz, y sincronía labial sobre un video tuyo.',
    url: 'https://platform.heygen.com/api-keys',
    docs: 'https://docs.heygen.com/',
    nota: 'No se sabe si su plan gratis deja llamar a la API sin comprar créditos. Sloth te dirá tu saldo al conectar.',
    capacidades: ['avatar', 'lipsync', 'voz']
  },
  {
    id: 'did',
    nombre: 'D-ID',
    tipo: 'avatares',
    para: 'Foto parlante: tu foto habla con el audio que le des.',
    url: 'https://studio.d-id.com/account-settings',
    docs: 'https://docs.d-id.com/',
    nota: 'Su llave es «usuario:clave» y se enseña una sola vez. Sus propios documentos no aclaran si va tal cual o en base64, así que Sloth prueba las dos.',
    capacidades: ['avatar', 'lipsync', 'voz']
  },
  {
    id: 'tavus',
    nombre: 'Tavus',
    tipo: 'avatares',
    para: 'Réplicas tuyas en video, entrenadas con un video de consentimiento. Su fuerte es la conversación en vivo.',
    url: 'https://maker.tavus.io/dev',
    docs: 'https://docs.tavus.io/',
    nota: 'No parte de «tu foto y tu audio»: primero entrena una réplica tuya. No publica tu saldo.',
    capacidades: ['avatar', 'lipsync']
  },
  {
    id: 'sync',
    nombre: 'Sync Labs',
    tipo: 'avatares',
    para: 'Cambia el audio de un video y le ajusta la boca. El paso final del UGC.',
    url: 'https://sync.so/settings/api-keys',
    docs: 'https://sync.so/docs',
    sdk: '@sync.so/sdk',
    nota: 'El más fácil de probar: la cuenta gratis trae 3 generaciones al mes de hasta 15 s. No publica tu saldo.',
    capacidades: ['lipsync']
  },
  {
    id: 'akool',
    nombre: 'Akool',
    tipo: 'avatares',
    para: 'Sincronía labial y foto parlante, con saldo a la vista. De los pocos que publica sus créditos.',
    url: 'https://www.akool.com/',
    docs: 'https://docs.akool.com/',
    nota: 'La llave está en tu panel, en las credenciales de API. Lo que genera caduca a los 7 días: bájalo antes.',
    capacidades: ['avatar', 'lipsync']
  },
  {
    id: 'creatify',
    nombre: 'Creatify',
    tipo: 'anuncios',
    para: 'Anuncios UGC de producto desde una URL o unas fotos, con actores de IA.',
    url: 'https://app.creatify.ai/',
    docs: 'https://docs.creatify.ai/',
    segunda: 'ID de API',
    nota: 'En app.creatify.ai, pulsa el nombre de tu cuenta (arriba a la izquierda) → API Dashboard → Show API Keys. Pide suscripción activa.',
    capacidades: ['avatar', 'voz']
  },
  {
    id: 'arcads',
    nombre: 'Arcads',
    tipo: 'anuncios',
    para: 'Anuncios con actores de IA, y un modo guiado por audio que mueve a la persona con tu voz.',
    url: 'https://app.arcads.ai/',
    docs: 'https://external-api.arcads.ai/docs',
    segunda: 'Client ID',
    nota: 'En Arcads, Settings → Public API → Generate credentials. El Client Secret se enseña una sola vez. La app y la API gastan el mismo saldo.',
    capacidades: ['avatar', 'lipsync', 'voz']
  },
  {
    id: 'captions',
    nombre: 'Captions (Mirage)',
    tipo: 'anuncios',
    para: 'Su API, Mirage: le das un audio y una imagen o un video, y mueve a la persona con esa voz.',
    url: 'https://platform.mirage.app/',
    docs: 'https://captions.ai/help/docs/api/overview',
    nota: 'La llave sale de platform.mirage.app, no de tu cuenta de Captions. Si se lo ofreces a otros, tienes que poner «Powered by Captions» enlazado a su web.',
    capacidades: ['avatar', 'lipsync']
  }
]

/** La variable de entorno donde vive la llave de un proveedor. */
export const variableUgc = (id: string, n = 1) => `SLOTH_UGC_${id.replace(/[^a-z0-9]/gi, '_').toUpperCase()}_KEY${n > 1 ? `_${n}` : ''}`
/** La de la segunda parte, cuando su API pide dos (el id de la cuenta). */
export const variableUgcSegunda = (id: string, n = 1) => `${variableUgc(id, n)}_ID`
/** Cuántas llaves caben por proveedor. Son cuentas de verdad, no un almacén: con ocho sobra. */
export const LLAVES_UGC = 8
