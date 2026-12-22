import { type ReactNode, useEffect, useId, useState } from 'react'
import type { Autor, CategoriaComunidad, FeedComunidad, Presencia, PublicacionComunidad } from '../../shared/types'
import { Desplegable } from './Desplegable'
import { TarjetasEnlaces } from './Enlaces'
import { conEstilo } from './estiloNombre'
import { LINK } from './etiquetas'
import { Icono as IconoBase, type NombreIcono, trazosDe } from './Iconos'
import { mientrasSeVe } from './recordado'

export const SECCIONES: { id: CategoriaComunidad; nombre: string; icono: NombreIcono; escribe: string }[] = [
  { id: 'general', nombre: 'General', icono: 'hilo', escribe: 'Preséntate, platica o comparte lo que quieras.' },
  { id: 'hice', nombre: 'Lo que hice', icono: 'video', escribe: 'Cuenta cómo lo hiciste: el estilo, lo que le pediste a Sloth, lo que aprendiste.' },
  { id: 'ayuda', nombre: 'Ayuda', icono: 'pregunta', escribe: '¿Qué no te sale? Cuéntalo y, si puedes, pega una captura.' },
  { id: 'mejoras', nombre: 'Mejoras', icono: 'flechaArriba', escribe: '¿Qué le falta a Sloth o qué debería hacer mejor?' },
  { id: 'estilos', nombre: 'Estilos', icono: 'claqueta', escribe: 'Qué hace tu estilo.' },
  // Se publica desde «Modelos 3D», con «Compartir» en la ficha del modelo (`Modelos3DComunidad.tsx`).
  { id: 'modelos', nombre: 'Modelos 3D', icono: 'cubo', escribe: 'Qué es tu modelo y qué puede hacer.' },
  { id: 'anuncios', nombre: 'Anuncios', icono: 'megafono', escribe: '¿Qué hay de nuevo en Sloth?' }
]

export const seccionDe = (id: CategoriaComunidad) => SECCIONES.find((s) => s.id === id) ?? SECCIONES[0]

export type Yo = FeedComunidad['yo']

export const Icono = ({ de }: { de: NombreIcono }) => <IconoBase de={de} className="com-ico" />

/** «hace 5 min», «hace 3 h», «hace 2 d» y luego la fecha. */
export function hace(iso: string) {
  const ms = Date.parse(iso)
  const min = Math.floor((Date.now() - ms) / 60_000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  if (min < 24 * 60) return `hace ${Math.floor(min / 60)} h`
  if (min < 7 * 24 * 60) return `hace ${Math.floor(min / 60 / 24)} d`
  const d = new Date(ms)
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

/** `hace`, que se pone al día solo cada minuto: quien lo enseña no tiene que volver a dibujarse. */
export function Hace({ cuando }: { cuando: string }) {
  const [, latir] = useState(0)
  useEffect(() => mientrasSeVe(() => latir((n) => n + 1), 60_000), [])
  return <>{hace(cuando)}</>
}

export const fechaLarga = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'full', timeStyle: 'short' })

/** Al perfil de otro miembro (`PerfilDe` en `Perfil.tsx`). */
export const irAPerfilDe = (id: string) => void (location.hash = `/comunidad/miembro/${id}`)

/** Pide la vista previa de alguien (`VistaPerfil` en `Perfil.tsx`, que está montada con la comunidad), junto a `ancla`. */
export const VER_PERFIL = 'sloth-comunidad-perfil'
export type VerPerfil = { autor: Autor; ancla: HTMLElement }

/** Cómo se llama cada presencia. */
export const NOMBRE_PRESENCIA: Record<Presencia, string> = { 'en-linea': 'En línea', ausente: 'Ausente', 'no-molestar': 'No molestar', desconectado: 'Sin conexión' }

/**
 * El punto de presencia de alguien: verde en línea, una luna si está ausente, rojo con su raya en «no molestar» y un aro
 * gris sin conexión. Son formas de CSS (`.com-presencia`), no iconos. `suelto`: en una fila de texto, no sobre una cara.
 */
