import { type ReactNode, useEffect, useRef, useState } from 'react'
import { NOMBRE_AGENTE, PROVEEDORES, type Proveedor } from '../../shared/providers'
import { NAVEGADOR_REDES } from '../../shared/types'
import { COBRAR } from '../../shared/cobro'
import { VENTA } from '../../shared/venta'
import { ActividadAgente } from './ActividadAgente'
import { AvisoAgentes } from './Actualizar'
import { abrirBienvenida } from './Bienvenida'
import { CampoAscii } from './CampoAscii'
import { TuCelular } from './Celular' // tu celular
import { TuEquipo } from './Equipo' // tu equipo
import { EspacioDisco } from './Espacio' // espacio en disco
import { FlowOpciones } from './Flow' // Google Flow
import { Icono, type NombreIcono } from './Iconos'
import { SuscripcionOpciones, VersionYApoyo } from './Licencia' // apoyo
import { Logo } from './Logos'
import { MetaOpciones } from './Meta' // Meta Muse
import { BotonNavegador } from './Navegador'
import { abrirNovedades } from './Novedades'
import { Apariencia, Avisos, Grupo, Interruptor, Llave, NavegadorDeGoogle, VueltaWeb } from './OpcionesBase'
import { Agentes, AvisoPrimerAgente, CuentaCodex, OTROS_AGENTES, useConAgente, useSinClaude } from './OpcionesCuentas'
import { CuentaAgente, CuentaClaude, CuentaOpenCode } from './OpcionesOtrosAgentes'
import { Herramientas, Notificaciones, Requisitos, useRequisitos } from './OpcionesRequisitos'
import { RadarOpciones } from './RadarOpciones' // radar
import { ConNavegadorRedes, RedesOpciones } from './Redes' // redes
import { RespaldoOpciones } from './Respaldo' // tu Fábrica en otra computadora
import { SlothWebOpciones } from './SlothWeb' // La Fábrica en la web
import { SobreTi } from './SobreTi'
import { useVoz, VozOpciones } from './Voz' // voz de AI Studio
import { enLaNube, enLaWeb } from './web'
import { YoutubeOpciones } from './Youtube'
import './Opciones.css'

export { AvisoPrimerAgente, CuentaAgente, CuentaClaude, CuentaOpenCode, Notificaciones, OTROS_AGENTES, Requisitos, useConAgente, useSinClaude }

/**
 * Opciones: una lista de ajustes por grupos. Cada fila es una cosa: su logo, su nombre y debajo lo que es o cómo está
 * puesta (a veces se abre para cambiarla); a la derecha su estado, verde si está bien, ámbar si te toca hacer algo, y
 * lo que se puede hacer con ella, en un botón o en un desplegable.
 */
type PreferenciaAvisosEstilos = { avisosEstilos: boolean; onAvisosEstilos(si: boolean): void }

export function Opciones({ onDone, seccion, apartado, avisosEstilos, onAvisosEstilos }: PreferenciaAvisosEstilos & { onDone(): void; seccion?: string; apartado?: string }) {
  const [iniciando, setIniciando] = useState(false)
  // A la derecha, como en los hilos, el navegador de las redes mientras inicias sesión en él: se abre solo al conectar
  // TikTok, y el globo del título lo enseña o lo esconde.
  return (
    <ConNavegadorRedes puede={iniciando && (!seccion || seccion === 'redes')}>
      <Ajustes seccion={seccion} apartado={apartado} onDone={onDone} iniciando={iniciando} onIniciando={setIniciando} avisosEstilos={avisosEstilos} onAvisosEstilos={onAvisosEstilos} />
    </ConNavegadorRedes>
  )
}

const SECCIONES = [
  ['redes', 'Redes', 'compartir'], ['agentes', 'Agentes de IA', 'cubo'], ['creacion', 'Voz e imágenes', 'imagen'],
  ['perfil', 'Perfil y avisos', 'campana'], ['equipo', 'Equipo', 'pulso'], ['dispositivos', 'Otros dispositivos', 'movil'],
  VENTA ? ['apoyo', COBRAR ? 'Apoyo' : 'Cuenta', 'estrella'] : ['integraciones', 'Integraciones', 'globo']
] as const satisfies readonly Apartado[]

