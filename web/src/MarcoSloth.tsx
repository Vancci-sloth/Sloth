import { useId } from 'react'
import type { MarcoSlothId } from '../../shared/redes-perfil'
import './MarcoSloth.css'

const destello = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`
const hoja = (x: number, y: number, g: number, e = 1) => <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${g}) scale(${e})`}><path className="hoja" d="M0 0C3 -7 12 -8 16 -1C11 6 3 6 0 0Z" /><path className="nervio" d="M1 0Q8 -2 14 -1" /></g>

/** La cabeza del perezoso, centrada en el 0,0: pelo, cara crema, antifaz, ojos (o dormidos), nariz y sonrisa. */
function Cabeza({ dormido }: { dormido?: boolean }) {
  return (
    <g>
      <ellipse className="pelo" rx="17" ry="14.5" />
      <path className="mechon" d="M-4 -14Q0 -20 3 -14Q6 -18 7 -13" />
      <ellipse className="cara" cy="1.5" rx="13.5" ry="10.5" />
      {[1, -1].map((l) => (
        <g key={l} transform={`scale(${l} 1)`}>
          <path className="antifaz" d="M2.5 -3.5C7 -6 13 -2 13 4C10 6.5 4 3.5 2.5 -3.5Z" />
          {dormido ? <path className="parpado" d="M4.5 .5Q7 2.8 9.5 .5" /> : <><circle className="ojo" cx="6.8" cy="-.2" r="2" /><circle className="pupila" cx="6.5" cy="0" r="1.1" /></>}
        </g>
      ))}
      <ellipse className="nariz" cy="4" rx="3" ry="2" />
      <path className="boca" d="M-3.5 8Q0 10.8 3.5 8" />
    </g>
  )
}

/** Un brazo que baja abrazando la foto, con sus tres garras. El izquierdo; el otro sale en espejo. */
const brazos = (
  <>
    {[1, -1].map((l) => (
      <g key={l} transform={l < 0 ? 'translate(100) scale(-1 1)' : undefined}>
        <path className="brazo" d="M39 9C19 12 6 29 7 52C7.5 58 9 63 12 66" />
        <path className="garra" d="M10 66Q12 73 19 73M13.5 63.5Q17 69 23 68M8 68Q8 75 14 77" />
      </g>
    ))}
  </>
)

/**
 * Los marcos de Sloth: un perezoso dibujado alrededor de la foto, en el mismo lienzo de 100 que las decoraciones (la
 * foto llega al radio 39). Sus colores y lo poco que se mueve están en `MarcoSloth.css`.
 */
export function MarcoDeSloth({ id }: { id: MarcoSlothId }) {
  const tinta = useId()
  const arriba = <g transform="translate(50 9)">{<Cabeza />}</g>
  return (
    <svg className="marco-sloth" data-marco-sloth={id} viewBox="0 0 100 100" aria-hidden="true">
      <defs><linearGradient id={tinta} x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--aro-a)" /><stop offset="1" stopColor="var(--aro-b)" /></linearGradient></defs>
      <circle cx="50" cy="50" r="41.5" fill="none" stroke={`url(#${tinta})`} strokeWidth="3.4" />

      {id === 'sloth-abrazo' && <>{brazos}{arriba}</>}

      {id === 'sloth-rama' && <>
        <path className="rama" d="M-2 17Q30 4 52 8T103 3" />
        {hoja(4, 17, 55)}{hoja(18, 11, -70, .8)}{hoja(80, 6, 60)}{hoja(94, 4, -50, .9)}{hoja(88, 78, 35)}{hoja(80, 89, 70, .8)}{hoja(8, 76, 140)}
        <g className="mece">
          {[33, 67].map((x) => <path key={x} className="brazo fino" d={`M${50 + (x - 50) * .55} 22Q${x} 18 ${x} 8`} />)}
          <g transform="translate(50 20) scale(.92)"><Cabeza /></g>
          <path className="garra" d="M30 8Q31 3 35 4M70 8Q69 3 65 4" />
        </g>
      </>}

      {id === 'sloth-siesta' && <>
        {brazos}
        <g transform="translate(46 10) rotate(-13)"><g className="respira"><Cabeza dormido /></g></g>
        {[[70, 6, 1], [80, -1, .75], [87, -7, .55]].map(([x, y, e], i) => <g key={i} transform={`translate(${x} ${y}) scale(${e})`}><path className="zeta" style={{ animationDelay: `${i * -.7}s` }} d="M0 0H8L0 9H8" /></g>)}
      </>}

      {id === 'sloth-hojas' && <>
        {Array.from({ length: 18 }, (_, i) => {
          const a = (i / 18) * Math.PI * 2
          return Math.abs(i - 9) < 2 ? null : hoja(50 + Math.sin(a) * 42, 50 - Math.cos(a) * 42, (a * 180) / Math.PI + (i % 2 ? 20 : -28), .75)
        })}
        <g transform="translate(50 93) scale(.8)"><Cabeza /></g>
      </>}

      {id === 'sloth-rey' && <>
        {brazos}{arriba}
        <path className="oro" d="M36 -2L33 -17L43 -9L50 -21L57 -9L67 -17L64 -2Q50 -6 36 -2Z" />
        <circle className="gema" cx="50" cy="-8" r="2.4" />
        {[[6, 20, 4], [95, 30, 3], [90, 86, 4.5]].map(([x, y, r], i) => <path key={i} className="brilla" style={{ animationDelay: `${i * -.8}s` }} d={destello(x, y, r)} />)}
      </>}

      {id === 'sloth-noche' && <>
        {brazos}
        <g transform="translate(50 10)"><Cabeza dormido /></g>
        <path className="gorro" d="M35 3Q42 -20 66 -12Q76 -8 79 6Q68 -4 64 3Q50 -4 35 3Z" />
        <circle className="borla" cx="79" cy="8" r="4" />
        <path className="luna" d="M13 76A12 12 0 1 0 27 94A14 14 0 0 1 13 76Z" />
        {[[4, 30, 4], [96, 52, 3.5], [88, 14, 2.8]].map(([x, y, r], i) => <path key={i} className="brilla" style={{ animationDelay: `${i * -.9}s` }} d={destello(x, y, r)} />)}
      </>}

      {id === 'sloth-fiesta' && <>
        {brazos}{arriba}
        <path className="cono" d="M40 -2L55 -24L62 -1Q51 -6 40 -2Z" />
        <path className="franja" d="M45 -9L59 -9M50 -16L57 -16" />
        <circle className="borla" cx="55" cy="-24" r="3.4" />
        {[[8, 10], [22, -4], [84, -2], [96, 22], [4, 88], [94, 80], [76, 96], [26, 97]].map(([x, y], i) => <rect key={i} className={`confeti c${i % 3}`} style={{ animationDelay: `${i * -.35}s` }} x={x} y={y} width="4" height="4" rx="1" />)}
      </>}

      {id === 'sloth-oro' && <>
        <circle className="aro-fino" cx="50" cy="50" r="46.5" />
        {brazos}{arriba}
        <g className="oro"><circle cx="50" cy="96" r="7.5" /></g>
        <image href="/icon.svg" x="44.5" y="90.5" width="11" height="11" />
        {[[5, 28, 5], [95, 28, 5], [12, 86, 3.5], [88, 86, 3.5]].map(([x, y, r], i) => <path key={i} className="brilla" style={{ animationDelay: `${i * -.6}s` }} d={destello(x, y, r)} />)}
      </>}
    </svg>
  )
}
