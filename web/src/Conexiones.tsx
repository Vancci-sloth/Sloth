import type { CSSProperties } from 'react'
import { arrobaDe, NOMBRE_RED, normalizarRed, REDES_PERFIL, type RedPerfil } from '../../shared/redes-perfil'
import { Icono } from './Iconos'
import { Logo } from './Logos'
import './Conexiones.css'

const EJEMPLO: Record<RedPerfil, string> = { youtube: '@tucanal', tiktok: '@tuusuario', instagram: '@tuusuario', x: '@tuusuario' }

interface Props {
  escritas: Record<RedPerfil, string>
  malas: RedPerfil[]
  cambia: (red: RedPerfil, valor: string) => void
  guardar: () => void
}

/** Tus redes, cada una en su ficha con su color: se ve de un vistazo cuáles están enlazadas. */
export function Conexiones({ escritas, malas, cambia, guardar }: Props) {
  const enlaces = REDES_PERFIL.map((r) => normalizarRed(r, escritas[r]))
  const listas = enlaces.filter(Boolean).length
  return (
    <>
      <div className="conex-cuenta">
        <span>{listas} de {REDES_PERFIL.length} enlazadas</span>
        <div aria-hidden="true">{REDES_PERFIL.map((r, n) => <i key={r} data-red={r} data-lista={enlaces[n] ? '' : undefined} />)}</div>
      </div>
      <div className="conex-malla">
        {REDES_PERFIL.map((r, n) => {
          const mala = malas.includes(r), url = enlaces[n]
          return (
            <div key={r} className="conex" data-red={r} data-lista={url ? '' : undefined} data-mala={mala || undefined} style={{ '--turno': n } as CSSProperties}>
              <div className="conex-arriba">
                <Logo de={r} />
                <div>
                  <b>{NOMBRE_RED[r]}</b>
                  <small>{url ? <><Icono de="palomita" /> Enlazada</> : 'Sin enlazar'}</small>
                </div>
                {url && <a href={url} target="_blank" rel="noreferrer" title={`Abrir tu perfil de ${NOMBRE_RED[r]}`}><Icono de="fuera" /></a>}
                {escritas[r] && <button title={`Quitar ${NOMBRE_RED[r]}`} onClick={() => cambia(r, '')}><Icono de="cerrar" /></button>}
              </div>
              <input
                value={escritas[r]}
                maxLength={31}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label={NOMBRE_RED[r]}
                aria-invalid={mala}
                placeholder={EJEMPLO[r]}
                onChange={(e) => cambia(r, e.target.value)}
                // Al salir, el usuario queda con su arroba.
                onBlur={() => {
                  const limpio = normalizarRed(r, escritas[r])
                  if (limpio !== null && arrobaDe(r, limpio) !== escritas[r]) cambia(r, arrobaDe(r, limpio))
                }}
                onKeyDown={(e) => e.key === 'Enter' && guardar()}
              />
              {mala && <p>Escribe solo tu @usuario de {NOMBRE_RED[r]}, sin enlaces.</p>}
            </div>
          )
        })}
      </div>
    </>
  )
}