function Ajustes({ onDone, iniciando, onIniciando, seccion, apartado, avisosEstilos, onAvisosEstilos }: PreferenciaAvisosEstilos & { onDone(): void; iniciando: boolean; onIniciando(si: boolean): void; seccion?: string; apartado?: string }) {
  const activa = SECCIONES.some(([id]) => id === seccion) ? seccion : 'redes'
  const [redesVisitadas, setRedesVisitadas] = useState(activa === 'redes')
  const contenido = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activa === 'redes') setRedesVisitadas(true)
    contenido.current?.scrollTo(0, 0)
  }, [activa, apartado])
  return (
    <div className="opciones fondo-ramas" data-seccion={activa}>
      <CampoAscii variante="ramas" />
      <header className="opciones-titulo">
        <button className="opciones-volver" type="button" title="Volver al chat" aria-label="Volver al chat" onClick={onDone}><Icono de="izquierda" /></button>
        <div className="opciones-nombre">
          <h1>Opciones</h1>
          <VersionYApoyo className="muted small" />
        </div>
        <div className="opciones-titulo-acciones">
          <button className="ghost small" onClick={abrirBienvenida}>
            Ver la bienvenida
          </button>
          <button className="ghost small" onClick={abrirNovedades}>
            Ver novedades
          </button>
          {activa === 'redes' && iniciando && <BotonNavegador hilo={NAVEGADOR_REDES} trabajando={false} />}
        </div>
      </header>
      {/* Desde la web, los inicios de sesión de la computadora se ven aquí (server/ventanas-remotas.ts). */}
      {enLaWeb && <VueltaWeb />}
      <nav className="opciones-secciones" aria-label="Secciones de Opciones">
        {SECCIONES.map(([id, nombre, icono]) => <a key={id} href={`#/opciones/${id}`} aria-current={activa === id ? 'page' : undefined}><Icono de={icono} />{nombre}</a>)}
      </nav>
      <div ref={contenido} className="opciones-contenido">
      {(activa === 'redes' || redesVisitadas) && <section className="grupo redes-grupo" hidden={activa !== 'redes'}>
        <div className="redes-cabeza superficie-ascii redes-portada">
          {activa === 'redes' && <CampoAscii variante="malla" />}
          <div>
            <h2>Redes</h2>
            <p>Por donde salen tus videos. La Fábrica los programa en cada red y te avisa si algo falla.</p>
          </div>
          <a className="boton" href="#/mis-videos" title="Revisa y programa los que faltan, de todos los estilos">
            Programar videos
          </a>
        </div>
        <div className="panel">
          <RedesOpciones onIniciando={onIniciando} />
          <YoutubeOpciones />
        </div>
        <p className="grupo-nota">Los verticales salen en TikTok, Instagram y YouTube Shorts; los largos, en YouTube. La Fábrica tiene que estar abierta mientras sube a TikTok y a YouTube; Instagram publica aunque la computadora esté apagada.</p>
      </section>}
      {activa === 'apoyo' && VENTA && (
        <Grupo titulo={COBRAR ? 'Apoyo' : 'Cuenta'} nota={COBRAR ? 'La Fábrica es gratis. El apoyo es opcional; cancelado, lo ya pagado sigue valiendo hasta su fecha.' : 'La Fábrica es gratis. Tu clave te identifica en la comunidad.'}>
          <SuscripcionOpciones />
        </Grupo>
      )}
      {activa === 'agentes' && <OpcionesAgentes />}
      {activa === 'perfil' && <>
      <Grupo titulo="Sobre ti" nota="A qué te dedicas, tu canal, tu público y cómo te gusta que te hablen. Todos los agentes lo leen al empezar cada chat, así no lo repites en cada video. Lo que pidas en un mensaje manda sobre esto.">
        <SobreTi />
      </Grupo>
      <Grupo titulo="Avisos">
        <Avisos />
        <div className="item">
          <div className="fila">
            <span className="logo" aria-hidden><Icono de="megafono" /></span>
            <div className="fila-nombre">
              <strong>Cambios de estilos</strong>
              <span>Muestra automáticamente los anuncios de nuevas versiones de tus estilos.</span>
            </div>
            <Interruptor on={avisosEstilos} onCambiar={onAvisosEstilos} etiqueta="Avisos de cambios de estilos" />
          </div>
        </div>
      </Grupo>
      <Grupo titulo="Apariencia" nota="Cambia al instante y se recuerda en esta computadora. Los fondos y el movimiento de Cristal se quedan quietos si tu sistema pide reducir el movimiento.">
        <Apariencia />
      </Grupo>
      </>}
      {/* Lo que solo tiene La Fábrica: usarla desde otro dispositivo, traer tu Fábrica a otra computadora y el celular. */}
      {activa === 'dispositivos' && <>
      {enLaNube ? (
        <Grupo
          titulo="La Fábrica en la nube"
          nota="Esta Fábrica corre en tu Codespace de GitHub, sin tu computadora. Entra desde cualquier navegador con tu cuenta de GitHub en esta misma dirección. Deja abierta la pestaña de tu Codespace: mientras usas La Fábrica o algo trabaja, ahí le avisa a GitHub. Sin ella, GitHub la detiene tras un rato sin uso (en sus opciones lo subes hasta 4 horas) y la enciendes otra vez en github.com/codespaces: tus chats y tus videos se quedan."
        >
          <p className="small">
            <a href="https://github.com/settings/codespaces" target="_blank" rel="noreferrer">
              Cambiar cuánto espera GitHub antes de detenerla
            </a>
          </p>
        </Grupo>
      ) : (
        <Grupo
          titulo="La Fábrica en la web"
          nota="Usa tu Fábrica desde el navegador del celular o de otra computadora, con tus mismos chats, agentes y videos. Todo sigue trabajando en esta computadora: tiene que estar encendida, con internet y con La Fábrica abierta. La conexión va cifrada por un túnel de Cloudflare, y solo entran los dispositivos que conectes aquí. ¿Sin computadora? La Fábrica también corre en la nube, en web.lafabrica.invalid."
        >
          <SlothWebOpciones />
        </Grupo>
      )}
      <Grupo titulo="Tu Fábrica en otra computadora" nota="Con tu clave, La Fábrica guarda sola una copia de tus estilos, tus chats, «Sobre ti» y tus marcas. Escribe esa clave en otra computadora y te ofrece traerlo todo. Los videos y las cuentas conectadas no viajan.">
        <RespaldoOpciones />
      </Grupo>
      <TuCelular />
      </>}
      {activa === 'creacion' && <OpcionesCreacion apartado={apartado} />}
      {activa === 'integraciones' && !VENTA && <>
        <Grupo titulo="Llaves de API"><Llave id="youtube" /><Llave id="meta" /></Grupo>
        <Grupo titulo="Radar" nota="El Diff consulta estas fuentes para encontrar noticias recientes."><RadarOpciones /></Grupo>
      </>}
      {activa === 'equipo' && <OpcionesEquipo apartado={apartado} />}
      </div>
    </div>
  )
}

