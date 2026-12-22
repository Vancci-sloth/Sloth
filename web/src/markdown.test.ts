import assert from 'node:assert/strict'
import test from 'node:test'
import { bloquesDeMarkdown, bloquesQueCrecen, markdown } from './markdown.ts'

const TEXTOS = [
  '',
  'Hola',
  'Un párrafo\ncon dos líneas.\n\nOtro párrafo con **negritas**, `código` y [un enlace](https://ejemplo.com).',
  '# Título\n\n- uno\n- dos\n\n  sigue el dos\n\n- tres\n\n1. a\n2. b\n\n```ts\nconst x = 1\n\nconst y = 2\n```\n\nFin.',
  '| a | b |\n|---|---|\n| 1 | 2 |\n\n> cita\n>\n> larga\n\n---\n\nVer [la nota][1] y [otra][dos].\n\n[1]: https://uno.example\n[dos]: https://dos.example',
  'HTML que no pasa: <img src=x onerror=alert(1)> y <b>sí</b>\n\n<div>bloque</div>\n\n[mal](javascript:alert(1)) ![img](https://x.example/a.png)',
  'Se está escribiendo: ```\ncódigo sin cerrar\n\nmás',
  'Lista suelta:\n\n- a\n\n- b\n\n    código con sangría\n\nY sigue.\n\n\n\nCon líneas de más.'
]

test('Markdown: los bloques juntos son el mismo HTML que el texto entero', () => {
  for (const t of TEXTOS) assert.equal(bloquesDeMarkdown(t).join(''), markdown(t), t)
})

test('Markdown: mientras el texto crece, solo cambia el último bloque', () => {
  const antes = bloquesDeMarkdown('Uno.\n\nDos.\n\nTre')
  const despues = bloquesDeMarkdown('Uno.\n\nDos.\n\nTres y más')
  assert.deepEqual(despues.slice(0, -1), antes.slice(0, -1))
  assert.notEqual(despues.at(-1), antes.at(-1))
})

/** Lo que un analizador por trozos puede partir mal: cada uno cambia lo de antes al llegar una letra más. */
const QUE_CRECEN = [
  ...TEXTOS,
  'texto\n#etiqueta\n\n# Título\n\nUno\n===\n\nDos\n---\n\nfin',
  '1. a\n\n2. b\n\n   - dentro\n\n3) otra\n\n- [ ] tarea\n- [x] hecha\n\n\n    código\n\n\tmás código',
  '> cita\nsigue\n\n> otra\n> ```\n> código\n\nfuera',
  '```md\n# no es título\n\n- ni lista\n```\n\n~~~\nsin cerrar\n\n| a |',
  'a | b\n--|--\n1 | 2\n\n3 | 4\n\n| suelta |',
  '<details>\n<summary>x</summary>\n\ndentro\n\n</details>\n\n<!-- nota\n\nlarga -->\n\n<pre>\n\nhola\n</pre>',
  'Ver [uno] y [uno][1].\n\nMás texto.\n\n[1]: https://uno.example\n\n[uno]: https://dos.example "título"\n\nFin [1].',
  '<a href="https://x.example">abierto https://auto.example\n\nhttps://otro.example</a>\n\nhttps://tres.example',
  'Con saltos de Windows.\r\n\r\n- a\r\n- b\r\n\r\nFin.'
]

test('Markdown: por trozos sale lo mismo que analizando el texto entero, en cada paso', () => {
  for (const t of [...QUE_CRECEN, QUE_CRECEN.join('\n\n')])
    for (const paso of [1, 3, 17]) {
      const analizar = bloquesQueCrecen()
      for (let n = 0; n < t.length + paso; n += paso) {
        const parte = t.slice(0, n)
        assert.deepEqual(analizar(parte), bloquesDeMarkdown(parte), JSON.stringify(parte.slice(-80)))
      }
    }
})

