import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { gsap } from 'gsap'
import type { Efecto } from '../../shared/redes-perfil'
import { EfectoDePerfil } from './EfectoPerfil'
import './EfectoEn3D.css'

const RAYAS = [30, 55, 20, 68, 68, 60, 20, 52, 20, 52]
const CANTOS = [-5, -3, -1, 1, 3, 5]
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * El efecto solo, sobre un perfil en esqueleto con volumen: se gira arrastrando (o con las flechas) y, si lo sueltas
 * con impulso, sigue dando vueltas. El efecto flota un poco por delante, así se nota la profundidad.
 */
export function EfectoEn3D({ id, nombre }: { id: Efecto; nombre: string }) {
  const cuerpo = useRef<HTMLSpanElement>(null)
  const giro = useRef({ y: 0, x: 0 })
  const arrastre = useRef<{ x: number; y: number; impulso: number }>(undefined)
  const vaiven = useRef<gsap.core.Timeline>(undefined)

  const pinta = () => gsap.set(cuerpo.current, { rotationY: giro.current.y, rotationX: giro.current.x })
  const para = () => {
    vaiven.current?.kill()
    gsap.killTweensOf(giro.current)
  }
  /** En reposo se mece de frente unas veces y se queda quieto: nada se anima sin fin (gasta CPU). */
  const mece = (espera: number) => {
    vaiven.current?.kill()
    if (quieto()) return
    const frente = Math.round(giro.current.y / 360) * 360
    vaiven.current = gsap
      .timeline({ delay: espera })
      .to(giro.current, { y: frente - 22, x: 4, duration: 1.4, ease: 'sine.inOut', onUpdate: pinta })
      .add(gsap.to(giro.current, { y: frente + 22, x: -4, duration: 3.2, ease: 'sine.inOut', yoyo: true, repeat: 3, onUpdate: pinta }))
  }
  /** Va hasta un giro y, al llegar, vuelve a mecerse. */
  const ve = (y: number, duracion: number) => {
    para()
    if (quieto()) {
      giro.current = { y, x: 0 }
      pinta()
      return
    }
    gsap.to(giro.current, { y, x: 0, duration: duracion, ease: 'power3.out', onUpdate: pinta, onComplete: () => mece(1.6) })
  }

  useLayoutEffect(() => {
    giro.current = { y: quieto() ? 0 : -360, x: 0 }
    pinta()
    ve(0, 1.5)
    return para
  }, [id])

  function agarra(e: PointerEvent<HTMLDivElement>) {
    // Sin esto, al agarrarlo toma el foco y sale el aro del teclado.
    e.preventDefault()
    para()
    e.currentTarget.setPointerCapture(e.pointerId)
    arrastre.current = { x: e.clientX, y: e.clientY, impulso: 0 }
  }
  function mueve(e: PointerEvent<HTMLDivElement>) {
    const a = arrastre.current
    if (!a) return
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    giro.current.y += dx * 0.8
    giro.current.x = Math.max(-40, Math.min(40, giro.current.x - dy * 0.4))
    arrastre.current = { x: e.clientX, y: e.clientY, impulso: dx }
    pinta()
  }
  function suelta() {
    const a = arrastre.current
    if (!a) return
    arrastre.current = undefined
    ve(giro.current.y + Math.max(-30, Math.min(30, a.impulso)) * 16, 1.6)
  }
  function tecla(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    ve(giro.current.y + (e.key === 'ArrowLeft' ? -90 : 90), 0.6)
  }

  return (
    <div className="tres">
      <div className="tres-mesa" tabIndex={0} role="img" aria-label={`${nombre} en 3D. Gíralo arrastrando o con las flechas.`}
        onPointerDown={agarra} onPointerMove={mueve} onPointerUp={suelta} onPointerCancel={suelta} onKeyDown={tecla} onDoubleClick={() => ve(Math.round(giro.current.y / 360) * 360 + 360, 1.4)}>
        <span ref={cuerpo} className="tres-cuerpo">
          {CANTOS.map((z) => <i key={z} className="tres-canto" style={{ transform: `translateZ(${z}px)` }} />)}
          <span className="tres-cara tres-frente">
            <i className="banner" />
            <span className="foto"><img src="/icon.svg" alt="" draggable={false} /></span>
            {RAYAS.map((ancho, n) => <i key={n} className="raya" style={{ width: `${ancho}%`, top: `${43 + n * 5.4}%` }} />)}
          </span>
          <span className="tres-cara tres-efecto"><EfectoDePerfil id={id} /></span>
          <span className="tres-cara tres-dorso">
            <span className="foto"><img src="/icon.svg" alt="" draggable={false} /></span>
          </span>
        </span>
      </div>
      <small>Arrástralo para darle vueltas</small>
    </div>
  )
}