function OpcionesAgentes() {
  const [p, elegir] = useState<Proveedor>('claude')
  const navegacion = (
    <div className="opciones-agentes-lista" role="group" aria-labelledby="lista-proveedores">
      <h2 id="lista-proveedores">Proveedores</h2>
      {PROVEEDORES.map((agente) => <button key={agente} data-proveedor={agente} aria-pressed={agente === p} onClick={() => elegir(agente)}>
        <Logo de={agente} nombre={NOMBRE_AGENTE[agente]} /><span>{NOMBRE_AGENTE[agente]}</span>
      </button>)}
    </div>
  )
  const conexion = (<>
    <Grupo titulo="Actualizaciones de agentes">
      <AvisoAgentes />
    </Grupo>
    <Grupo titulo="Conexión">
      {p === 'claude' ? <Agentes /> : p === 'codex' ? <CuentaCodex /> : p === 'opencode' ? <CuentaOpenCode /> : <CuentaAgente key={p} p={p} />}
    </Grupo>
  </>)
  return <ActividadAgente proveedor={p} navegacion={navegacion} conexion={conexion} />
}

type Apartado = readonly [id: string, titulo: string, icono: NombreIcono]

const CREACION = [
  ['google', 'Google AI Studio', 'microfono'], ['sloth', 'Voces de La Fábrica', 'sonido'], ['externos', 'Proveedores externos', 'globo'],
  ['flow', 'Google Flow y Vids', 'imagen'], ['privacidad', 'Privacidad de Flow', 'escudo'], ['meta', 'Meta Muse', 'imagen']
] as const satisfies readonly Apartado[]