export function PuntoPresencia({ de, suelto }: { de: Presencia; suelto?: boolean }) {
  return <span className={`com-presencia${suelto ? ' suelto' : ''}`} data-estado={de} role="img" aria-label={NOMBRE_PRESENCIA[de]} title={suelto ? undefined : NOMBRE_PRESENCIA[de]} />
}

/**
 * Alguien, hecho botón: su cara o su nombre. Al pulsarlo sale su vista previa, como en Facebook, y no abre la
 * publicación donde está. `punto`: sobre su cara, cómo está ahora; sin conexión no lleva nada, que en el feed serían
 * casi todas.
 */
export function Persona({ autor, punto, children }: { autor: Autor; punto?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      className="com-persona"
      aria-haspopup="dialog"
      title={`Ver a ${autor.nombre || 'este miembro'}`}
      onClick={(e) => (e.stopPropagation(), dispatchEvent(new CustomEvent<VerPerfil>(VER_PERFIL, { detail: { autor, ancla: e.currentTarget } })))}
    >
      {children}
      {punto && autor.presencia && autor.presencia !== 'desconectado' && <PuntoPresencia de={autor.presencia} />}
    </button>
  )
}

/** Si hay un diálogo abierto en Sloth (confirmar, la rifa ganada, los avisos): los atajos de la comunidad no van. */
export const hayDialogo = () => !!document.querySelector('[aria-modal="true"], .modal, .com-avisos-panel, .com-vista-perfil')

/** Si la tecla va a algo donde se escribe (entonces no es un atajo). */
export const escribeEn = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** La cara de alguien: su foto, el logo de Sloth si es el creador sin foto, o su inicial. */
export function Cara({ autor, tam = '' }: { autor?: Autor; tam?: '' | 'chica' | 'grande' | 'enorme' }) {
  const clase = `com-cara ${tam}${autor?.insignia === 'fundador' || autor?.insignia === 'grande' ? ` aro-${autor.insignia}` : ''}`
  if (autor?.foto) return <img className={clase} src={autor.foto} alt="" loading="lazy" decoding="async" />
  if (autor?.creador)
    return (
      <span className={`${clase} sloth`}>
        <img src="/icon.svg" alt="" />
      </span>
    )
  return <span className={clase}>{(autor?.nombre.trim() || '·').charAt(0).toUpperCase()}</span>
}

/**
 * Las insignias, de más a menos. Fundador: corona con joyas y los tres colores de Sloth (coral, ámbar y verde). Donador
 * PRO: lo mismo en oro y crema, con una estrella. Apoya: solo el texto.
 */
export const INSIGNIAS = {
  fundador: { texto: 'Fundador', icono: 'corona', colores: ['var(--bad)', 'var(--amber-2)', 'var(--ok)'] },
  grande: { texto: 'Donador PRO', icono: 'estrella', colores: ['var(--amber)', 'color-mix(in srgb, var(--amber-2) 20%, var(--text))', 'var(--amber)'] },
  apoya: { texto: 'Apoya', icono: null, colores: null }
} as const

export function Nombre({ autor }: { autor: Autor }) {
  const insignia = autor.insignia && INSIGNIAS[autor.insignia]
  // Su nombre, con la fuente, el efecto y los colores que eligió (`estiloNombre.ts`).
  const estilo = conEstilo(autor.estilo)
  return (
    <span className="com-nombre">
      <span className={`com-nombre-texto${estilo.className}`} style={estilo.style}>
        {autor.nombre || 'Sin nombre'}
      </span>
      {autor.creador && <span className="com-creador">Creador</span>}
      {insignia && (
        <span className={`com-insignia ${autor.insignia}`}>
          {insignia.icono && <IconoInsignia de={insignia.icono} colores={insignia.colores} />}
          <span className="com-insignia-texto">{insignia.texto}</span>
        </span>
      )}
    </span>
  )
}

