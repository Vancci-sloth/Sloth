import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { Autor, AvisoComunidad, CategoriaComunidad, PublicacionComunidad, RoadmapComunidad } from '../../shared/types'
import { api } from './api'
import { guardaPerfil } from './apiPerfil'
import { Cara, escribeEn, fechaLarga, hace, hayDialogo, Icono, seccionDe, type Yo } from './ComunidadBase'
import { BORRADA, buscarAqui, conocidas, indiceListo, palabrasDe, pedirIndice, precargarPublicacion } from './comunidadDatos'

/** «Comienza aquí»: lo primero que se hace en la comunidad, hasta hacerlo todo. */
export function Bienvenida({ yo, onNombre, onPresentarse, onComentar }: { yo: Yo; onNombre(): void; onPresentarse(): void; onComentar(): void }) {
  const [oculta, setOculta] = useState(() => localStorage.getItem('comunidad:bienvenida') === 'no')
  const pasos = [
    { hecho: !!yo.nombre, texto: 'Ponte tu nombre y tu foto', accion: onNombre },
    { hecho: yo.publicaciones > 0, texto: 'Preséntate: quién eres y qué quieres hacer con Sloth', accion: onPresentarse },
    { hecho: yo.comentarios > 0, texto: 'Comenta un video que hizo alguien', accion: onComentar }
  ]
  const hechos = pasos.filter((p) => p.hecho).length
  if (oculta || hechos === pasos.length) return null
  const r = 9
  const vuelta = 2 * Math.PI * r
  return (
    <section className="com-bienvenida">
      <header>
        <svg viewBox="0 0 24 24" className="com-avance" aria-label={`${hechos} de ${pasos.length}`}>
          <circle cx="12" cy="12" r={r} />
          <circle cx="12" cy="12" r={r} className="hecho" strokeDasharray={`${(vuelta * hechos) / pasos.length} ${vuelta}`} />
        </svg>
        <strong>¡Bienvenido! Comienza aquí</strong>
        <button className="com-icono" title="Ocultar" onClick={() => (localStorage.setItem('comunidad:bienvenida', 'no'), setOculta(true))}>
          <Icono de="cerrar" />
        </button>
      </header>
      {pasos.map((p) => (
        <button key={p.texto} className={`com-paso${p.hecho ? ' hecho' : ''}`} disabled={p.hecho} onClick={p.accion}>
          <span className="com-paso-marca">{p.hecho && <Icono de="palomita" />}</span>
          {p.texto}
        </button>
      ))}
    </section>
  )
}

const RESULTADOS = 8
type Resultado = { id: string; titulo: string; texto: string; categoria: CategoriaComunidad; creada: string; actividad: string; autor: string }
const comoResultado = (p: PublicacionComunidad): Resultado => ({ ...p, autor: p.autor.nombre })