const EQUIPO = [
  ['rendimiento', 'Rendimiento', 'pulso'], ['disco', 'Espacio en disco', 'basura'], ['herramientas', 'Herramientas de video', 'descargar'],
  ['navegador', 'Navegador', 'globo']
] as const satisfies readonly Apartado[]

function NavegacionOpciones({ seccion, titulo, apartados, activa, children }: { seccion: string; titulo: string; apartados: readonly Apartado[]; activa: string; children: ReactNode }) {
  return <div className="opciones-apartados">
    <nav className="opciones-apartados-nav" aria-label={titulo}>
      {apartados.map(([id, nombre, icono]) => <a key={id} href={`#/opciones/${seccion}/${id}`} aria-current={id === activa ? 'page' : undefined}>
        <Icono de={icono} /><span>{nombre}</span>
      </a>)}
    </nav>
    <div className="opciones-apartados-principal">{children}</div>
  </div>
}

function OpcionesCreacion({ apartado }: { apartado?: string }) {
  const voz = useVoz()
  const [activa, titulo] = CREACION.find(([id]) => id === apartado) ?? CREACION[0]
  const esFlow = activa === 'flow' || activa === 'privacidad'
  return <NavegacionOpciones seccion="creacion" titulo="Voz e imágenes" apartados={CREACION} activa={activa}>
    <header className="opciones-apartados-cabecera"><h2>{titulo}</h2>
      {activa === 'google' && <p>Conecta tu cuenta de Google para generar narraciones. También puedes usarla en Google Flow.</p>}
      {activa === 'sloth' && <p>Gestiona tu clave, tus créditos y las voces que aparecen en el compositor.</p>}
      {activa === 'externos' && <p>Conecta un proveedor con su llave de API para añadir sus voces al selector.</p>}
      {activa === 'flow' && <p>Gestiona las cuentas y los créditos para generar imágenes con Nano Banana y clips con Veo. Google Vids hace clips con estas mismas cuentas, con su propio cupo y sin gastar créditos.</p>}
      {activa === 'privacidad' && <p>Decide si Flow puede usar tus generaciones para mejorar sus productos y si puedes enviar imágenes de referencia.</p>}
      {activa === 'meta' && <p>Agrega tus cuentas de Meta para generar imágenes y videos con Muse; La Fábrica reparte los pedidos entre ellas.</p>}
    </header>
    <div className={`panel${activa === 'externos' ? ' opciones-proveedores' : ''}`}>
      {activa === 'meta' ? <MetaOpciones /> : esFlow ? <FlowOpciones voz={voz} privacidad={activa === 'privacidad'} /> : <VozOpciones voz={voz} vista={activa} />}
    </div>
  </NavegacionOpciones>
}

function OpcionesEquipo({ apartado }: { apartado?: string }) {
  const [activa] = EQUIPO.find(([id]) => id === apartado) ?? EQUIPO[0]
  return <NavegacionOpciones seccion="equipo" titulo="Equipo" apartados={EQUIPO} activa={activa}>
    {activa === 'rendimiento' && <TuEquipo />}
    {activa === 'disco' && <EspacioDisco />}
    {activa === 'navegador' && <NavegadorDeGoogle />}
    {activa === 'herramientas' && <HerramientasEquipo />}
  </NavegacionOpciones>
}

function HerramientasEquipo() {
  const req = useRequisitos(true)
  return <Herramientas req={req} />
}
