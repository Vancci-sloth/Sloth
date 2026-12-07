/**
 * Las redes que cada quien enlaza en su perfil de la comunidad (`web/src/MiPerfil.tsx`): YouTube, TikTok, Instagram y X.
 * Se escribe solo el usuario (`@sloth`), nunca un enlace: así nadie cuela uno malicioso. `normalizarRed` arma con él la
 * URL https del perfil en el dominio de esa red.
 *
 * Lo usan la app, para avisar al escribir, y el Worker (`licencias/src/comunidad.ts`), que es quien manda: guarda solo lo
 * que sale de aquí. Al dibujarlas se vuelven a pasar por `redesValidas`, así un dato viejo o tocado a mano no llega a un `href`.
 */

export const REDES_PERFIL = ['youtube', 'tiktok', 'instagram', 'x'] as const
export type RedPerfil = (typeof REDES_PERFIL)[number]
/** La URL del perfil en cada red. Las que no se pusieron, no están. */
export type RedesPerfil = Partial<Record<RedPerfil, string>>

export const NOMBRE_RED: Record<RedPerfil, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', x: 'X' }

interface Regla {
  usuario: RegExp
  /** Lo que va después del dominio y no es el perfil de nadie. */
  reservadas: string[]
  url(usuario: string): string
}

const REGLAS: Record<RedPerfil, Regla> = {
  youtube: {
    usuario: /^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/,
    reservadas: [],
    url: (u) => `https://www.youtube.com/@${u}`
  },
  tiktok: {
    usuario: /^[A-Za-z0-9._]{2,24}$/,
    reservadas: [],
    url: (u) => `https://www.tiktok.com/@${u}`
  },
  instagram: {
    usuario: /^[A-Za-z0-9._]{1,30}$/,
    reservadas: ['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv', 'about', 'developer', 'legal'],
    url: (u) => `https://www.instagram.com/${u}/`
  },
  x: {
    usuario: /^[A-Za-z0-9_]{1,15}$/,
    reservadas: ['home', 'i', 'search', 'explore', 'intent', 'share', 'hashtag', 'settings', 'messages', 'notifications', 'login', 'signup', 'compose', 'tos', 'privacy'],
    url: (u) => `https://x.com/${u}`
  }
}

/**
 * El usuario que se escribió para `red` (con o sin arroba), como la URL de ese perfil. `''` si no se escribió nada (se
 * quita la red) y `null` si no es un usuario: un enlace, tampoco.
 */
export function normalizarRed(red: RedPerfil, valor: unknown): string | null {
  const regla = REGLAS[red]
  if (!regla || (valor !== undefined && valor !== null && typeof valor !== 'string')) return null
  const escrito = (valor ?? '').trim()
  if (!escrito) return ''
  const usuario = escrito.replace(/^@/, '')
  return regla.usuario.test(usuario) && !regla.reservadas.includes(usuario.toLowerCase()) ? regla.url(usuario) : null
}

/** La URL guardada de un perfil, otra vez como se escribe: `@usuario`. Si no es una de las que arma `normalizarRed`, sale tal cual. */
export function arrobaDe(red: RedPerfil, valor: string): string {
  const usuario = valor.replace(/^https:\/\/[^/]+\/@?/, '').replace(/\/$/, '')
  return usuario && normalizarRed(red, usuario) === valor ? `@${usuario}` : valor
}

/**
 * Las redes de un perfil, ya en su forma (`normalizarRed`). Las vacías se quitan. Si alguna no vale, dice cuál
 * (`mala`) y no da ninguna.
 */
export function normalizarRedes(valor: unknown): { redes: RedesPerfil; mala?: RedPerfil } {
  const redes: RedesPerfil = {}
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return { redes }
  for (const red of REDES_PERFIL) {
    const url = normalizarRed(red, (valor as Record<string, unknown>)[red])
    if (url === null) return { redes: {}, mala: red }
    if (url) redes[red] = url
  }
  return { redes }
}

/** De lo guardado, solo lo que sigue siendo la URL de un perfil de su red: lo único que se dibuja como enlace. */
export function redesValidas(valor: unknown): RedesPerfil {
  const redes: RedesPerfil = {}
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return redes
  for (const red of REDES_PERFIL) {
    const url = (valor as Record<string, unknown>)[red]
    if (typeof url === 'string' && url && normalizarRed(red, arrobaDe(red, url)) === url) redes[red] = url
  }
  return redes
}

/** Lo más que mide lo que alguien cuenta de sí en su perfil: lo corta el editor al escribir y el Worker al guardar. */
export const BIO_PERFIL = 240

