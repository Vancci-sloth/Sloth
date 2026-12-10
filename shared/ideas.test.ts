import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alPerfil,
  cuenta,
  esOutlier,
  idiomaDe,
  medible,
  porMil,
  redDeReferencia,
  sinInvestigar,
  skillDe,
  sospechoso,
  TU_CANAL,
  TU_INSTAGRAM,
  urlVertical,
  usuarioDe,
  veces,
  viejo
} from './ideas.ts'
import type { Canal, CanalYT, Investigacion, VideoYT } from './types.ts'

const canal = (c: Partial<Canal> = {}): Canal => ({ id: 'c', nombre: 'C', publico: '', meta: '', semillas: [], vecinos: [], referencias: [], creado: 0, ...c })
const video = (v: Partial<VideoYT> & Pick<VideoYT, 'id' | 'de'>): VideoYT => ({ titulo: '', canal: '', canalId: 'x', vistas: 0, visto: 0, ...v })
const canalYT = (c: Partial<CanalYT> & Pick<CanalYT, 'id' | 'de'>): CanalYT => ({ nombre: '', url: '', mediana: 0, videos: 0, visto: 0, ...c })

test('idiomaDe reconoce español, inglés y portugués por sus palabras y signos', () => {
  assert.equal(idiomaDe('Cómo crear videos con IA gratis'), 'es')
  assert.equal(idiomaDe('How to make money with AI'), 'en')
  assert.equal(idiomaDe('Como fazer dinheiro com vídeo'), 'pt')
  // La ñ y los signos de apertura solos ya dicen español.
  assert.equal(idiomaDe('el año'), 'es')
  // La ç y la ã solas, portugués.
  assert.equal(idiomaDe('Ação'), 'pt')
})

test('idiomaDe no adivina con solo hashtags, menciones o un empate', () => {
  assert.equal(idiomaDe('#fyp #viral #parati'), undefined)
  // Las palabras dentro de un hashtag o una mención no cuentan.
  assert.equal(idiomaDe('#comocrear @the_best_channel'), undefined)
  assert.equal(idiomaDe('the que'), undefined)
  assert.equal(idiomaDe(''), undefined)
})

test('idiomaDe: con una pista de portugués, los acentos compartidos ya no suman al español', () => {
  // «você» y «não» apuntan al portugués; la é de «você» no debe contarse como español.
  assert.equal(idiomaDe('você não sabe'), 'pt')
})

test('idiomaDe no confunde una frase española con portugués por «está», «porque» o «aqui»', { todo: 'shared/ideas.ts:101 PALABRAS.pt incluye «está», «porque» y «aqui», que también son español (aqui, sin tilde, como se escribe en TikTok): «Está aquí porque sí» y «ven aqui ya» dan pt en vez de es' }, () => {
  assert.equal(idiomaDe('Está aquí porque sí'), 'es')
  assert.equal(idiomaDe('ven aqui ya'), 'es')
  assert.equal(idiomaDe('Esto está increíble'), 'es')
})

test('usuarioDe saca el usuario en minúsculas de enlaces y handles', () => {
  assert.equal(usuarioDe('https://www.tiktok.com/@Tu.Cuenta?lang=es'), 'tu.cuenta')
  assert.equal(usuarioDe('tiktok.com/@cuenta/video/123'), 'cuenta')
  assert.equal(usuarioDe('https://www.instagram.com/Cuenta_1/'), 'cuenta_1')
  assert.equal(usuarioDe('ig:@Cuenta'), 'cuenta')
  assert.equal(usuarioDe('  @Cuenta  '), 'cuenta')
  assert.equal(usuarioDe('cuenta/extra?x=1'), 'cuenta')
})

test('usuarioDe no toma «reel» o «p» de un enlace a un video de Instagram como usuario', { todo: 'shared/ideas.ts:91 usuarioDe: con https://www.instagram.com/reel/ABC/ devuelve «reel» (y «p» con /p/XYZ/), una cuenta que no existe' }, () => {
  assert.notEqual(usuarioDe('https://www.instagram.com/reel/ABC/'), 'reel')
  assert.notEqual(usuarioDe('https://www.instagram.com/p/XYZ/'), 'p')
})

