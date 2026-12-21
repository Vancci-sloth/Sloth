"""
Contrato público: modelos sin iconos no requieren Phosphor; pedir un icono sí. Los de la comunidad llegan de Sloth. Y lo
que viaja con los modelos (comun.tsx y formas.ts) llega al proyecto con `usar` y `nuevo`, y `guardar` lo deja importar si
es el de la biblioteca. `plan` valida el plan de un modelo desde imagen, y `revisar` avisa de las piezas y lleva la cuenta
de las rondas contra la foto: solo las que se comparan desde la cámara de la foto, hasta el tope, y de nuevo desde cero
cuando se rehace el plan.
"""
import base64
import http.server
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("modelos.py")
SALIDA = 'pieza: import { Pieza } from "../modelos/pieza";\n'


class ModelosCLI(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.raiz = Path(temporal.name)
        self.biblioteca = self.raiz / "biblioteca"
        scripts = self.biblioteca / "scripts"
        scripts.mkdir(parents=True)
        self.script = scripts / "modelos.py"
        self.script.write_bytes(SCRIPT.read_bytes())
        (scripts / "comparar.py").write_bytes(SCRIPT.with_name("comparar.py").read_bytes())
        (self.biblioteca / "categorias.json").write_text('[{"nombre":"Objetos"}]', encoding="utf-8")
        (self.biblioteca / "comun.tsx").write_text("// común de prueba\n", encoding="utf-8")
        (self.biblioteca / "formas.ts").write_text("// formas de prueba\n", encoding="utf-8")
        self.modelo = self.biblioteca / "modelos" / "pieza"
        self.modelo.mkdir(parents=True)
        self.ficha([])
        (self.modelo / "pieza.tsx").write_text("export const Pieza = () => null;\n", encoding="utf-8")
        self.proyecto = self.raiz / "video"
        self.proyecto.mkdir()
        (self.proyecto / "package.json").write_text('{}', encoding="utf-8")

    def ficha(self, iconos):
        (self.modelo / "modelo.json").write_text(
            json.dumps({"usa": [], "iconos": iconos, "exporta": ["Pieza"]}), encoding="utf-8")

    def ejecutar(self, *args, sloth=""):
        entorno = {k: v for k, v in os.environ.items() if k != "SLOTH_URL"}
        if sloth:
            entorno["SLOTH_URL"] = sloth
        return subprocess.run(
            [sys.executable, "-B", "-X", "utf8", str(self.script), *args],
            cwd=self.proyecto, capture_output=True, text=True, encoding="utf-8", env=entorno)

    def sloth(self, modelos, cerrados=(), dentro=None):
        """
        Un Sloth de mentira con esos modelos de la comunidad instalados: {id: (ficha, {ruta: texto})}. `dentro`: los que
        vienen en el paquete de otro (no se listan, pero se dan).
        """
        todos = {**modelos, **(dentro or {})}

        class Api(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/api/modelos3d/comunidad/fichas":
                    cuerpo = {"modelos": [{"id": i, "ficha": f, "principal": True, "autor": "Ana"} for i, (f, _) in modelos.items()], "cerrados": list(cerrados)}
                elif self.path.startswith("/api/modelos3d/comunidad/modelo/") and self.path.rsplit("/", 1)[1] in todos:
                    ficha, archivos = todos[self.path.rsplit("/", 1)[1]]
                    cuerpo = {"ficha": ficha, "archivos": {r: base64.b64encode(t.encode()).decode() for r, t in archivos.items()}}
                else:
                    self.send_response(404)
                    self.end_headers()
                    return
                datos = json.dumps(cuerpo).encode()
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.end_headers()
                self.wfile.write(datos)

            def log_message(self, *args):
                pass

        servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Api)
        threading.Thread(target=servidor.serve_forever, daemon=True).start()
        self.addCleanup(servidor.server_close)
        self.addCleanup(servidor.shutdown)
        return f"http://127.0.0.1:{servidor.server_address[1]}"

    def test_los_de_la_comunidad_llegan_de_sloth_y_no_se_guardan_en_la_biblioteca(self):
        ficha = {"nombre": "Caja de Ana", "descripcion": "Una caja que se abre.", "etiquetas": ["caja"], "exporta": ["CajaAna"], "usa": ["bisagra"], "iconos": []}
        bisagra = {"nombre": "Bisagra", "descripcion": "La de la caja.", "etiquetas": [], "exporta": ["Bisagra"], "usa": [], "iconos": []}
        url = self.sloth(
            {"caja-ana": (ficha, {"caja-ana.tsx": "// Una caja.\nexport const CajaAna = () => null;\n", "archivos/tapa.png": "png"})},
            ["cerrada"],
            {"bisagra": (bisagra, {"bisagra.tsx": "export const Bisagra = () => null;\n"})},
        )
        (self.modelo / "modelo.json").write_text(json.dumps({**ficha, "nombre": "Pieza", "etiquetas": ["pieza"], "exporta": ["Pieza"]}), encoding="utf-8")
        r = self.ejecutar("buscar", "caja", sloth=url)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("caja-ana · Caja de Ana", r.stdout)
        self.assertIn("de la comunidad (lo compartió Ana)", r.stdout)
        r = self.ejecutar("usar", "caja-ana", sloth=url)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('caja-ana: import { CajaAna } from "../modelos/caja-ana";', r.stdout)
        self.assertEqual((self.proyecto / "src/modelos/caja-ana.tsx").read_text(encoding="utf-8"), "// Una caja.\nexport const CajaAna = () => null;\n")
        self.assertEqual((self.proyecto / "public/modelos/caja-ana/tapa.png").read_text(encoding="utf-8"), "png")
        # Lo que usa viene en su mismo paquete, aunque no salga al buscar.
        self.assertEqual((self.proyecto / "src/modelos/bisagra.tsx").read_text(encoding="utf-8"), "export const Bisagra = () => null;\n")
        # Lo que se le cambie en el video no pasa a la biblioteca, ni siendo uno que se cerró.
        for id_ in ("caja-ana", "cerrada"):
            r = self.ejecutar("guardar", id_, "--sin-vista", sloth=url)
            self.assertEqual(r.returncode, 1)
            self.assertIn("es un modelo de la comunidad", r.stderr)
        self.assertFalse((self.biblioteca / "modelos" / "caja-ana").exists())
        r = self.ejecutar("usar", "cerrada", sloth=url)
        self.assertEqual(r.returncode, 1)
        self.assertIn("se cerró al acabarse el apoyo", r.stderr)
        # Sin Sloth, no hay comunidad: solo la biblioteca.
        r = self.ejecutar("usar", "caja-ana")
        self.assertEqual(r.returncode, 1)
        self.assertIn("No hay «caja-ana» en la biblioteca", r.stderr)

    def test_usar_sin_iconos(self):
        archivos = self.modelo / "archivos"
        archivos.mkdir()
        (archivos / "geometria.bin").write_bytes(b"geometria de prueba")
        r = self.ejecutar("usar", "pieza")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, SALIDA, ""))
        for nombre in ("pieza.tsx", "comun.tsx", "formas.ts"):
            origen = self.modelo if nombre == "pieza.tsx" else self.biblioteca
            self.assertEqual((self.proyecto / "src/modelos" / nombre).read_bytes(), (origen / nombre).read_bytes())
        self.assertEqual((self.proyecto / "public/modelos/pieza/geometria.bin").read_bytes(), (archivos / "geometria.bin").read_bytes())
        self.assertFalse((self.proyecto / "public/iconos").exists())

    def test_iconos_sin_phosphor_no_cambia_archivos(self):
        antes = {str(p.relative_to(self.raiz)): p.read_bytes() for p in self.raiz.rglob("*") if p.is_file()}
        r = self.ejecutar("iconos", "heart")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (
            1, "", "No está @phosphor-icons/core en node_modules: npm i @phosphor-icons/core\n"))
        self.assertEqual(antes, {str(p.relative_to(self.raiz)): p.read_bytes() for p in self.raiz.rglob("*") if p.is_file()})

    def test_usar_con_iconos_sigue_copiando_svg(self):
        self.ficha(["heart"])
        assets = self.proyecto / "node_modules/@phosphor-icons/core/assets/fill"
        assets.mkdir(parents=True)
        (assets / "heart-fill.svg").write_text('<svg fill="currentColor"><path/></svg>', encoding="utf-8")
        r = self.ejecutar("usar", "pieza")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, SALIDA, ""))
        self.assertEqual((self.proyecto / "public/iconos/heart.svg").read_text(encoding="utf-8"), '<svg><path/></svg>')

    def guardar(self, importa, id_="bicho"):
        """Escribe un modelo con esa línea de import y lo guarda sin sacar su vista."""
        src = self.proyecto / "src/modelos"
        src.mkdir(parents=True, exist_ok=True)
        (src / f"{id_}.tsx").write_text(f"{importa}\nexport const Bicho = () => null;\nexport const Muestra = () => null;\n", encoding="utf-8")
        return self.ejecutar("guardar", id_, "--nombre", "Bicho", "--resumen", "Un bicho", "--categoria", "Objetos",
                             "--descripcion", "Un bicho de prueba.", "--hace", "está", "--etiquetas", "bicho", "--sin-vista")

    def test_usar_y_revisar_ponen_al_dia_comun_y_formas_y_guardan_lo_que_habia(self):
        # Un video de antes: su formas.ts no conoce lo nuevo y un modelo de ahora no se dibujaría con él. El modelo que el
        # video retocó, en cambio, no se pisa sin --pisa.
        src = self.proyecto / "src/modelos"
        src.mkdir(parents=True)
        (src / "formas.ts").write_text("// las de un video viejo\n", encoding="utf-8")
        (src / "pieza.tsx").write_text("// retocada en este video\n", encoding="utf-8")
        r = self.ejecutar("usar", "pieza")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("aviso: src/modelos/formas.ts no era el de la biblioteca; lo puse al día y el que había queda en formas.ts.anterior.", r.stdout)
        self.assertIn("pieza.tsx ya existe y es distinto", r.stdout)
        self.assertEqual((src / "formas.ts").read_bytes(), (self.biblioteca / "formas.ts").read_bytes())
        self.assertEqual((src / "formas.ts.anterior").read_text(encoding="utf-8"), "// las de un video viejo\n")
        self.assertEqual((src / "pieza.tsx").read_text(encoding="utf-8"), "// retocada en este video\n")
        self.assertFalse((src / "comun.tsx.anterior").exists())
        # Al día, no avisa ni deja otra copia.
        (src / "formas.ts.anterior").unlink()
        r = self.ejecutar("usar", "pieza", "--pisa")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, SALIDA, ""))
        self.assertFalse((src / "formas.ts.anterior").exists())
        # `revisar` hace lo mismo antes de sacar las tomas (que aquí no salen: no hay node_modules).
        (src / "comun.tsx").write_text("// con una línea de más\n", encoding="utf-8")
        r = self.ejecutar("revisar", "pieza")
        self.assertEqual(r.returncode, 1)
        self.assertIn("le falta node_modules", r.stderr)
        self.assertIn("src/modelos/comun.tsx no era el de la biblioteca", r.stdout)
        self.assertEqual((src / "comun.tsx").read_bytes(), (self.biblioteca / "comun.tsx").read_bytes())
        self.assertEqual((src / "comun.tsx.anterior").read_text(encoding="utf-8"), "// con una línea de más\n")

    def test_guardar_acepta_formas_con_cualquier_comilla(self):
        for comilla in ('"', "'"):
            self.ejecutar("usar", "pieza")
            r = self.guardar(f"import {{ piel }} from {comilla}./formas{comilla};\nimport {{ v3 }} from {comilla}./comun{comilla};\nimport {{ Pieza }} from {comilla}./pieza{comilla};")
            self.assertEqual((r.returncode, r.stderr), (0, ""))
            ficha = json.loads((self.biblioteca / "modelos/bicho/modelo.json").read_text(encoding="utf-8"))
            # Ni comun ni formas son modelos: no entran en lo que usa.
            self.assertEqual(ficha["usa"], ["pieza"])

    def test_guardar_rechaza_unas_formas_que_no_son_las_de_la_biblioteca(self):
        self.ejecutar("usar", "pieza")
        (self.proyecto / "src/modelos/formas.ts").write_text("// cambiadas en el proyecto\n", encoding="utf-8")
        r = self.guardar('import { piel } from "./formas";')
        self.assertEqual((r.returncode, r.stdout), (1, ""))
        self.assertIn("src/modelos/formas.ts no es el de la biblioteca", r.stderr)
        self.assertFalse((self.biblioteca / "modelos/bicho").exists())

    def test_guardar_rechaza_un_import_no_permitido_con_comillas_simples(self):
        for comilla in ('"', "'"):
            r = self.guardar(f"import _ from {comilla}lodash{comilla};")
            self.assertEqual((r.returncode, r.stdout), (1, ""))
            self.assertIn("Importa «lodash»", r.stderr)
        self.assertFalse((self.biblioteca / "modelos/bicho").exists())

    def test_nuevo_trae_comun_y_formas(self):
        # El proyecto de prueba ya tiene package.json: `nuevo` no copia la plantilla, pero sí lo común y el andamio.
        base = self.biblioteca.parent / "video-base" / "scripts"
        base.mkdir(parents=True)
        (base / "espacio.py").write_text("def enlazar_modulos(*_):\n    pass\n", encoding="utf-8")
        r = self.ejecutar("nuevo", "bicho")
        self.assertEqual(r.returncode, 0, r.stderr)
        for nombre in ("comun.tsx", "formas.ts"):
            self.assertEqual((self.proyecto / "src/modelos" / nombre).read_bytes(), (self.biblioteca / nombre).read_bytes())
        self.assertIn("RoundedBoxGeometry", (self.proyecto / "src/modelos/bicho.tsx").read_text(encoding="utf-8"))
        # Antes mandaba a `vista`, que falla con un modelo sin guardar.
        self.assertIn("`revisar bicho`", r.stdout)
        self.assertNotIn("`vista bicho`", r.stdout)
        r = self.ejecutar("nuevo", "lagarto-verde", "--organico")
        self.assertEqual(r.returncode, 0, r.stderr)
        andamio = (self.proyecto / "src/modelos/lagarto-verde.tsx").read_text(encoding="utf-8")
        self.assertIn('from "./formas"', andamio)
        self.assertIn("export const LagartoVerde", andamio)
        self.assertIn('<mesh name="cuerpo"', andamio)
        self.assertNotIn("{{", andamio)
        # Quien ya dejó el cubo (SKILL.md, 6) y luego lee IMAGEN.md: --organico lo cambia si nadie lo tocó, con su cabecera.
        self.assertEqual(self.ejecutar("nuevo", "tortuga", "--nombre", "Tortuga", "--descripcion", "de tierra").returncode, 0)
        r = self.ejecutar("nuevo", "tortuga", "--organico")
        self.assertEqual(r.returncode, 0, r.stderr)
        andamio = (self.proyecto / "src/modelos/tortuga.tsx").read_text(encoding="utf-8")
        self.assertTrue(andamio.startswith("// Tortuga: de tierra\n"), andamio[:60])
        self.assertIn('from "./formas"', andamio)
        # Con el cubo ya cambiado por algo, o sin --organico, no se pisa.
        for args in (["nuevo", "tortuga", "--organico"], ["nuevo", "bicho"]):
            r = self.ejecutar(*args)
            self.assertEqual(r.returncode, 1)
            self.assertIn("ya existe: sigue con él", r.stderr)
        (self.proyecto / "src/modelos/bicho.tsx").write_text("// ya es otra cosa\n", encoding="utf-8")
        self.assertEqual(self.ejecutar("nuevo", "bicho", "--organico").returncode, 1)
        self.assertEqual((self.proyecto / "src/modelos/bicho.tsx").read_text(encoding="utf-8"), "// ya es otra cosa\n")

    def plan(self, **cambios):
        datos = {
            "sujeto": "Saurópodo adulto de cuello alzado, de perfil",
            "organico": True,
            "camara": {"azimut": 90, "elevacion": 5},
            "piezas": [
                {"nombre": "cuerpo", "forma": "piel", "padre": None},
                {"nombre": "cuello", "forma": "piel", "padre": "cuerpo", "solape": 0.04},
                {"nombre": "cola", "forma": "tubo", "padre": "cuerpo", "solape": 0.03},
            ],
            "rasgos": ["cuello más largo que el torso", "cola en punta", "patas como columnas con codo"],
            "inventado": ["el lado que no se ve"],
            **cambios,
        }
        (self.proyecto / "plan-bicho.json").write_text(json.dumps(datos), encoding="utf-8")
        return self.ejecutar("plan", "bicho")

    def test_plan_valido(self):
        r = self.plan()
        self.assertEqual((r.returncode, r.stderr), (0, ""))
        self.assertIn("3 piezas, 3 rasgos, cámara de la foto a 90°", r.stdout)
        # Una piel nace de la de su padre (`sobre`) y va sin solape; un ojo es una esfera.
        r = self.plan(piezas=[{"nombre": "cuerpo", "forma": "piel", "padre": None}, {"nombre": "cuello", "forma": "piel", "padre": "cuerpo"},
                              {"nombre": "ojo", "forma": "esfera", "padre": "cuello", "solape": 0.01}])
        self.assertEqual((r.returncode, r.stderr), (0, ""))

    def test_plan_rechaza_lo_que_no_es_un_plan(self):
        r = self.ejecutar("plan", "bicho")
        self.assertEqual(r.returncode, 1)
        self.assertIn("No está plan-bicho.json", r.stderr)
        casos = {
            "una sola pieza no es un plan": {"piezas": [{"nombre": "cuerpo", "forma": "piel", "padre": None}]},
            "una sola pieza va sin padre": {"piezas": [{"nombre": "cuerpo", "forma": "piel"}, {"nombre": "cola", "forma": "tubo"}]},
            "su padre «torso» no es otra pieza": {"piezas": [{"nombre": "cuerpo", "forma": "piel"}, {"nombre": "cola", "forma": "tubo", "padre": "torso", "solape": 0.03}]},
            "le falta `solape`": {"piezas": [{"nombre": "cuerpo", "forma": "piel"}, {"nombre": "cola", "forma": "tubo", "padre": "cuerpo"}]},
            "no «cilindro»": {"piezas": [{"nombre": "cuerpo", "forma": "piel"}, {"nombre": "pata", "forma": "cilindro", "padre": "cuerpo", "solape": 0.03}]},
            "no es una caja": {"piezas": [{"nombre": "cuerpo", "forma": "caja"}, {"nombre": "cola", "forma": "tubo", "padre": "cuerpo", "solape": 0.03}]},
            "no es una caja ni una esfera": {"piezas": [{"nombre": "cuerpo", "forma": "esfera"}, {"nombre": "cola", "forma": "tubo", "padre": "cuerpo", "solape": 0.03}]},
            "`rasgos`: de 3 a 5": {"rasgos": []},
            "`inventado`": {"inventado": None},
            "`camara`": {"camara": {"azimut": "de lado"}},
            "`sujeto`": {"sujeto": ""},
        }
        for mensaje, cambios in casos.items():
            r = self.plan(**cambios)
            self.assertEqual((r.returncode, r.stdout), (1, ""), mensaje)
            self.assertIn(mensaje, r.stderr)
        # Un objeto duro sí puede ser una caja, y «extrusión» vale con acento.
        r = self.plan(organico=False, piezas=[{"nombre": "cuerpo", "forma": "caja"}, {"nombre": "asa", "forma": "extrusión", "padre": "cuerpo", "solape": 0.02}])
        self.assertEqual((r.returncode, r.stderr), (0, ""))

    def revision(self, piezas, caja):
        carpeta = self.proyecto / "out/revision-3d/bicho"
        carpeta.mkdir(parents=True, exist_ok=True)
        (carpeta / "piezas.json").write_text(json.dumps({"caja": caja, "piezas": piezas}), encoding="utf-8")
        return carpeta

    def test_revisar_avisa_de_las_piezas_sin_mirar_imagenes(self):
        r = self.ejecutar("revisar", "bicho", "--sin-tomas")
        self.assertEqual(r.returncode, 1)
        self.assertIn("No hay tomas", r.stderr)
        # Como el dinosaurio que salió mal: a lo largo de x, grande, sin nombres, con una uña suelta y una cresta plana.
        self.revision([
            {"nombre": "", "ruta": "0/0", "triangulos": 1500, "caja": [-1.2, 0.1, -0.3, 1.2, 0.9, 0.3], "distintos": [65, 65, 65]},
            {"nombre": "uña", "ruta": "0/1", "triangulos": 300, "caja": [1.5, 0.1, 0, 1.6, 0.2, 0.1], "distintos": [40, 40, 40]},
            {"nombre": "cresta", "ruta": "0/2", "triangulos": 400, "caja": [-0.5, 0.8, -0.01, 0.5, 1.2, 0.01], "distintos": [65, 65, 2]},
        ], [-1.2, 0.1, -0.3, 1.6, 1.2, 0.3])
        r = self.ejecutar("revisar", "bicho", "--sin-tomas")
        self.assertEqual(r.returncode, 0, r.stderr)
        for aviso in ("1 de 3 mallas sin nombre (rutas 0/0)", "flotan, sin tocar ninguna otra pieza: «uña»", "planas como una losa: «cresta» en z",
                      "lo más largo mide 2.80 m", "no apoya en el piso", "quizá está construido de lado"):
            self.assertIn(aviso, r.stdout)
        # Uno bien hecho no recibe avisos de geometría; una caja con pocos triángulos no es una losa.
        self.revision([
            {"nombre": "cuerpo", "ruta": "0/0", "triangulos": 8000, "caja": [-0.3, 0, -0.5, 0.3, 1, 0.8], "distintos": [65, 65, 65]},
            {"nombre": "base", "ruta": "0/1", "triangulos": 12, "caja": [-0.3, 0, -0.5, 0.3, 0.05, 0.8], "distintos": [2, 2, 2]},
        ], [-0.3, 0, -0.5, 0.3, 1, 0.8])
        r = self.ejecutar("revisar", "bicho", "--sin-tomas")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("aviso:", r.stdout)
        # Sin informe (no llegó de la vitrina) se dice y se sigue.
        (self.proyecto / "out/revision-3d/bicho/piezas.json").unlink()
        r = self.ejecutar("revisar", "bicho", "--sin-tomas")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("sin informe de piezas", r.stdout)
        self.assertEqual(self.ejecutar("revisar", "bicho", "--sin-tomas", "--referencia", "no-esta.png").returncode, 1)

    @unittest.skipUnless(importlib.util.find_spec("PIL"), "sin Pillow no se comparan imágenes")
    def test_revisar_con_la_foto_elige_la_toma_y_cuenta_las_rondas(self):
        from PIL import Image, ImageDraw

        cuna = [(20, 180), (180, 180), (180, 40)]  # una cuña que sube hacia la derecha
        caja = [(60, 20), (140, 20), (140, 180), (60, 180)]

        def figura(ruta, puntos, lado=200, hueco=0):
            """La figura y, con `hueco`, un cuadrado de ese lado que le falta por dentro: resta parecido sin mover su caja."""
            im = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
            lapiz = ImageDraw.Draw(im)
            lapiz.polygon(puntos, fill=(120, 140, 90, 255))
            if hueco:
                lapiz.rectangle((120, 140, 120 + hueco, 140 + hueco), fill=(0, 0, 0, 0))
            im.save(ruta)

        carpeta = self.revision([{"nombre": "cuerpo", "ruta": "0/0", "triangulos": 8000, "caja": [-0.3, 0, -0.5, 0.3, 1, 0.8], "distintos": [65, 65, 65]}],
                                [-0.3, 0, -0.5, 0.3, 1, 0.8])
        registro = carpeta / "rondas.json"
        rondas = lambda: json.loads(registro.read_text(encoding="utf-8"))  # noqa: E731
        foto = self.raiz / "foto.png"
        figura(foto, cuna, 300)
        figura(carpeta / "frente.png", caja)
        figura(carpeta / "perfil.png", [(200 - x, y) for x, y in cuna])  # la cuña, mirando al otro lado

        def revisar(*mas):
            r = self.ejecutar("revisar", "bicho", "--sin-tomas", "--referencia", str(foto), *mas)
            self.assertEqual(r.returncode, 0, r.stderr)
            return r.stdout

        # Sin la cámara de la foto no hay toma desde-referencia: dice cuál se parece más, pero no gasta una ronda.
        salida = revisar()
        self.assertIn("es «perfil» en espejo", salida)
        self.assertIn("Falta la cámara de la foto", salida)
        self.assertIn("no cuenta como ronda", salida)
        self.assertNotIn("ronda 1 de 6", salida)
        self.assertFalse(registro.exists())
        for nombre in ("hoja.png", "hoja-referencia.png", "calco.png"):
            self.assertTrue((carpeta / nombre).exists(), nombre)
        self.assertEqual((self.proyecto / "referencias/foto.png").read_bytes(), foto.read_bytes())
        # --sin-tomas no renderiza: con un ángulo nuevo daría el número de la toma vieja.
        r = self.ejecutar("revisar", "bicho", "--sin-tomas", "--referencia", str(foto), "--azimut", "200", "--tanteo")
        self.assertEqual(r.returncode, 1)
        self.assertIn("--sin-tomas no vuelve a renderizar", r.stderr)

        # Con ella, cada comparación es una ronda, y la mejora se mide contra la anterior de la misma toma.
        (carpeta / "perfil.png").unlink()
        figura(carpeta / "desde-referencia.png", cuna)
        for ronda in (1, 2, 3):
            salida = revisar()
            self.assertIn("Desde el ángulo de la foto («desde-referencia»)", salida)
            self.assertIn(f"ronda {ronda} de 6: parecido ", salida)
            self.assertEqual("desde la anterior" in salida, ronda > 1)
            self.assertIn("Criterio de 0.85 en desde-referencia: cumplido en el contorno (", salida)
            self.assertEqual("Dos rondas seguidas sin mejorar" in salida, ronda == 3)
        figura(carpeta / "desde-referencia.png", cuna, hueco=30)
        salida = revisar()
        self.assertIn("ronda 4 de 6: parecido 0.9", salida)
        self.assertIn("(-0.0", salida)
        self.assertIn("Esta ronda empeoró", salida)
        # Otra toma que se parece un poco más (menos de 0,05) no le quita el sitio a la de la cámara declarada…
        figura(carpeta / "perfil.png", [(200 - x, y) for x, y in cuna])
        figura(carpeta / "desde-referencia.png", cuna, hueco=14)
        salida = revisar()
        self.assertIn("Desde el ángulo de la foto («desde-referencia»)", salida)
        self.assertIn("ronda 5 de 6", salida)
        self.assertIn("(+0.0", salida)
        self.assertNotIn("empeoró", salida)
        self.assertNotIn("Tope de 6 rondas", salida)
        # … pero una que se parece mucho más, sí: el modelo está girado, y el criterio no se cumple aunque esa dé 1.
        figura(carpeta / "desde-referencia.png", caja)
        salida = revisar()
        self.assertIn("es «perfil» en espejo", salida)
        self.assertIn("ronda 6 de 6", salida)
        self.assertIn("el modelo está girado respecto a la foto", salida)
        self.assertIn("Criterio de 0.85 en desde-referencia: no cumplido (0.", salida)
        # Es la primera ronda con esa toma: no se compara con las de otra.
        self.assertNotIn("desde la anterior", salida)
        self.assertNotIn("empeoró", salida)
        self.assertIn("Tope de 6 rondas: no sigas retocando", salida)
        self.assertEqual([(x["ronda"], x["toma"], x["espejo"], x["mascara"]) for x in rondas()],
                         [*[(n, "desde-referencia", False, "alfa") for n in (1, 2, 3, 4, 5)], (6, "perfil", True, "alfa")])
        self.assertGreater(rondas()[0]["iou"], 0.95)

        # Rehacer el plan y validarlo empieza otra tanda: el tope no es de por vida. Y la cámara sale del plan.
        r = self.plan()
        self.assertEqual((r.returncode, r.stderr), (0, ""))
        self.assertIn("Rondas a cero", r.stdout)
        self.assertEqual(len(json.loads((carpeta / "rondas-anteriores.json").read_text(encoding="utf-8"))), 6)
        self.assertNotIn("Rondas a cero", self.plan().stdout)
        # Un tanteo compara y no apunta la ronda.
        salida = revisar("--tanteo")
        self.assertIn("tanteo, no cuenta como ronda: con la cámara a 90° y elevación 5°", salida)
        self.assertFalse(registro.exists())
        salida = revisar()
        self.assertIn("ronda 1 de 6", salida)
        self.assertNotIn("Tope de", salida)
        r = self.ejecutar("medir", str(foto))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("ancho/alto 1.14", r.stdout)
        self.assertIn("#788c5a", r.stdout)

    @unittest.skipUnless(importlib.util.find_spec("PIL"), "sin Pillow no se comparan imágenes")
    def test_comparar_afina_el_encaje_y_recorta_un_fondo_gris_con_sombra(self):
        from PIL import Image, ImageDraw

        spec = importlib.util.spec_from_file_location("comparar", Path(__file__).with_name("comparar.py"))
        comparar = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(comparar)
        # La misma figura con una cola de más: caja contra caja se descoloca todo; afinada, casi coincide.
        a = Image.new("L", (256, 256), 0)
        ImageDraw.Draw(a).ellipse((60, 90, 200, 170), fill=255)
        b = a.copy()
        ImageDraw.Draw(b).rectangle((200, 126, 240, 132), fill=255)
        # El parecido se corta, no se redondea: 0,849 no llega al criterio de 0,85 y no puede leerse «0.85».
        self.assertEqual([comparar.corta(v) for v in (0.849, 0.85, 0.57, 0.999, 1.0)], ["0.84", "0.85", "0.57", "0.99", "1.00"])
        encajadas = [comparar.encajada(m, 256) for m in (a, b)]
        self.assertLess(comparar.iou(*encajadas), 0.8)
        self.assertGreater(comparar.ajuste(*encajadas)[0], 0.93)
        # Una ilustración de estudio: fondo gris con degradado, sombra gris en el piso y un sujeto pardo.
        foto = Image.linear_gradient("L").resize((400, 300)).point(lambda v: 200 + v // 6).convert("RGB")
        lapiz = ImageDraw.Draw(foto)
        lapiz.ellipse((60, 230, 340, 270), fill=(120, 120, 120))
        lapiz.ellipse((100, 80, 300, 240), fill=(110, 90, 60))
        mascara = comparar.por_color(foto)
        self.assertTrue(comparar.creible(mascara))
        caja = mascara.point(lambda v: 255 if v > 127 else 0).getbbox()
        for hay, esperado in zip(caja, (100, 80, 300, 240)):
            self.assertLess(abs(hay - esperado), 8, caja)
        self.assertFalse(comparar.creible(Image.new("L", (400, 300), 255)))


def png(ancho: int, alto: int, pixel) -> bytes:
    """Un PNG RGBA sin dependencias: pixel(x, y) → (r, g, b, a)."""
    import struct
    import zlib

    filas = b"".join(b"\x00" + bytes(c for x in range(ancho) for c in pixel(x, y)) for y in range(alto))

    def trozo(tipo, datos):
        return struct.pack(">I", len(datos)) + tipo + datos + struct.pack(">I", zlib.crc32(tipo + datos) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 6, 0, 0, 0))
            + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b""))


