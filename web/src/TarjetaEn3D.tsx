import { useEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { gsap } from 'gsap'
import './TarjetaEn3D.css'

const CANTOS = [-5, -3, -1, 1, 3]

/**
 * Tu tarjeta con volumen: se le dan vueltas arrastrándola y siempre acaba de frente. Un toque sin arrastrar llega a
 * sus botones como siempre. Por detrás, el logo de Sloth en gris.
 */
export function TarjetaEn3D({ children }: { children: ReactNode }) {
  const cuerpo = useRef<HTMLDivElement>(null)
  const giro = useRef({ y: 0, x: 0 })
  const arrastre = useRef<{ x: number; y: number; impulso: number; activo: boolean }>(undefined)
  const arrastrada = useRef(false)
  useEffect(() => () => void gsap.killTweensOf(giro.current), [])

  function pinta() {
    const el = cuerpo.current
    if (!el) return
    el.dataset.girada = ''
    gsap.set(el, { rotationY: giro.current.y, rotationX: giro.current.x })
  }
  /** En reposo queda plana, sin transformaciones: el texto se ve nítido. */
  function reposa() {
    giro.current = { y: 0, x: 0 }
    delete cuerpo.current?.dataset.girada
    if (cuerpo.current) gsap.set(cuerpo.current, { clearProps: 'all' })
  }

  function agarra(e: PointerEvent) {
    arrastrada.current = false
    if (e.button === 0) arrastre.current = { x: e.clientX, y: e.clientY, impulso: 0, activo: false }
  }
  function mueve(e: PointerEvent<HTMLDivElement>) {
    const a = arrastre.current
    if (!a) return
    if (!e.buttons) return suelta()
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    if (!a.activo) {
      if (Math.hypot(dx, dy) < 6) return
      a.activo = arrastrada.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
      gsap.killTweensOf(giro.current)
    }
    giro.current.y += dx * 0.7
    giro.current.x = Math.max(-30, Math.min(30, giro.current.x - dy * 0.3))
    Object.assign(a, { x: e.clientX, y: e.clientY, impulso: dx })
    pinta()
  }
  function suelta() {
    const a = arrastre.current
    arrastre.current = undefined
    if (!a?.activo) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return reposa()
    const hasta = Math.round((giro.current.y + Math.max(-30, Math.min(30, a.impulso)) * 18) / 360) * 360
    gsap.to(giro.current, { y: hasta, x: 0, duration: 1.7, ease: 'power3.out', onUpdate: pinta, onComplete: reposa })
  }
  /** Lo que acaba de ser un arrastre no pulsa el botón de debajo. */
  function toque(e: MouseEvent) {
    if (!arrastrada.current) return
    arrastrada.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div className="girable">
      <div className="girable-mesa" onPointerDown={agarra} onPointerMove={mueve} onPointerUp={suelta} onPointerCancel={suelta} onClickCapture={toque} onDragStart={(e) => e.preventDefault()}>
        <div ref={cuerpo} className="girable-cuerpo">
          {CANTOS.map((z) => <i key={z} className="girable-canto" aria-hidden="true" style={{ transform: `translateZ(${z}px)` }} />)}
          <div className="girable-frente">{children}</div>
          <div className="girable-dorso" aria-hidden="true"><span><img src="/icon.svg" alt="" draggable={false} /></span></div>
        </div>
      </div>
      <small>Arrástrala para darle vueltas</small>
    </div>
  )
}
