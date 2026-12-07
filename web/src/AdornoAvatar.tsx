import { type CSSProperties, useId } from 'react'
import type { Decoracion } from '../../shared/redes-perfil'

const vuelta = (n: number) => Array.from({ length: n }, (_, i) => i * 360 / n)
const turno = (n: number) => ({ '--n': n }) as CSSProperties
const girado = (a: number) => `rotate(${a} 50 50)`
const destello = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`

/**
 * El mismo SVG animado rodea la foto en el catálogo, el probador y la tarjeta pública. La foto llega hasta el radio 39
 * de este lienzo de 100: lo dibujado va por fuera. Su movimiento está en `TiendaPerfil.css`.
 */
export function AdornoAvatar({ id }: { id?: Decoracion }) {
  const tinta = useId()
  if (!id) return null
  const color = `url(#${tinta})`
  /** Un aro con su halo: un trazo ancho y tenue debajo del fino, sin filtros. */
  const aro = (r: number, ancho: number) => <g fill="none" stroke={color}><circle cx="50" cy="50" r={r} strokeWidth={ancho * 3} opacity=".18" /><circle cx="50" cy="50" r={r} strokeWidth={ancho} /></g>
  return <svg className="adorno-avatar" data-arte={id} viewBox="0 0 100 100" aria-hidden="true">
    <defs><linearGradient id={tinta} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
      <stop stopColor="var(--luz)" /><stop offset=".5" stopColor="var(--sombra)" /><stop offset="1" stopColor="var(--luz)" />
    </linearGradient></defs>
    <g fill={color} strokeLinecap="round" strokeLinejoin="round">
      {id === 'orbita' && <>
        <circle cx="50" cy="50" r="43" fill="none" stroke={color} strokeWidth=".8" opacity=".45" />
        <g className="gira">{vuelta(2).map(a => <g key={a} transform={girado(a)}>
          <path d="M50 4A46 46 0 0 1 96 50Q91 22 64 12Q58 9 50 8Z" /><circle cx="50" cy="6" r="4.5" /><circle cx="50" cy="6" r="1.8" fill="var(--text)" /></g>)}</g>
        <g className="contra"><circle cx="7" cy="50" r="2.4" /><circle cx="93" cy="50" r="1.6" /></g>
      </>}
      {id === 'prisma' && <>{aro(42, 1.4)}<g className="gira">{vuelta(8).map((a, i) => <g key={a} transform={girado(a)}><g className="late" style={turno(i)}>
        <path d={i % 2 ? 'M50 2L55 10L50 17L45 10Z' : 'M50 -3L57 9L50 19L43 9Z'} /><path d="M50 2V15L45 9Z" fill="var(--text)" opacity=".45" /></g></g>)}</g></>}
      {id === 'eclipse' && <>{aro(44, 3.5)}
        <g className="gira"><path d="M50 2A48 48 0 0 1 50 98A42 48 0 0 0 50 2Z" opacity=".8" /><circle cx="50" cy="5" r="3" fill="var(--text)" /></g>
        {[[10, 18, 6], [91, 76, 5], [86, 12, 3.5], [13, 84, 3.5]].map(([x, y, r], i) => <path key={i} className="late" style={turno(i * 2)} d={destello(x, y, r)} fill="var(--text)" />)}</>}
      {id === 'felino' && <>{aro(42, 2.2)}
        {[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}>
          <path d="M12 31Q4 14 9 -2Q27 3 39 12Q22 17 12 31Z" fill="var(--sombra)" stroke="var(--luz)" strokeWidth="1.6" />
          <path d="M15 21Q11 13 13 6Q22 8 29 12Q20 15 15 21Z" fill="var(--luz)" />
          <path d="M-3 62L12 64M-2 72L13 70M2 82L16 76" fill="none" stroke="var(--text)" strokeWidth="1.3" /></g>)}
        <g className="flota"><path d="M50 92L39 86V99ZM50 92L61 86V99Z" /><circle cx="50" cy="92" r="3.6" fill="var(--text)" /></g></>}
      {id === 'fenix' && <>{aro(41, 1.6)}
        {[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}><g className="flota">
          <path d="M43 95C12 94 -6 66 2 34Q6 47 13 50Q3 29 10 8Q14 29 23 37Q19 22 28 12Q24 38 17 50C5 70 20 87 43 90Z" />
          <path d="M33 88C13 80 5 64 8 49Q14 63 21 66Q15 55 17 45Q15 73 38 87Z" fill="var(--luz)" opacity=".85" /></g></g>)}
        {[[50, 97, 3.5], [31, 3, 2.5], [70, 4, 3]].map(([x, y, r], i) => <circle key={i} className="late" style={turno(i * 3)} cx={x} cy={y} r={r} fill="var(--luz)" />)}</>}
      {id === 'laurel' && <>
        {[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}>
          <path d="M48 94A44 44 0 0 1 17 22" fill="none" stroke={color} strokeWidth="1.8" />
          {vuelta(24).slice(0, 8).map((a, i) => <g key={a} transform={girado(12 + i * 15)}><g className="late" style={turno(i)}>
            <path d="M50 93Q42 102 34 97Q41 89 50 93ZM50 93Q43 83 35 85Q40 94 50 93Z" /></g></g>)}</g>)}
        <path className="late" d={destello(50, 4, 8)} /><circle cx="50" cy="95" r="3.4" /></>}
      {id === 'escarcha' && <>{aro(42, 1.2)}<g className="contra">{vuelta(8).map((a, i) => <g key={a} transform={girado(a)}><g className="late" style={turno(i)} fill="none" stroke={color} strokeWidth="1.8">
        <path d={i % 2 ? 'M50 4V13M46 6L54 11M54 6L46 11' : 'M50 -3V17M41 2L59 12M59 2L41 12M46 -1L50 2L54 -1M46 15L50 12L54 15'} /></g></g>)}</g></>}
      {id === 'auriculares' && <>{aro(41, 1)}
        <path d="M8 48C8 -10 92 -10 92 48" fill="none" stroke={color} strokeWidth="7" /><path d="M13 36C20 1 80 1 87 36" fill="none" stroke="var(--text)" strokeWidth="1.2" opacity=".6" />
        {[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}>
          <rect x="0" y="39" width="17" height="33" rx="8" /><rect x="5" y="45" width="6" height="21" rx="3" fill="var(--text)" opacity=".7" />
          {[0, 1].map(i => <path key={i} className="late" style={turno(i * 3)} d={i ? 'M-9 44Q-14 55 -9 67' : 'M-4 48Q-7 55 -4 63'} fill="none" stroke="var(--luz)" strokeWidth="2" />)}</g>)}</>}
      {id === 'mariposas' && <>{aro(42, .8)}{[[13, 15, 1.5, -25], [4, 42, .9, -8], [11, 72, .75, 15], [31, 93, .6, 30], [88, 24, .85, 30], [91, 70, 1.15, 12]].map(([x, y, e, g], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${g}) scale(${e})`}><g className="flota" style={turno(i)}><g className="aleteo" style={turno(i)}>
        <path d="M0 0C-3 -10 -13 -10 -11 -2C-10 2 -5 2 0 0C-6 2 -9 9 -3 9C0 9 0 4 0 0C0 4 0 9 3 9C9 9 6 2 0 0C5 2 10 2 11 -2C13 -10 3 -10 0 0Z" /></g><path d="M0 -3V7M0 -3L-3 -8M0 -3L3 -8" stroke="var(--text)" strokeWidth="1" fill="none" /></g></g>)}</>}
      {id === 'angel' && <>{aro(41, 1.4)}<g className="flota"><ellipse cx="50" cy="0" rx="25" ry="6" fill="none" stroke="var(--sombra)" strokeWidth="8" opacity=".25" /><ellipse cx="50" cy="0" rx="25" ry="6" fill="none" stroke="var(--sombra)" strokeWidth="3.5" /></g>
        {[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}><g className="aleteo"><path d="M12 55C-14 52 -15 24 -9 17Q-6 28 1 29Q-5 17 4 11Q4 24 12 28Q10 18 19 16Q10 32 12 55Z" fill="var(--text)" /></g></g>)}</>}
      {id === 'sakura' && <>{aro(42, 1.3)}{[[14, 19, 1.35], [27, 8, .8], [6, 36, .7], [85, 80, 1.3], [72, 92, .8], [94, 64, .65]].map(([x, y, e], i) => <g key={i} transform={`translate(${x} ${y}) scale(${e})`}><g className="late" style={turno(i)}>
        {vuelta(5).map(a => <path key={a} transform={`rotate(${a})`} d="M0 0C-7 -3 -6 -11 -2 -10L0 -8L2 -10C6 -11 7 -3 0 0Z" />)}<circle r="2" fill="var(--text)" /></g></g>)}</>}
      {id === 'conejo' && <>{aro(42, 2.4)}{[false, true].map(e => <g key={String(e)} transform={e ? 'translate(100) scale(-1 1)' : undefined}><g className={e ? 'flota' : undefined}>
        <path d="M27 17C9 4 8 -17 18 -16C29 -15 38 0 40 12Z" fill="var(--text)" /><path d="M28 12C18 2 15 -10 20 -10C26 -9 32 1 34 10Z" fill="var(--luz)" /></g></g>)}
        <g className="late"><path d="M81 82A11 11 0 1 0 96 94A13 13 0 0 1 81 82Z" fill="var(--sombra)" /></g></>}
      {id === 'corazones' && <>{aro(42, 1)}{[[13, 80, 1.5], [29, 95, .85], [3, 62, .65], [87, 18, 1.2], [96, 40, .7], [72, 5, .6]].map(([x, y, e], i) => <g key={i} transform={`translate(${x} ${y}) scale(${e})`}><g className="flota" style={turno(i * 2)}>
        <path d="M0 7C-12 -1 -7 -11 0 -4C7 -11 12 -1 0 7Z" /><circle cx="-3.5" cy="-3.5" r="1.4" fill="var(--text)" /></g></g>)}</>}
      {id === 'luna' && <><g className="gira"><path d="M50 3C13 3 -4 42 9 70C18 91 42 101 62 95C32 95 11 75 11 49C11 27 28 8 50 3Z" /><path d="M50 8C30 10 16 24 14 40" fill="none" stroke="var(--text)" strokeWidth="1.2" opacity=".7" /></g>
        {aro(42, .9)}<g className="contra">{vuelta(7).map((a, i) => <circle key={a} className="late" style={turno(i)} transform={girado(a)} cx="50" cy={i % 2 ? 2 : 6} r={i % 3 * .7 + 1} />)}</g></>}
      {id === 'burbujas' && <>{aro(41, .8)}{vuelta(11).map((a, i) => <g key={a} transform={girado(a)}><g className="flota" style={turno(i)}>
        <circle cx="50" cy="7" r={i % 3 * 1.6 + 3.4} fillOpacity=".55" stroke="var(--luz)" strokeWidth=".9" /><circle cx="48.4" cy="5.4" r="1.2" fill="var(--text)" /></g></g>)}</>}
    </g>
  </svg>
}