/** El buscador: `/` lo enfoca desde cualquier parte de la comunidad. */
export function Buscador({ onAbrir }: { onAbrir(id: string): void }) {
  const [q, setQ] = useState('')
  const [delWorker, setDelWorker] = useState<{ palabras: string; lista: Resultado[]; fallo?: boolean } | null>(null)
  const [activaId, setActivaId] = useState<string | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [, setConIndice] = useState(false)
  const campo = useRef<HTMLInputElement>(null)
  const caja = useRef<HTMLDivElement>(null)

  const enfocado = () => (setAbierto(true), void pedirIndice().then(() => setConIndice(true)))
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || escribeEn(e.target) || document.querySelector('.com-velo') || hayDialogo()) return
      e.preventDefault()
      campo.current?.focus()
    }
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierto(false)
    const borrada = () => setDelWorker(null)
    addEventListener('keydown', tecla)
    addEventListener('mousedown', fuera)
    addEventListener(BORRADA, borrada)
    return () => (removeEventListener('keydown', tecla), removeEventListener('mousedown', fuera), removeEventListener(BORRADA, borrada))
  }, [])

  const palabras = palabrasDe(q).join(' ')
  const letras = palabras.replace(/ /g, '').length
  useEffect(() => {
    if (letras < 3) return setDelWorker(null)
    if (delWorker?.palabras === palabras) return
    let vivo = true
    const t = setTimeout(
      () =>
        void api<{ publicaciones: PublicacionComunidad[] }>(`/api/comunidad/buscar?q=${encodeURIComponent(palabras)}`).then(
          (r) => vivo && setDelWorker({ palabras, lista: r.publicaciones.map(comoResultado) }),
          () => vivo && setDelWorker({ palabras, lista: [], fallo: true })
        ),
      250
    )
    return () => ((vivo = false), clearTimeout(t))
  }, [palabras])

  const aqui = (() => {
    if (!palabras) return []
    const vistos = new Map<string, Resultado>()
    for (const p of conocidas()) vistos.set(p.id, comoResultado(p))
    for (const p of indiceListo() ?? []) if (!vistos.has(p.id)) vistos.set(p.id, p)
    return buscarAqui(q, [...vistos.values()])
  })()
  const delWorkerAhora = delWorker?.palabras === palabras ? delWorker : null
  const resultados = (delWorkerAhora ? [...delWorkerAhora.lista, ...aqui.filter((p) => !delWorkerAhora.lista.some((x) => x.id === p.id))] : aqui).slice(0, RESULTADOS)
  const elegida = resultados.find((p) => p.id === activaId) ?? resultados[0]
  useEffect(() => setActivaId(null), [palabras])
  useEffect(() => {
    if (!elegida || letras < 3) return
    const t = setTimeout(() => precargarPublicacion(elegida.id), 250)
    return () => clearTimeout(t)
  }, [elegida?.id])

  function abrir(id: string) {
    setAbierto(false)
    campo.current?.blur()
    onAbrir(id)
  }

  const mostrar = abierto && !!palabras
  return (
    <div className="com-buscar" ref={caja}>
      <Icono de="buscar" />
      <input
        ref={campo}
        type="search"
        role="combobox"
        aria-label="Buscar en la comunidad"
        aria-expanded={mostrar}
        aria-controls={mostrar && resultados.length ? 'com-buscar-lista' : undefined}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && elegida ? `com-buscar-${elegida.id}` : undefined}
        placeholder="Buscar"
        value={q}
        onChange={(e) => (setQ(e.target.value), setAbierto(true))}
        onFocus={enfocado}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const i = elegida ? resultados.indexOf(elegida) : 0
            const otra = resultados[Math.max(0, Math.min(resultados.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
            if (otra) setActivaId(otra.id)
          } else if (e.key === 'Enter' && elegida) {
            e.preventDefault()
            abrir(elegida.id)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            if (q) setQ('')
            else (setAbierto(false), campo.current?.blur())
          }
        }}
      />
      {!q && <kbd className="com-buscar-tecla" aria-hidden>/</kbd>}
      {mostrar && (
        <div className="com-buscar-panel">
          {resultados.length ? (
            <ul id="com-buscar-lista" role="listbox" aria-label="Resultados">
              {resultados.map((p) => (
                <li
                  key={p.id}
                  id={`com-buscar-${p.id}`}
                  role="option"
                  aria-selected={p === elegida}
                  className={p === elegida ? 'on' : ''}
                  onMouseEnter={() => setActivaId(p.id)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => abrir(p.id)}
                >
                  <span className="com-buscar-titulo">{p.titulo || p.texto}</span>
                  <span className="com-buscar-meta">
                    {seccionDe(p.categoria).nombre} · {p.autor || 'Sin nombre'} · {hace(p.creada)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="com-buscar-nada">
              {delWorkerAhora?.fallo
                ? 'No se pudo buscar en la comunidad. Revisa tu internet.'
                : delWorkerAhora || letras < 3
                  ? `Nada con «${q.trim()}».`
                  : 'Buscando…'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** La campana: tus avisos, del más nuevo al más viejo. Al abrirla se marcan leídos; tocar uno abre su publicación. */
export function Avisos({ sinLeer, onAbrir, onLeidos }: { sinLeer: number; onAbrir(id: string): void; onLeidos(): void }) {
  const [abierta, setAbierta] = useState(false)
  const [lista, setLista] = useState<AvisoComunidad[] | null>(null)
  const [error, setError] = useState('')
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierta) return
    let vivo = true
    api<{ avisos: AvisoComunidad[]; sinLeer: number }>('/api/comunidad/avisos').then(
      (r) => {
        if (!vivo) return
        setLista(r.avisos)
        if (r.sinLeer) void api('/api/comunidad/avisos/leidos', {}).then(() => (onLeidos(), dispatchEvent(new Event('sloth-comunidad-avisos'))), () => {})
      },
      (e: Error) => vivo && setError(e.message)
    )
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierta(false)
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierta(false)
    addEventListener('mousedown', fuera)
    addEventListener('keydown', tecla)
    return () => {
      vivo = false
      removeEventListener('mousedown', fuera)
      removeEventListener('keydown', tecla)
    }
  }, [abierta])

  return (
    <div className="com-avisos" ref={caja}>
      <button className={`com-campana${abierta ? ' on' : ''}`} title="Avisos" onClick={() => setAbierta(!abierta)}>
        <Icono de="campana" />
        {sinLeer > 0 && <span className="com-campana-cuenta">{sinLeer > 99 ? '99+' : sinLeer}</span>}
      </button>
      {abierta && (
        <div className="com-avisos-panel" role="dialog" aria-label="Avisos">
          <div className="com-avisos-titulo">Avisos</div>
          {error && <p className="com-avisos-nada">{error}</p>}
          {lista === null && !error && <p className="com-avisos-nada">Cargando…</p>}
          {lista?.length === 0 && <p className="com-avisos-nada">Aún no tienes avisos. Te avisamos aquí cuando alguien comente, responda o le guste lo tuyo.</p>}
          {!!lista?.length && (
            <div className="com-avisos-lista">
              {lista.map((a) => (
                <button key={a.id} className={a.leido ? '' : 'nuevo'} onClick={() => (setAbierta(false), onAbrir(a.publicacion))}>
                  <Cara autor={a.de} />
                  <span className="com-aviso-texto">
                    <span>{fraseDe(a)}</span>
                    <time dateTime={a.creado} title={fechaLarga(a.creado)}>
                      {hace(a.creado)}
                    </time>
                  </span>
                  {!a.leido && <span className="com-aviso-punto" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function fraseDe(a: AvisoComunidad) {
  const quien = <strong>{a.de.nombre || 'Alguien'}</strong>
  const sobre = <em>«{a.sobre}»</em>
  if (a.tipo === 'comento') return <>{quien} comentó en {sobre}</>
  if (a.tipo === 'respondio') return <>{quien} respondió a tu comentario en {sobre}</>
  if (a.tipo === 'gusta') return <>A {quien} le gustó {sobre}</>
  if (a.tipo === 'gustaComentario') return <>A {quien} le gustó tu comentario en {sobre}</>
  if (a.tipo === 'estado') return a.texto === 'hecha' ? <>{quien} marcó hecha tu mejora {sobre}</> : <>{quien} está haciendo tu mejora {sobre}</>
  if (a.tipo === 'reporte') return <>{quien} reportó {a.comentario ? 'un comentario en ' : ''}{sobre}: {a.texto}</>
  if (a.tipo === 'estilo') return a.texto === 'modelo' ? <>{quien} compartió un modelo 3D por aprobar: {sobre}</> : <>{quien} compartió un estilo por aprobar: {sobre}</>
  if (a.tipo === 'aprobado')
    return a.texto === 'modelo' ? <>{quien} aprobó tu modelo 3D {sobre}: ya lo puede instalar quien apoya</> : <>{quien} aprobó tu estilo {sobre}: ya todos lo pueden instalar</>
  if (a.tipo === 'preaprobado') return <>Sloth pre-aprobó tu estilo {sobre}: le hizo la prueba, lo arregló y ya lo ve toda la comunidad. Ábrelo para ver qué le cambió</>
  if (a.tipo === 'incompleto') return <span className="com-falta">A tu estilo {sobre} le falta completar su guía, su video o su prueba: mientras tanto no sale en la tienda</span>
  return <>{quien} publicó un anuncio: {sobre}</>
}

/** Qué sigue en el roadmap de sloth.vancci.org: un voto por persona, que se puede cambiar; el de un Fundador vale dos. */
export function Votar({ roadmap, fundador, onVoto }: { roadmap: RoadmapComunidad; fundador: boolean; onVoto(r: RoadmapComunidad): void }) {
  const [enviando, setEnviando] = useState('')
  const [error, setError] = useState('')
  const mas = Math.max(1, ...roadmap.metas.map((m) => m.votos))

  async function votar(meta: string) {
    if (enviando || meta === roadmap.mio) return
    setEnviando(meta)
    setError('')
    try {
      onVoto(await api<RoadmapComunidad>('/api/comunidad/roadmap', { meta }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setEnviando('')
    }
  }

  return (
    <div className="com-votar">
      <h3>Vota qué sigue</h3>
      <p>{fundador ? 'Eres Fundador: tu voto vale dos.' : 'Un voto por persona; el de un Fundador vale dos.'} Puedes cambiarlo cuando quieras.</p>
      <ul>
        {roadmap.metas.map((m) => (
          <li key={m.id}>
            <button className={m.id === roadmap.mio ? 'on' : ''} disabled={!!enviando} aria-pressed={m.id === roadmap.mio} onClick={() => void votar(m.id)}>
              <span className="com-votar-fila">
                <span>{m.titulo}</span>
                <b>{m.votos}</b>
              </span>
              <span className="com-votar-barra" style={{ '--parte': `${(m.votos / mas) * 100}%` } as CSSProperties} />
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="bad small">{error}</p>}
    </div>
  )
}

/** Tu nombre y tu foto: así te ven en la comunidad. */
export function Perfil({ yo, onListo, onCerrar }: { yo: Yo; onListo(a: Autor): void; onCerrar(): void }) {
  const [nombre, setNombre] = useState(yo.nombre)
  const [creditos, setCreditos] = useState(!!yo.creditos)
  const [foto, setFoto] = useState<{ llave: string; url: string } | null | undefined>(undefined)
  const [subiendo, setSubiendo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const elegir = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  async function subir(f?: File) {
    if (!f) return
    if (!f.type.startsWith('image/')) return setError('Tu foto debe ser una imagen.')
    setSubiendo(true)
    setError('')
    try {
      const r = await fetch(`/api/comunidad/archivo?tipo=${encodeURIComponent(f.type)}`, { method: 'POST', body: f })
      const j = (await r.json().catch(() => ({}))) as { llave?: string; url?: string; error?: string }
      if (!r.ok || !j.llave || !j.url) throw new Error(j.error ?? 'No se pudo subir tu foto.')
      setFoto({ llave: j.llave, url: j.url })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo(false)
    }
  }

  async function guardar() {
    if (!nombre.trim() || subiendo || ocupado) return
    setOcupado(true)
    setError('')
    try {
      onListo(
        await guardaPerfil({
          nombre: nombre.trim(),
          ...(foto !== undefined ? { foto: foto?.llave ?? null } : {}),
          ...(yo.insignia === 'fundador' ? { creditos } : {})
        })
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setOcupado(false)
    }
  }

  const vista: Autor = { ...yo, nombre: nombre || yo.nombre, foto: foto === undefined ? yo.foto : foto?.url }
  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="com-caja" role="dialog" aria-modal="true" aria-labelledby="com-perfil-titulo">
        <h2 id="com-perfil-titulo">{yo.nombre ? 'Tu perfil' : '¿Cómo te llamas?'}</h2>
        <p>Así te ven en la comunidad: tu nombre y, si quieres, tu foto.</p>
        <div className="com-perfil-foto">
          <button className={subiendo ? 'subiendo' : ''} title="Elegir una foto" onClick={() => elegir.current?.click()}>
            <Cara autor={vista} tam="grande" />
          </button>
          <div>
            <button className="com-boton" disabled={subiendo} onClick={() => elegir.current?.click()}>
              <Icono de="imagen" /> {subiendo ? 'Subiendo…' : vista.foto ? 'Cambiar la foto' : 'Poner una foto'}
            </button>
            {vista.foto && (
              <button className="com-boton" onClick={() => setFoto(null)}>
                Quitarla
              </button>
            )}
          </div>
          <input ref={elegir} type="file" accept="image/*" hidden onChange={(e) => (void subir(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
        <input
          className="com-perfil-nombre"
          value={nombre}
          maxLength={40}
          placeholder="Tu nombre"
          autoFocus
          onChange={(e) => setNombre(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void guardar()}
        />
        {yo.insignia === 'fundador' && (
          <label className="com-creditos">
            <input type="checkbox" checked={creditos} onChange={(e) => setCreditos(e.target.checked)} />
            <span>Salir con este nombre en los créditos de los Fundadores, en sloth.vancci.org</span>
          </label>
        )}
        {error && <p className="bad small">{error}</p>}
        <div className="com-caja-pie">
          <button className="esc-cancelar" onClick={onCerrar}>
            Cancelar
          </button>
          <button className="esc-listo" disabled={!nombre.trim() || subiendo || ocupado} onClick={() => void guardar()}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  )
}