test('redDeReferencia: Instagram por su dominio o el prefijo ig:, sin importar mayúsculas; lo demás es TikTok', () => {
  assert.equal(redDeReferencia('ig:@cuenta'), 'instagram')
  assert.equal(redDeReferencia('  IG:cuenta'), 'instagram')
  assert.equal(redDeReferencia('https://www.Instagram.com/cuenta'), 'instagram')
  assert.equal(redDeReferencia('@cuenta'), 'tiktok')
  assert.equal(redDeReferencia('https://www.tiktok.com/@cuenta'), 'tiktok')
  // «ig:» solo cuenta al principio.
  assert.equal(redDeReferencia('@mig:cuenta'), 'tiktok')
})

test('esOutlier pide 3× sin redondear y un piso de vistas distinto por red', () => {
  assert.equal(esOutlier({ x: 2.96, vistas: 50_000 }), false)
  assert.equal(esOutlier({ x: 3, vistas: 1000 }), true)
  assert.equal(esOutlier({ x: 3, vistas: 999 }), false)
  assert.equal(esOutlier({ x: 10, vistas: 9999, red: 'tiktok' }), false)
  assert.equal(esOutlier({ x: 3, vistas: 10_000, red: 'instagram' }), true)
  assert.equal(esOutlier({ vistas: 1_000_000 }), false)
})

test('veces corta a un decimal sin redondear hacia arriba', () => {
  assert.equal(veces(2.96), '2.9×')
  assert.equal(veces(3), '3×')
  assert.equal(veces(10.05), '10×')
  assert.equal(veces(0.04), '0×')
})

test('porMil y sospechoso no dividen entre cero ni inventan comentarios', () => {
  assert.equal(porMil({ vistas: 0, comentarios: 5 }), undefined)
  assert.equal(porMil({ vistas: 1000 }), undefined)
  assert.equal(porMil({ vistas: 2000, comentarios: 0 }), 0)
  assert.equal(porMil({ vistas: 2000, comentarios: 3 }), 1.5)
  // Sin comentarios leídos no se sabe: no es sospechoso.
  assert.equal(sospechoso({ vistas: 5_000_000 }), false)
  assert.equal(sospechoso({ vistas: 7_200_000, comentarios: 52 }), true)
  assert.equal(sospechoso({ vistas: 50_000, comentarios: 0 }), true)
  assert.equal(sospechoso({ vistas: 49_999, comentarios: 0 }), false)
  // Un video orgánico (0,4 por mil o más) no lo es.
  assert.equal(sospechoso({ vistas: 100_000, comentarios: 40 }), false)
})

test('viejo: más de un año exacto; sin fecha no se sabe', () => {
  const hoy = Date.parse('2026-10-11T00:00:00Z')
  assert.equal(viejo(undefined, hoy), undefined)
  assert.equal(viejo('2025-10-11T00:00:00Z', hoy), false)
  assert.equal(viejo('2025-10-10T00:00:00Z', hoy), true)
  assert.equal(viejo('2026-09-01', hoy), false)
})

test('cuenta y medible: los largos de YouTube, todos los verticales y el canal propio siempre', () => {
  assert.equal(cuenta({ segundos: 239 }), false)
  assert.equal(cuenta({ segundos: 240 }), true)
  assert.equal(cuenta({}), false)
  assert.equal(cuenta({ segundos: 15, red: 'tiktok' }), true)
  assert.equal(medible({ videos: 7 }), false)
  assert.equal(medible({ videos: 8 }), true)
  assert.equal(medible({ videos: 0, propio: true }), true)
})

test('skillDe y urlVertical según la red', () => {
  assert.equal(skillDe({ formato: 'vertical' }), 'ideas-vertical')
  assert.equal(skillDe({}), 'ideas-youtube')
  assert.equal(urlVertical({ id: '1', canal: '@yo', red: 'tiktok', url: 'https://x/y' }), 'https://x/y')
  assert.equal(urlVertical({ id: 'ABC', canal: '@yo', red: 'instagram' }), 'https://www.instagram.com/reel/ABC/')
  assert.equal(urlVertical({ id: '99', canal: '@yo', red: 'tiktok' }), 'https://www.tiktok.com/@yo/video/99')
  assert.equal(urlVertical({ id: '99', canal: 'yo' }), 'https://www.tiktok.com/@yo/video/99')
})