/**
 * El tema de un perfil: los dos colores que tiñen su tarjeta en degradado (y su banner, si no puso uno), el marco de su
 * foto y cómo se escribe su nombre (`EstiloNombre`: una fuente, un efecto y sus dos colores).
 *
 * Nada de esto es CSS de quien lo elige: las fuentes, los efectos y los marcos son listas cerradas (la app pone el CSS de
 * cada uno, `web/src/EstiloNombre.css`), y los colores, lo único de un perfil que no sale de la paleta, solo valen como
 * `#rrggbb`. El Worker guarda lo que sale de `temaValido`, y la app lo vuelve a pasar por ahí antes de pintar.
 */
export const FUENTES_NOMBRE = ['normal', 'redonda', 'condensada', 'gruesa', 'serif', 'clasica', 'mono', 'maquina', 'manuscrita'] as const
export type FuenteNombre = (typeof FUENTES_NOMBRE)[number]
export const EFECTOS_NOMBRE = ['liso', 'degradado', 'brillo', 'contorno', 'sombra', 'multicolor'] as const
export type EfectoNombre = (typeof EFECTOS_NOMBRE)[number]
/**
 * Los marcos de Sloth: un perezoso alrededor de la foto. Vienen puestos de fábrica: unos de regalo para cualquiera y
 * otros (`apoyo`) para quienes apoyan Sloth. Para añadir uno: aquí y su dibujo en `web/src/MarcoSloth.tsx`.
 */
export const MARCOS_SLOTH = [
  { id: 'sloth-abrazo', nombre: 'Abrazo', apoyo: false },
  { id: 'sloth-rama', nombre: 'En la rama', apoyo: false },
  { id: 'sloth-siesta', nombre: 'Siesta', apoyo: false },
  { id: 'sloth-hojas', nombre: 'Entre hojas', apoyo: false },
  { id: 'sloth-rey', nombre: 'Rey perezoso', apoyo: true },
  { id: 'sloth-noche', nombre: 'Buenas noches', apoyo: true },
  { id: 'sloth-fiesta', nombre: 'Fiesta', apoyo: true },
  { id: 'sloth-oro', nombre: 'Sello de oro', apoyo: true }
] as const
export type MarcoSlothId = (typeof MARCOS_SLOTH)[number]['id']
export const marcoDeSloth = (v: unknown) => MARCOS_SLOTH.find((m) => m.id === v)
/** Los aros de antes: ya no se ofrecen, pero quien tiene uno lo conserva. */
export const AROS_FOTO = ['aro', 'doble', 'brillo'] as const
export const MARCOS_FOTO = [...AROS_FOTO, ...MARCOS_SLOTH.map((m) => m.id)] as const
export type MarcoFoto = (typeof AROS_FOTO)[number] | MarcoSlothId
export const FICHAS_BIENVENIDA = 100
export const DECORACIONES = [
  { id: 'orbita', nombre: 'Órbita', precio: 25 },
  { id: 'prisma', nombre: 'Prisma', precio: 35 },
  { id: 'eclipse', nombre: 'Eclipse', precio: 40 },
  { id: 'felino', nombre: 'Gato de medianoche', precio: 0 },
  { id: 'fenix', nombre: 'Alas de fénix', precio: 30 },
  { id: 'laurel', nombre: 'Laurel dorado', precio: 0 },
  { id: 'escarcha', nombre: 'Corona de escarcha', precio: 20 },
  { id: 'auriculares', nombre: 'Pulso estéreo', precio: 25 },
  { id: 'burbujas', nombre: 'Burbujas de nácar', precio: 15 },
  { id: 'mariposas', nombre: 'Vals de mariposas', precio: 30 },
  { id: 'angel', nombre: 'Aureola', precio: 25 },
  { id: 'sakura', nombre: 'Flor de cerezo', precio: 20 },
  { id: 'conejo', nombre: 'Conejo lunar', precio: 25 },
  { id: 'corazones', nombre: 'Latidos', precio: 15 },
  { id: 'luna', nombre: 'Luna de sangre', precio: 40 }
] as const
export type Decoracion = (typeof DECORACIONES)[number]['id']
/** Los efectos de perfil: un dibujo animado sobre toda la tarjeta. Sus `id` llevan `ef-`: se compran junto a las decoraciones. */
export const EFECTOS_PERFIL = [
  { id: 'ef-alas', nombre: 'Alas quebradas', precio: 40 },
  { id: 'ef-carmesi', nombre: 'Cuervos de luna carmesí', precio: 45 },
  { id: 'ef-kitsune', nombre: 'Espíritu kitsune', precio: 35 },
  { id: 'ef-estrellas', nombre: 'Marea de estrellas', precio: 30 },
  { id: 'ef-luces', nombre: 'Luces de fiesta', precio: 0 },
  { id: 'ef-petalos', nombre: 'Rosa susurrante', precio: 25 },
  { id: 'ef-llamas', nombre: 'Venganza', precio: 35 },
  { id: 'ef-nevada', nombre: 'Primera nevada', precio: 0 },
  { id: 'ef-marino', nombre: 'Fondo marino', precio: 20 },
  { id: 'ef-tormenta', nombre: 'Tormenta eléctrica', precio: 30 }
] as const
export type Efecto = (typeof EFECTOS_PERFIL)[number]['id']
export interface ColeccionPerfil {
  saldo: number
  propias: (Decoracion | Efecto)[]
  /** Las que marcaste con el corazón. Un servidor de antes no la manda. */
  favoritas?: (Decoracion | Efecto)[]
  /** La imagen del banner de la tienda, si el servidor manda una: https o `data:image/…;base64,…` (PNG, JPG, GIF o WebP). */
  portada?: string
  /** La del banner de los efectos de perfil, igual que `portada`. */
  portadaEfectos?: string
}