def robot_bbmodel(con_textura: bool = True) -> dict:
    """Un .bbmodel de ejemplo hecho aquí: un robot cúbico con cabeza, cuerpo y un brazo que saluda, su textura de 32 px,
    un localizador (que no se importa) y una animación con un paso en Molang (que tampoco se lee)."""
    colores = [(64, 120, 200, 255), (240, 200, 80, 255), (30, 30, 40, 255), (0, 0, 0, 0)]
    fuente = "data:image/png;base64," + base64.b64encode(png(32, 32, lambda x, y: colores[3] if (x, y) == (31, 31) else colores[2] if 4 <= x <= 5 and 3 <= y <= 4 else colores[(x // 8 + y // 8) % 2])).decode()
    caras = lambda u: {c: {"uv": [u, 0, u + 8, 8], "texture": 0} for c in ("north", "south", "east", "west", "up", "down")}  # noqa: E731
    return {
        "meta": {"format_version": "4.10", "model_format": "free", "box_uv": False},
        "name": "robot", "resolution": {"width": 32, "height": 32},
        "elements": [
            {"name": "cuerpo", "type": "cube", "from": [-4, 0, -2], "to": [4, 10, 3], "origin": [0, 0, 0], "faces": caras(0), "uuid": "e-cuerpo"},
            {"name": "cabeza", "type": "cube", "from": [-4, 10, -4], "to": [4, 18, 4], "origin": [0, 10, 0], "faces": caras(8), "uuid": "e-cabeza"},
            {"name": "brazo", "type": "cube", "from": [4, 4, -1], "to": [6, 10, 1], "origin": [5, 9, 0], "rotation": [0, 0, 10], "box_uv": True, "uv_offset": [16, 8],
             "faces": {c: {"texture": 0} for c in ("north", "south", "east", "west", "up", "down")}, "uuid": "e-brazo"},
            {"name": "mano", "type": "locator", "position": [5, 4, 0], "uuid": "e-mano"},
        ],
        "outliner": [
            {"name": "cuerpo", "origin": [0, 0, 0], "rotation": [0, 0, 0], "uuid": "g-cuerpo", "children": [
                "e-cuerpo",
                {"name": "cabeza", "origin": [0, 10, 0], "uuid": "g-cabeza", "children": ["e-cabeza"]},
                {"name": "brazo", "origin": [5, 9, 0], "uuid": "g-brazo", "children": ["e-brazo", "e-mano"]},
            ]},
        ],
        "textures": [{"name": "robot.png", "id": "0", "uuid": "t-0", **({"source": fuente} if con_textura else {"path": "Z:/no/existe/robot.png"})}],
        "animations": [{"name": "saludar", "loop": "loop", "length": 1, "animators": {
            "g-brazo": {"name": "brazo", "type": "bone", "keyframes": [
                {"channel": "rotation", "time": 0, "interpolation": "catmullrom", "data_points": [{"x": 0, "y": 0, "z": 0}]},
                {"channel": "rotation", "time": 0.5, "interpolation": "catmullrom", "data_points": [{"x": "0", "y": "0", "z": "-150"}]},
                {"channel": "rotation", "time": 1, "interpolation": "catmullrom", "data_points": [{"x": 0, "y": 0, "z": 0}]}]},
            "g-cuerpo": {"name": "cuerpo", "type": "bone", "keyframes": [
                {"channel": "position", "time": 0, "data_points": [{"x": 0, "y": "math.sin(query.anim_time * 360)", "z": 0}]}]},
        }}],
    }


class Blockbench(unittest.TestCase):
    """«Importar» con un modelo de Blockbench: el .bbmodel (y el .gltf que exporta) entra a la biblioteca como un .glb, con
    su textura en píxeles nítidos, sus grupos y su animación, y lo que no se lee se dice claro."""

    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.raiz = Path(temporal.name)
        self.biblioteca = self.raiz / "skills" / "modelos-3d"
        scripts = self.biblioteca / "scripts"
        scripts.mkdir(parents=True)
        for f in ("modelos.py", "blockbench.py", "comparar.py"):
            (scripts / f).write_bytes(SCRIPT.with_name(f).read_bytes())
        self.script = scripts / "modelos.py"
        (self.biblioteca / "categorias.json").write_text('[{"nombre":"Objetos"},{"nombre":"Protagonistas"}]', encoding="utf-8")
        (self.biblioteca / "comun.tsx").write_text("// común de prueba\n", encoding="utf-8")
        (self.biblioteca / "formas.ts").write_text("// formas de prueba\n", encoding="utf-8")
        plantilla = self.raiz / "skills" / "video-explicativo" / "plantilla"
        plantilla.mkdir(parents=True)
        for f in ("package.json", "package-lock.json", "tsconfig.json", "remotion.config.ts"):
            (plantilla / f).write_text("{}", encoding="utf-8")

    def importar(self, archivo: Path, nombre: str):
        return subprocess.run(
            [sys.executable, "-B", "-X", "utf8", str(self.script), "importar", str(archivo), "--nombre", nombre,
             "--categoria", "Protagonistas", "--proyecto", str(self.raiz / "prueba"), "--sin-modulos"],
            cwd=self.raiz, capture_output=True, text=True, encoding="utf-8")

    def glb(self, id_: str) -> dict:
        datos = (self.biblioteca / "modelos" / id_ / "archivos" / "modelo.glb").read_bytes()
        self.assertEqual(datos[:4], b"glTF")
        largo = int.from_bytes(datos[12:16], "little")
        return json.loads(datos[20:20 + largo])

    def test_un_bbmodel_entra_con_su_textura_sus_grupos_y_su_animacion(self):
        archivo = self.raiz / "robot.bbmodel"
        archivo.write_text(json.dumps(robot_bbmodel()), encoding="utf-8")
        r = self.importar(archivo, "Robot cúbico")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("importado: robot-cubico", r.stdout)
        # Lo que se dejó fuera se dice: el localizador y el paso en Molang.
        self.assertIn("aviso: se dejó fuera 1 localizador", r.stdout)
        self.assertIn("aviso: la animación «saludar» usa fórmulas de Molang en cuerpo", r.stdout)
        self.assertTrue(archivo.exists(), "el .bbmodel del usuario no se toca")
        ficha = json.loads((self.biblioteca / "modelos" / "robot-cubico" / "modelo.json").read_text(encoding="utf-8"))
        self.assertEqual(ficha["origen"], "importado")
        self.assertEqual(ficha["actua"], "actua")
        self.assertIn("anima «saludar»", ficha["hace"])
        self.assertIn("blockbench", ficha["etiquetas"])
        g = self.glb("robot-cubico")
        # Píxeles nítidos y la textura dentro; el pixel transparente hace que el material recorte.
        self.assertEqual(g["samplers"][0]["magFilter"], 9728)
        self.assertEqual(len(g["images"]), 1)
        self.assertEqual(g["materials"][0].get("alphaMode"), "MASK")
        nombres = [n["name"] for n in g["nodes"]]
        for n in ("cuerpo", "cabeza", "brazo"):
            self.assertIn(n, nombres)
        self.assertNotIn("mano", nombres)
        # Seis caras de dos triángulos por cubo, cada una con su UV dentro de la textura.
        acc = g["accessors"][g["meshes"][0]["primitives"][0]["indices"]]
        self.assertEqual(acc["count"], 36)
        # El cuerpo mide 8 × 10 × 5 píxeles: 0,5 × 0,625 × 0,3125 m.
        pos = g["accessors"][g["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
        self.assertEqual([round(b - a, 4) for a, b in zip(pos["min"], pos["max"])], [0.5, 0.625, 0.3125])
        anim = g["animations"][0]
        self.assertEqual(anim["name"], "saludar")
        self.assertEqual({c["target"]["path"] for c in anim["channels"]}, {"rotation", "translation"})
        self.assertEqual(g["accessors"][anim["samplers"][0]["input"]]["max"], [1.0])
        # El componente sabe animarse desde un cuadro, o todo el video con `actua`, y su muestra se mueve.
        tsx = (self.biblioteca / "modelos" / "robot-cubico" / "robot-cubico.tsx").read_text(encoding="utf-8")
        self.assertIn("importado de Blockbench", tsx)
        self.assertIn('accion = "saludar", desde, actua = 0', tsx)
        self.assertIn('{"saludar": {"dura": 1.0, "bucle": true}}', tsx)
        self.assertIn("<RobotCubico actua={1} />", tsx)

    def test_un_gltf_de_blockbench_se_empaca_en_un_glb(self):
        textura = base64.b64encode(png(2, 2, lambda x, y: (255, 0, 0, 255))).decode()
        pos = base64.b64encode(bytes(4 * 9)).decode()
        gltf = {"asset": {"version": "2.0", "generator": "Blockbench 4.10 glTF exporter"}, "scene": 0, "scenes": [{"nodes": [0]}],
                "nodes": [{"mesh": 0}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "material": 0}]}],
                "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}], "textures": [{"source": 0}],
                "images": [{"uri": f"data:image/png;base64,{textura}"}],
                "buffers": [{"byteLength": 36, "uri": f"data:application/octet-stream;base64,{pos}"}],
                "bufferViews": [{"buffer": 0, "byteLength": 36}],
                "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [0, 0, 0]}]}
        archivo = self.raiz / "plano.gltf"
        archivo.write_text(json.dumps(gltf), encoding="utf-8")
        r = self.importar(archivo, "Plano")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        g = self.glb("plano")
        self.assertNotIn("uri", g["buffers"][0])
        self.assertEqual(g["images"][0]["mimeType"], "image/png")
        self.assertIn("blockbench", json.loads((self.biblioteca / "modelos" / "plano" / "modelo.json").read_text(encoding="utf-8"))["etiquetas"])

    def test_lo_que_no_se_lee_se_dice_claro_y_no_entra(self):
        sin = self.raiz / "sin-textura.bbmodel"
        sin.write_text(json.dumps(robot_bbmodel(con_textura=False)), encoding="utf-8")
        r = self.importar(sin, "Sin textura")
        self.assertEqual(r.returncode, 1)
        self.assertIn("La textura «robot.png» no viene dentro del archivo", r.stderr)
        otro = self.raiz / "otro.bbmodel"
        otro.write_text('{"hola": 1}', encoding="utf-8")
        r = self.importar(otro, "Otro")
        self.assertEqual(r.returncode, 1)
        self.assertIn("no es un .bbmodel de Blockbench", r.stderr)
        self.assertFalse((self.biblioteca / "modelos").exists() and any((self.biblioteca / "modelos").iterdir()))


if __name__ == "__main__":
    unittest.main()