test('Markdown: por trozos, un texto que no sigue al de antes se analiza entero', () => {
  const analizar = bloquesQueCrecen()
  for (const t of ['Uno.\n\nDos.\n\nTres.', 'Uno.\n\nDos.\n\nTres.\n\nCuatro.', 'Otro.\n\nTexto.', 'Otro.', ''])
    assert.deepEqual(analizar(t), bloquesDeMarkdown(t))
})

test('Markdown: una imagen del disco se pide al servidor del hilo; sin hilo, queda su texto', () => {
  const pedir = (ruta: string) => `/api/sessions/s/imagen?ruta=${encodeURIComponent(ruta)}`
  const [windows] = bloquesDeMarkdown('![Perro](C:\\v\\perro.jpg)', pedir)
  assert.match(windows, /<img src="\/api\/sessions\/s\/imagen\?ruta=C%3A%5Cv%5Cperro\.jpg" alt="Perro">/)
  assert.match(bloquesDeMarkdown('![Perro](file:///C:/v/mi%20perro.jpg)', pedir)[0], /ruta=C%3A%2Fv%2Fmi%20perro\.jpg"/)
  // Una carpeta con `#` llega como `%23`: vuelve a ser `#` en la ruta, o el servidor no encontraría la imagen.
  assert.match(bloquesDeMarkdown('![Perro](file:///C:/v/video%20%231/perro.jpg)', pedir)[0], /ruta=C%3A%2Fv%2Fvideo%20%231%2Fperro\.jpg"/)
  assert.match(bloquesDeMarkdown('![Perro](/Users/ana/perro.png)', pedir)[0], /ruta=%2FUsers%2Fana%2Fperro\.png"/)
  // Un `file://` es del disco en cualquier carpeta (la temporal de Mac); una ruta suelta así, no: puede ser de la web.
  assert.match(bloquesDeMarkdown('![Perro](file:///var/folders/x/perro.png)', pedir)[0], /ruta=%2Fvar%2Ffolders%2Fx%2Fperro\.png"/)
  assert.doesNotMatch(bloquesDeMarkdown('![Perro](/var/folders/x/perro.png)', pedir)[0], /ruta=/)
  assert.equal(markdown('![Perro](C:\\v\\perro.jpg)'), '<p>Perro</p>\n')
  assert.match(bloquesDeMarkdown('![web](https://x.example/a.png)', pedir)[0], /src="https:\/\/x\.example\/a\.png"/)
})

test('Markdown: bloquea enlaces javascript: aunque vengan con entidades HTML', () => {
  for (const mal of [
    '[x](&#106;avascript:alert(1))',
    '[x](&#x6a;avascript:alert(1))',
    '[x](java&#x09;script:alert(1))',
    '[x](javascript&colon;alert(1))',
    '[x](&#106avascript:alert(1))',
    '[x](&amp;#106;avascript:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)'
  ]) {
    assert.doesNotMatch(markdown(mal), /<a\b/i, mal)
  }
  assert.match(markdown('[ok](https://ejemplo.com/?a=1&amp;b=2)'), /<a href=/)
})

test('en el editor 3D omite el enlace de entrega a la ficha abierta en los mensajes antiguos', () => {
  const ruta = '#/modelos-3d/editar/mario'
  const actual = 'http://localhost:4848/' + ruta
  for (const destino of [ruta, actual]) {
    const enlace = `[Abrir en el editor 3D](${destino})`
    assert.deepEqual(bloquesDeMarkdown('Modelo guardado.\n\n' + enlace, undefined, actual), ['<p>Modelo guardado.</p>\n'])
    assert.match(bloquesDeMarkdown(enlace, undefined, actual + '-variante').join(''), /<a href=/)
    assert.match(bloquesDeMarkdown(enlace).join(''), /<a href=/)
    assert.match(bloquesDeMarkdown('`' + enlace + '`', undefined, actual).join(''), /<code>\[Abrir en el editor 3D\]/)
  }
})
