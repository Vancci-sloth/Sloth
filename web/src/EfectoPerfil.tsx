import { type CSSProperties, useId } from 'react'
import type { Efecto } from '../../shared/redes-perfil'
import './EfectoPerfil.css'

/** Números fijos «al azar»: el mismo dibujo en cada pintada. */
const azar = (i: number, tope: number, semilla = 37) => (i * semilla + 11) % tope
const veces = (n: number) => Array.from({ length: n }, (_, i) => i)
/** Cuánto tarda y por dónde va de su vuelta. El retraso negativo reparte las piezas: quieto ya se ve lleno. */
const ritmo = (dura: number, i: number) => ({ '--dura': `${dura}s`, '--desde': `${-((i * 0.731) % 1) * dura}s`, '--pasos': Math.round(dura * 30) }) as CSSProperties
const destello = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`
const cuervo = 'M0 0C-3 -5 -9 -7 -15 -3C-10 -3 -8 -1 -6 2C-3 1 -2 3 0 5C2 3 3 1 6 2C8 -1 10 -3 15 -3C9 -7 3 -5 0 0Z'
const llama = (x: number, alto: number, ancho: number) => `M${x - ancho} 152C${x - ancho * 1.4} ${152 - alto * 0.5} ${x + ancho * 0.2} ${152 - alto * 0.55} ${x - ancho * 0.1} ${152 - alto}C${x + ancho * 1.1} ${152 - alto * 0.6} ${x + ancho * 1.6} ${152 - alto * 0.35} ${x + ancho} 152Z`

const chispas = (n: number, color = 'var(--gris-50)') => veces(n).map((i) => <path key={`c${i}`} className="efe-late" style={ritmo(1.8 + azar(i, 5) * 0.3, i)} d={destello(azar(i, 96, 41) + 2, azar(i, 140, 59) + 5, 1.4 + azar(i, 3))} fill={color} />)

/**
 * Un efecto de perfil: un SVG animado que cubre la tarjeta entera. Su movimiento está en `EfectoPerfil.css`.
 * No atrapa el cursor y deja leer lo de debajo.
 */
export function EfectoDePerfil({ id }: { id?: Efecto }) {
  const tinta = useId()
  if (!id) return null
  const luz = `url(#${tinta}-luz)`, velo = `url(#${tinta}-velo)`
  const donde = id === 'ef-llamas' ? 'xMidYMax slice' : 'xMidYMin slice'
  return (
    <svg key={id} className="efecto-perfil" data-efecto={id} viewBox="0 0 100 150" preserveAspectRatio={donde} aria-hidden="true">
      <defs>
        <radialGradient id={`${tinta}-luz`}><stop stopColor="var(--efe-a)" stopOpacity=".95" /><stop offset=".45" stopColor="var(--efe-b)" stopOpacity=".4" /><stop offset="1" stopColor="var(--efe-b)" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${tinta}-velo`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--efe-b)" stopOpacity="0" /><stop offset="1" stopColor="var(--efe-b)" stopOpacity=".55" /></linearGradient>
      </defs>

      {id === 'ef-alas' && <>
        <circle className="efe-late" style={ritmo(3.2, 0)} cx="66" cy="62" r="46" fill={luz} />
        <g transform="translate(66 62) rotate(-18)"><g className="efe-flota" style={ritmo(3.6, 1)}>
          {[1, -1].map((l) => <g key={l} transform={`scale(${l} 1)`}><g className="efe-aletea" style={ritmo(1.5, 0)} fill="var(--efe-a)">
            <path d="M1 0C6 -24 30 -34 36 -22C39 -13 31 -9 35 -4C28 0 14 3 1 2Z" />
            <path d="M1 3C16 3 28 9 24 19C21 26 17 19 12 27C6 24 2 13 1 3Z" opacity=".8" />
            <path d="M3 0L30 -22M3 1L33 -8M3 4L21 19" stroke="var(--efe-b)" strokeWidth=".7" fill="none" />
          </g></g>)}
          <path d="M0 -10V16M0 -9L-5 -17M0 -9L5 -17" stroke="var(--gris-50)" strokeWidth="1.2" fill="none" />
        </g></g>
        {veces(14).map((i) => <path key={i} className="efe-cae" style={ritmo(4 + azar(i, 4), i)} d={`M${38 + azar(i, 58)} -8l4 2l-2 4Z`} fill="var(--efe-a)" />)}
        {chispas(10)}
      </>}

      {id === 'ef-carmesi' && <>
        <rect width="100" height="150" fill={velo} />
        <circle className="efe-late" style={ritmo(4, 0)} cx="68" cy="34" r="44" fill={luz} />
        <circle cx="68" cy="34" r="22" fill="var(--efe-a)" />
        <g fill="var(--efe-b)" opacity=".55"><circle cx="60" cy="27" r="5" /><circle cx="76" cy="41" r="7" /><circle cx="73" cy="24" r="3" /></g>
        {veces(7).map((i) => <g key={i} transform={`translate(0 ${12 + azar(i, 82, 29)}) scale(${0.45 + azar(i, 5) * 0.12})`}><g className="efe-cruza" style={ritmo(6 + azar(i, 5), i)}><g className="efe-aletea" style={ritmo(0.6, i)}><path d={cuervo} fill="var(--negro)" stroke="var(--efe-a)" strokeWidth=".5" /></g></g></g>)}
        {chispas(6, 'var(--efe-a)')}
      </>}

      {id === 'ef-kitsune' && <>
        <circle className="efe-late" style={ritmo(5, 0)} cx="70" cy="28" r="38" fill={luz} />
        <circle cx="70" cy="28" r="16" fill="var(--gris-50)" />
        {veces(4).map((i) => <g key={i} transform={`translate(0 ${24 + i * 9})`}><path className="efe-cruza" style={ritmo(14 + i * 3, i + 1)} d="M0 0q4 -9 13 -5q8 -9 17 0q11 -2 12 7H-2Z" fill="var(--gris-300)" opacity=".45" /></g>)}
        {veces(9).map((i) => <g key={i} transform={`translate(${6 + azar(i, 90, 43)} 0)`}><g className="efe-sube" style={ritmo(4 + azar(i, 4), i)}><circle r="7" fill={luz} /><path d="M0 -7C5 -2 5 3 0 4C-5 3 -4 -1 -1 -2C-2 0 0 0 0 0C2 -2 0 -4 0 -7Z" fill="var(--efe-a)" /></g></g>)}
        {chispas(9)}
      </>}

      {id === 'ef-estrellas' && <>
        <rect width="100" height="150" fill={velo} opacity=".6" />
        {veces(9).map((i) => <g key={i} transform={`translate(${12 + azar(i, 120, 47)} ${azar(i, 40, 23) - 20}) rotate(35)`}><g className="efe-cae" style={ritmo(2.6 + azar(i, 4) * 0.6, i)}>
          <path d="M0 -26L1.2 0H-1.2Z" fill="var(--efe-a)" opacity=".7" /><circle r="5" fill={luz} /><path d={destello(0, 0, 3.6)} fill="var(--gris-50)" /></g></g>)}
        {chispas(14)}
      </>}

      {id === 'ef-luces' && <>
        {[[8, 16], [27, 13]].map(([y, panza], f) => <g key={f}>
          <path d={`M-4 ${y}Q25 ${y + panza} 50 ${y}T104 ${y}`} fill="none" stroke="var(--gris-600)" strokeWidth=".7" />
          {veces(f ? 5 : 8).map((i) => {
            const t = (i + 0.5) / (f ? 5 : 8) * 2, u = t % 1
            const x = (t < 1 ? 0 : 50) + u * 52 - 2, alto = y + (t < 1 ? 1 : -1) * 2 * u * (1 - u) * panza
            const color = ['var(--acento-segmind)', 'var(--ok)', 'var(--acento-captions)', 'var(--acento-instagram-final)'][(i + f) % 4]
            return <g key={i} className="efe-titila" style={ritmo(1.6, i * 3 + f)}><circle cx={x} cy={alto + 3.5} r="7" fill={color} opacity=".25" /><ellipse cx={x} cy={alto + 3.5} rx="2.3" ry="3.4" fill={color} /></g>
          })}
        </g>)}
        {veces(12).map((i) => <circle key={i} className="efe-cae" style={ritmo(7 + azar(i, 5), i)} cx={azar(i, 100, 53)} cy="-6" r={0.8 + azar(i, 3) * 0.4} fill="var(--gris-50)" />)}
      </>}

      {id === 'ef-petalos' && <>
        <circle className="efe-late" style={ritmo(4.5, 0)} cx="86" cy="20" r="40" fill={luz} />
        {veces(16).map((i) => <g key={i} transform={`translate(${azar(i, 110, 41) - 4} 0) scale(${0.55 + azar(i, 6) * 0.15})`}><g className="efe-cae" style={ritmo(5 + azar(i, 5), i)}><path className="efe-gira" style={ritmo(3 + azar(i, 3), i)} d="M0 -7C7 -5 7 4 0 7C-3 3 -7 2 -5 -3C-4 -6 -2 -7 0 -7Z" fill={i % 3 ? 'var(--efe-a)' : 'var(--efe-b)'} /></g></g>)}
        {chispas(11)}
      </>}

      {id === 'ef-llamas' && <>
        <rect width="100" height="152" fill={velo} />
        {[[6, 62, 11], [22, 38, 10], [80, 44, 11], [95, 70, 12], [50, 26, 14], [66, 33, 9], [36, 30, 9]].map(([x, alto, ancho], i) => <g key={i} className="efe-arde" style={ritmo(0.9 + (i % 3) * 0.25, i)}>
          <path d={llama(x, alto, ancho)} fill="var(--efe-b)" opacity=".85" /><path d={llama(x, alto * 0.6, ancho * 0.55)} fill="var(--efe-a)" /></g>)}
        {veces(16).map((i) => <g key={i} transform={`translate(${azar(i, 100, 47)} 0)`}><circle className="efe-sube" style={ritmo(2.6 + azar(i, 4) * 0.7, i)} r={0.7 + azar(i, 3) * 0.5} fill="var(--efe-a)" /></g>)}
      </>}

      {id === 'ef-nevada' && <>
        {veces(26).map((i) => <circle key={i} className="efe-cae" style={ritmo(5 + azar(i, 7), i)} cx={azar(i, 100, 53)} cy="-6" r={0.6 + azar(i, 4) * 0.45} fill="var(--gris-50)" />)}
        {veces(6).map((i) => <g key={i} transform={`translate(${8 + azar(i, 86, 31)} 0)`}><g className="efe-cae" style={ritmo(8 + azar(i, 4), i)}><path className="efe-gira" style={ritmo(6, i)} d="M0 -5V5M-4.3 -2.5L4.3 2.5M4.3 -2.5L-4.3 2.5" stroke="var(--efe-a)" strokeWidth="1" strokeLinecap="round" /></g></g>)}
        <path d="M0 150V138Q14 130 29 139T62 137T100 134V150Z" fill="var(--gris-50)" opacity=".75" />
      </>}

      {id === 'ef-marino' && <>
        <rect width="100" height="150" fill={velo} />
        <path className="efe-late" style={ritmo(5, 0)} d="M20 0L6 150H26L34 0ZM58 0L62 150H76L66 0Z" fill="var(--efe-a)" opacity=".16" />
        {veces(18).map((i) => <g key={i} transform={`translate(${azar(i, 96, 43) + 2} 0)`}><g className="efe-sube" style={ritmo(4 + azar(i, 6), i)}><circle r={1.2 + azar(i, 5) * 0.7} fill="none" stroke="var(--efe-a)" strokeWidth=".6" /><circle cx="-.6" cy="-.8" r=".6" fill="var(--gris-50)" /></g></g>)}
        {[[0, 54], [1, 76]].map(([i, y]) => <g key={i} transform={`translate(0 ${y})${i ? ' scale(.7)' : ''}`}><g className="efe-cruza" style={ritmo(11 + i * 4, i * 2 + 1)}><path d="M8 0C3 -6 -6 -5 -9 0C-6 5 3 6 8 0ZM-8 0L-15 -5V5Z" fill="var(--efe-a)" /></g></g>)}
      </>}

      {id === 'ef-tormenta' && <>
        <rect className="efe-relampago" style={ritmo(3.4, 0)} width="100" height="150" fill="var(--efe-a)" fillOpacity=".16" />
        {['M80 -2L68 30H77L62 66L67 40H59L70 -2Z', 'M22 -2L30 24H23L34 54L18 28H25L12 -2Z'].map((d, i) => <path key={i} className="efe-relampago" style={ritmo(3.4 + i * 1.3, i)} d={d} fill="var(--gris-50)" stroke="var(--efe-a)" strokeWidth="1.4" />)}
        {veces(28).map((i) => <g key={i} transform={`translate(${azar(i, 125, 47)} 0) rotate(18)`}><path className="efe-cae" style={ritmo(0.9 + azar(i, 4) * 0.2, i)} d="M0 -12V-3" stroke="var(--efe-a)" strokeWidth=".7" opacity=".75" /></g>)}
        <path d="M-6 6Q4 -8 20 0Q34 -10 50 1Q66 -9 80 0Q96 -8 106 6V-8H-6Z" fill="var(--gris-700)" />
      </>}
    </svg>
  )
}