/** Cómo va el nombre de alguien. Lo que no está es lo de siempre: la fuente de Sloth, liso y del color del texto. */
export interface EstiloNombre {
  fuente?: FuenteNombre
  efecto?: EfectoNombre
  colores?: [string, string]
}
export interface TemaPerfil {
  colores?: [string, string]
  nombre?: EstiloNombre
  marco?: MarcoFoto
  decoracion?: Decoracion
  efecto?: Efecto
}

const COLOR = /^#[0-9a-f]{6}$/
const coloresDe = (v: unknown): [string, string] | undefined =>
  Array.isArray(v) && v.length === 2 && v.every((c) => typeof c === 'string' && COLOR.test(c.toLowerCase())) ? [v[0].toLowerCase(), v[1].toLowerCase()] : undefined
const deLista = <T extends string>(lista: readonly T[], v: unknown, normal: T): T | undefined => (typeof v === 'string' && v !== normal && (lista as readonly string[]).includes(v) ? (v as T) : undefined)

/** Lo que vale del estilo de un nombre, limpio; sin nada fuera de lo de siempre, `null`. */
export function estiloNombreValido(valor: unknown): EstiloNombre | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  const v = valor as Record<string, unknown>
  const fuente = deLista(FUENTES_NOMBRE, v.fuente, 'normal')
  const efecto = deLista(EFECTOS_NOMBRE, v.efecto, 'liso')
  const colores = coloresDe(v.colores)
  return fuente || efecto || colores ? { ...(fuente ? { fuente } : {}), ...(efecto ? { efecto } : {}), ...(colores ? { colores } : {}) } : null
}

/** Lo que vale de un tema, limpio. Sin nada, `null`: no hay tema. Lo usan el Worker al guardar y la app antes de pintar. */
export function temaValido(valor: unknown): TemaPerfil | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  const v = valor as Record<string, unknown>
  const colores = coloresDe(v.colores)
  const nombre = estiloNombreValido(v.nombre)
  const marco = deLista(MARCOS_FOTO, v.marco, '' as MarcoFoto)
  const decoracion = DECORACIONES.find((d) => d.id === v.decoracion)?.id
  const efecto = EFECTOS_PERFIL.find((e) => e.id === v.efecto)?.id
  return colores || nombre || marco || decoracion || efecto ? { ...(colores ? { colores } : {}), ...(nombre ? { nombre } : {}), ...(marco ? { marco } : {}), ...(decoracion ? { decoracion } : {}), ...(efecto ? { efecto } : {}) } : null
}

/** Cuánto de cada color lleva el fondo de la tarjeta; el resto es el negro de Sloth (`--bg`). Va igual en `Perfil.css`. */
export const TINTE_TARJETA = 0.7
const FONDO = [13, 13, 13]
const canales = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** La luminancia de un color (WCAG), de 0 (negro) a 1 (blanco). */
function luminancia([r, g, b]: number[]): number {
  const lineal = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lineal(r) + 0.7152 * lineal(g) + 0.0722 * lineal(b)
}

/**
 * De qué color va el texto sobre una tarjeta teñida con esos dos colores: `oscuro` si el fondo que dejan (ya mezclados
 * con el negro, a media altura del degradado) es tan claro que el texto claro de siempre no se leería; si no, `claro`.
 * El corte es donde el texto oscuro empieza a contrastar más que el claro.
 */
export function textoSobre(colores: [string, string]): 'claro' | 'oscuro' {
  const [a, b] = colores.map(canales)
  const medio = a.map((c, i) => ((c + b[i]) / 2) * TINTE_TARJETA + FONDO[i] * (1 - TINTE_TARJETA))
  return luminancia(medio) > 0.18 ? 'oscuro' : 'claro'
}