/** El icono de una insignia: su trazo en degradado con sus `colores`, relleno de un tinte y con sus joyas. */
export function IconoInsignia({ de, colores }: { de: 'corona' | 'estrella'; colores: readonly string[] }) {
  const id = 'insignia' + useId().replace(/[^A-Za-z0-9]/g, '')
  const [cuerpo, ...resto] = trazosDe(de)
  return (
    <svg className={`com-insignia-ico com-insignia-${de}`} viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {colores.map((c, i) => (
            <stop key={i} offset={i / (colores.length - 1)} style={{ stopColor: c }} />
          ))}
        </linearGradient>
      </defs>
      <path d={cuerpo} stroke={`url(#${id})`} className="com-insignia-cuerpo" />
      {resto.map((d) => (
        <path key={d} d={d} stroke={`url(#${id})`} />
      ))}
      {de === 'corona' ? (
        <>
          <circle cx="12" cy="3.4" r="1.7" className="com-joya roja" />
          <circle cx="2.6" cy="5.7" r="1.5" className="com-joya verde" />
          <circle cx="21.4" cy="5.7" r="1.5" className="com-joya verde" />
        </>
      ) : (
        <circle cx="12" cy="12.6" r="2" className="com-joya crema" />
      )}
    </svg>
  )
}

/** La sección donde va una publicación: Anuncios, solo para el creador. */
export function ElegirSeccion({ valor, creador, onCambio }: { valor: CategoriaComunidad; creador: boolean; onCambio(s: CategoriaComunidad): void }) {
  return (
    <Desplegable
      className="com-elegir"
      nombre="Sección"
      titulo="La sección donde se publica"
      icono={<Icono de={seccionDe(valor).icono} />}
      valor={valor}
      opciones={SECCIONES.filter((s) => creador || s.id !== 'anuncios').map((s) => ({ value: s.id, label: s.nombre }))}
      onCambio={(s) => onCambio(s as CategoriaComunidad)}
    />
  )
}

/** Cómo va una mejora: lo que dijo el creador. */
export function EstadoMejora({ p }: { p: PublicacionComunidad }) {
  if (p.categoria !== 'mejoras') return null
  if (p.estado === 'hecha')
    return (
      <span className="com-estado hecha">
        <Icono de="palomita" /> Hecha
      </span>
    )
  if (p.estado === 'haciendo') return <span className="com-estado haciendo">Se está haciendo</span>
  return <span className="com-estado">Idea</span>
}

/** Cómo está un estilo: incompleto, en revisión o pre-aprobado por Sloth. */
export function EstadoEstilo({ p }: { p: PublicacionComunidad }) {
  if (p.incompleto) return <span className="com-estado com-falta" title={`Le falta: ${p.incompleto.join('; ')}. No sale en la tienda hasta que se complete`}>Le falta completar</span>
  if (p.porAprobar)
    return (
      <span className="com-estado" title={p.publicaAun ? 'Su versión nueva espera su aprobación: mientras tanto la comunidad ve la de antes' : 'Solo lo ven quien lo compartió y el creador de Sloth, hasta que se apruebe'}>
        En revisión
      </span>
    )
  return p.preaprobada ? (
    <span className="com-estado hecha" title="Sloth le hizo la prueba, lo completó y lo arregló; su autor aún no dice si así está bien">
      <Icono de="escudo" /> Pre-aprobado por Sloth
    </span>
  ) : null
}

/** Las URLs únicas de un texto (las partes impares del split por `LINK`), hasta `max`, para su vista previa. */
export function enlacesDe(texto: string, max: number): string[] {
  return [...new Set(texto.split(new RegExp(`(${LINK.source})`, 'g')).filter((_, i) => i % 2))].slice(0, max)
}

/** El texto de una publicación o un comentario, con sus enlaces clicables y tarjetas de vista previa opcionales. */
export function Texto({ texto, className, conEnlaces }: { texto: string; className: string; conEnlaces?: boolean }) {
  const partes = texto.split(new RegExp(`(${LINK.source})`, 'g'))
  const enlaces = conEnlaces ? enlacesDe(texto, 4) : []
  const parrafo = (
    <p className={className}>
      {partes.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          p
        )
      )}
    </p>
  )
  if (!enlaces.length) return parrafo
  return (
    <>
      {parrafo}
      <TarjetasEnlaces enlaces={enlaces} />
    </>
  )
}
