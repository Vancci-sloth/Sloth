import { useLayoutEffect, useRef, type DependencyList } from 'react'
import { gsap } from 'gsap'

/**
 * Las fichas de la tienda entran cada vez que se asoman, se apagan al salir (no gastan fuera de la vista) y se inclinan
 * hacia el cursor. `cambios`: cuándo es otra lista.
 */
export function useFichasVivas(cambios: DependencyList) {
  const cuadricula = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const malla = cuadricula.current
    if (!malla) return
    const medios = gsap.matchMedia(cuadricula)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      const fichas = Array.from(malla.querySelectorAll<HTMLElement>('.tavatar-ficha'))
      // Escondida, del lado por el que salió: así vuelve a entrar desde ahí. `data-fuera` para sus animaciones.
      const esconde = (f: HTMLElement, arriba: boolean) => {
        f.dataset.fuera = ''
        gsap.killTweensOf(f)
        gsap.set(f, { autoAlpha: 0, y: arriba ? -70 : 70, scale: 0.8, rotationY: 0, rotationX: arriba ? 35 : -35, transformPerspective: 800 })
      }
      fichas.forEach(f => esconde(f, false))
      const mira = new IntersectionObserver((vistas) => {
        const nuevas: HTMLElement[] = []
        for (const v of vistas) {
          const f = v.target as HTMLElement
          const fuera = 'fuera' in f.dataset
          if (fuera && v.intersectionRatio >= 0.12) nuevas.push(f)
          else if (!fuera && !v.isIntersecting) esconde(f, v.boundingClientRect.top + v.boundingClientRect.height / 2 < innerHeight / 2)
        }
        if (!nuevas.length) return
        nuevas.forEach(f => delete f.dataset.fuera)
        gsap.to(nuevas, { autoAlpha: 1, y: 0, scale: 1, rotationX: 0, duration: 0.75, stagger: 0.07, ease: 'back.out(1.6)', overwrite: 'auto' })
        const caras = nuevas.flatMap(f => Array.from(f.querySelectorAll('.avatar-probador, .tefecto-cara')))
        if (caras.length) gsap.fromTo(caras, { scale: 0, rotation: -140 }, { scale: 1, rotation: 0, duration: 1, delay: 0.15, stagger: 0.07, ease: 'elastic.out(1, 0.6)', overwrite: 'auto' })
      }, { threshold: [0, 0.12] })
      fichas.forEach(f => mira.observe(f))
      let encima: HTMLElement | null = null
      const baja = () => {
        // Sin rebote: al cruzar varias fichas, una cola de rebotes se ve pegajosa.
        if (encima) gsap.to(encima, { y: 0, scale: 1, rotationX: 0, rotationY: 0, duration: 0.22, ease: 'power2.out', overwrite: 'auto' })
        encima = null
      }
      const sigue = (e: PointerEvent) => {
        const ficha = e.pointerType === 'mouse' ? (e.target as Element).closest<HTMLElement>('.tavatar-ficha') : null
        if (ficha !== encima) baja()
        if (!ficha) return
        encima = ficha
        const r = ficha.getBoundingClientRect()
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
        ficha.style.setProperty('--x', `${x * 100}%`)
        ficha.style.setProperty('--y', `${y * 100}%`)
        gsap.to(ficha, { autoAlpha: 1, y: -3, scale: 1.03, rotationY: (x - 0.5) * 9, rotationX: (0.5 - y) * 7, duration: 0.25, ease: 'power2.out', overwrite: 'auto' })
      }
      malla.addEventListener('pointermove', sigue)
      malla.addEventListener('pointerleave', baja)
      return () => {
        mira.disconnect()
        gsap.killTweensOf(fichas)
        fichas.forEach(f => delete f.dataset.fuera)
        malla.removeEventListener('pointermove', sigue)
        malla.removeEventListener('pointerleave', baja)
      }
    })
    return () => medios.revert()
  }, cambios)
  return cuadricula
}
