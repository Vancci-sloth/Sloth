import { useState } from 'react'
import { marcoDeSloth, MARCOS_SLOTH, type MarcoFoto } from '../../shared/redes-perfil'
import type { Autor } from '../../shared/types'
import { Cara } from './Comunidad'
import { Icono } from './Iconos'
import { MarcoDeSloth } from './MarcoSloth'
import './MarcoSloth.css'

interface Props {
  autor: Autor
  puesto?: MarcoFoto
  /** Apoya Sloth (o es quien lo crea): puede ponerse los suyos. */
  apoya: boolean
  poner: (marco?: MarcoFoto) => void
}

const GRUPOS = [
  { apoyo: false, nombre: 'Marcos de regalo', nota: 'Para todos' },
  { apoyo: true, nombre: 'Para quienes apoyan Sloth', nota: 'Gracias por sostenerlo' }
]

/** Elegir el marco de tu foto entre los de Sloth. */
export function MarcosSloth({ autor, puesto, apoya, poner }: Props) {
  const [aviso, avisar] = useState(false)
  return (
    <>
      {GRUPOS.map((g) => (
        <div key={g.nombre} className="msloth-grupo" data-apoyo={g.apoyo || undefined}>
          <h3 className="miperfil-subtitulo">{g.nombre} <small>{g.nota}</small></h3>
          <div className="msloth-malla" role="radiogroup" aria-label={g.nombre}>
            {!g.apoyo && (
              <button role="radio" aria-checked={!marcoDeSloth(puesto)} onClick={() => poner(undefined)}>
                <span className="msloth-cara"><Cara autor={autor} /></span>
                <b>Ninguno</b>
              </button>
            )}
            {MARCOS_SLOTH.filter((m) => m.apoyo === g.apoyo).map((m) => {
              const cerrado = m.apoyo && !apoya
              return (
                <button key={m.id} role="radio" aria-checked={puesto === m.id} aria-disabled={cerrado || undefined} title={cerrado ? `${m.nombre}: para quienes apoyan Sloth` : m.nombre} onClick={() => (cerrado ? avisar(true) : poner(m.id))}>
                  <span className="msloth-cara"><Cara autor={autor} /><MarcoDeSloth id={m.id} /></span>
                  <b>{m.nombre}</b>
                  {cerrado && <i className="msloth-candado"><Icono de="candado" /></i>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {aviso && <p className="msloth-aviso" role="status">Ese marco se desbloquea apoyando a Sloth.</p>}
    </>
  )
}