test('alPerfil quita lo que trajo un término que ya no está y recorta los orígenes', () => {
  const c = canal({ semillas: ['a'], vecinos: ['b'], referencias: ['@r'], handle: '@yo' })
  const v1 = video({ id: 'v1', canalId: 'X', de: ['c', 'a'] })
  const v3 = video({ id: 'v3', canalId: 'P', de: [TU_CANAL] })
  const inv: Investigacion = {
    terminos: [
      { termino: 'a', vecino: true, largos: 1, mediana: 1, ids: [], visto: 0 },
      { termino: 'b', largos: 1, mediana: 1, ids: [], visto: 0 },
      { termino: 'c', largos: 1, mediana: 1, ids: [], visto: 0 }
    ],
    canales: [canalYT({ id: 'X', de: 'c' }), canalYT({ id: 'Y', de: 'c' }), canalYT({ id: 'Z', de: '@r' })],
    videos: [v1, video({ id: 'v2', de: ['c'] }), v3]
  }
  const r = alPerfil(inv, c)
  // «a» pasó de vecino a semilla, «b» es vecino hoy y «c» ya no está.
  assert.deepEqual(r.terminos.map((t) => [t.termino, t.vecino]), [['a', undefined], ['b', true]])
  assert.deepEqual(r.videos.map((v) => [v.id, v.de]), [['v1', ['a']], ['v3', [TU_CANAL]]])
  // Un video que no perdió orígenes es el mismo objeto; el recortado, una copia.
  assert.equal(r.videos[1], v3)
  assert.notEqual(r.videos[0], v1)
  assert.deepEqual(v1.de, ['c', 'a'])
  // X lo trajo «c», pero tiene un video que cuenta: dice que lo trajo «a». Y sobra; Z sigue igual.
  assert.deepEqual(r.canales.map((x) => [x.id, x.de]), [['X', 'a'], ['Z', '@r']])
})

test('alPerfil: tu canal y tu Instagram solo cuentan si siguen en el perfil', () => {
  const inv: Investigacion = {
    terminos: [],
    canales: [],
    videos: [video({ id: 'tt', de: [TU_CANAL] }), video({ id: 'ig', de: [TU_INSTAGRAM] })]
  }
  assert.deepEqual(alPerfil(inv, canal()).videos, [])
  // Instagram es solo de un canal vertical.
  assert.deepEqual(alPerfil(inv, canal({ handle: '@yo', instagram: '@yo' })).videos.map((v) => v.id), ['tt'])
  assert.deepEqual(alPerfil(inv, canal({ formato: 'vertical', handle: '@yo', instagram: '@yo' })).videos.map((v) => v.id), ['tt', 'ig'])
})

test('sinInvestigar sin investigación pide todo, sin repetir términos', () => {
  const c = canal({ semillas: ['a', 'a'], vecinos: ['a', 'b'], referencias: ['@r'], handle: '@yo' })
  assert.deepEqual(sinInvestigar(null, c), ['a', 'b', '@r', TU_CANAL])
  assert.deepEqual(sinInvestigar(null, canal()), [])
})

test('sinInvestigar: tu canal de YouTube se reconoce por propio; en uno vertical, por su origen', () => {
  const c = canal({ semillas: ['a', 'b'], referencias: ['@r', '@s'], handle: '@yo' })
  const inv: Investigacion = {
    terminos: [{ termino: 'a', largos: 0, mediana: 0, ids: [], visto: 0 }],
    canales: [canalYT({ id: 'R', de: '@r' }), canalYT({ id: 'P', de: 'otra cosa', propio: true })],
    videos: []
  }
  assert.deepEqual(sinInvestigar(inv, c), ['b', '@s'])
  // En un canal vertical, `propio` no basta: se busca la cuenta leída como «tu canal».
  const vertical = canal({ formato: 'vertical', handle: '@yo', instagram: '@yo.ig' })
  assert.deepEqual(sinInvestigar(inv, vertical), [TU_CANAL, TU_INSTAGRAM])
  const leidas: Investigacion = { ...inv, canales: [canalYT({ id: 'T', de: TU_CANAL }), canalYT({ id: 'I', de: TU_INSTAGRAM })] }
  assert.deepEqual(sinInvestigar(leidas, vertical), [])
})
