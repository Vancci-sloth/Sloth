# La vigía de Google y sus hilos de arreglo

Lee esto si la vigía te abrió un hilo («Arreglar Google Flow: …», «Arreglar Google AI Studio: …») o si tocas
`server/vigia.ts`, `server/curar.ts` o lo que Sloth busca en esas páginas. El porqué está en el ADR 0037.

## Qué tienes

- **El expediente** (la ruta viene en el encargo): `senales.json` con cada señal y su error entero. Por cada fallo de la
  computadora del creador hay dos archivos más: `NN-<servicio>-*.png`, la página al fallar (la cuenta de Flow va tapada), y
  `NN-<servicio>-arbol.txt`, lo que se podía pulsar y el árbol accesible de la página. Muchas veces el arreglo se ve
  ahí sin abrir Google.
- **La Sloth instalada**, con las cuentas de verdad: en `%LOCALAPPDATA%\Programs\sloth\app` (sus datos, en `app\data`),
  y su servidor en `http://localhost:4848`. Corre el código de la última versión, no el de tu worktree.

## 1. Reprodúcelo, con el código de hoy

```bash
curl -s -X POST http://localhost:4848/api/vigia/canario      # Flow y AI Studio, sin gastar (dice cada paso)
curl -s -X POST http://localhost:4848/api/flow/diagnostico -H 'content-type: application/json' -d '{"tipo":"imagen"}'
curl -s -X POST http://localhost:4848/api/voz/diagnostico
```

Si la instalada aún no trae la vigía, usa los dos últimos. Si lo que falló viene después de generar (esperar o bajar),
el diagnóstico no llega ahí: pide uno de verdad por la API de la instalada (`/api/flow/generar` con una imagen de Nano
Banana, que cuesta 0 créditos; `/api/voz/generar` con una frase corta), como lo hace el MCP (`server/flow/mcp.mjs`,
`server/voz/mcp.mjs`). Un video de Veo gasta créditos de verdad: solo si lo que falló es de video y no hay otra forma.

Si no se reproduce y no es de la página (la cuota, un 403, la sesión, la red, «actividad inusual»), dilo y no cambies
código.

## 2. Arréglalo

- Busca cada cosa por lo que no cambia con el idioma de la cuenta: iconos (`mat-icon`, `google-symbols`), clases
  propias (`download-button`, `flow-video-tile`), roles. Los textos cambian con el idioma.
- Lo que se busca con `hallar` (`server/curar.ts`) tiene `formas`: pon la nueva primero y deja la vieja de respaldo.
  Si el paso no gasta, ponle `ia: true`. A lo frágil que aún va con `locator(...)` directo, pásalo a `hallar` si lo
  tocas.
- Revisa los demás pasos de esa página: Google suele cambiar varios a la vez.
- Comenta el cambio en la cabecera del módulo con su fecha, como los anteriores («Comprobado el 16 de diciembre…»).

## 3. Compruébalo con tu código, contra Google

Levanta tu worktree como una Sloth de prueba con las cuentas de la instalada, en otro puerto. Enlaza **solo**
`data\flow` y `data\voz`. Nunca la carpeta `data` entera: los hilos, las redes y su piloto correrían dos veces, y el
piloto publicaría dos veces.

```powershell
# En tu worktree (sin node_modules: enlaza el del checkout principal, como junction).
New-Item -ItemType Junction -Path node_modules -Target C:\dev\vancci-sloth\node_modules
New-Item -ItemType Directory -Force data | Out-Null
$inst = "$env:LOCALAPPDATA\Programs\sloth\app\data"
Copy-Item "$inst\voz\cuenta.json" "$env:TEMP\cuenta-voz.respaldo.json"   # si algo falla, Sloth puede marcarla desconectada
New-Item -ItemType Junction -Path data\flow -Target "$inst\flow"
New-Item -ItemType Junction -Path data\voz -Target "$inst\voz"
$env:PORT = '4950'; $env:SLOTH_SOLO_CANARIO = '1'; node --import tsx server/index.ts
```

Con `SLOTH_SOLO_CANARIO=1`, esa Sloth no abre hilos ni corre el canario sola. Pídeselo tú:
`curl -s -X POST http://localhost:4950/api/vigia/canario`. Debe pasar entero, y lo que falló debe salir de punta a punta
por su API (`http://localhost:4950/api/flow/generar`, `/api/voz/generar`). El Edge de cada cuenta es el mismo de la
instalada (lo halla por su puerto, `puerto-sloth` en su perfil): no hagas la prueba mientras la instalada genera.

Al acabar, para el servidor y quita las junctions con `cmd /c rmdir data\flow`, `cmd /c rmdir data\voz` y
`cmd /c rmdir node_modules`. **No uses `Remove-Item`**: en Windows PowerShell 5.1 puede borrar lo de dentro, es decir,
las cuentas de la instalada. Luego compara `cuenta.json` con su respaldo.

Así se comprobó la vigía el 17 de diciembre de 2026: con la instalada cerrada, el canario pasó entero contra Google
(Flow con 4 cuentas, una imagen bajada de punta a punta) y AI Studio dio su 403 de siempre, que no es de la página.

Luego `npm run typecheck` y `npm test`.

## 4. Entrégalo

Haz un commit con lo que cambió Google y lo que comprobaste, y otro con la novedad express (`novedad.txt` y
`[para todos]`, `docs/agents/publicacion.md`). No publiques. Dile al creador qué pasaba, qué probaste y cuánto gastó
(pedidos de voz, créditos). Él decide si publica.
