"""Contrato público: modelos sin iconos no requieren Phosphor; pedir un icono sí. Los de la comunidad llegan de La Fábrica."""
import base64
import http.server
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
        (self.biblioteca / "categorias.json").write_text('[{"nombre":"Objetos"}]', encoding="utf-8")
        (self.biblioteca / "comun.tsx").write_text("// común de prueba\n", encoding="utf-8")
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
        Un La Fábrica de mentira con esos modelos de la comunidad instalados: {id: (ficha, {ruta: texto})}. `dentro`: los que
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
        # Sin La Fábrica, no hay comunidad: solo la biblioteca.
        r = self.ejecutar("usar", "caja-ana")
        self.assertEqual(r.returncode, 1)
        self.assertIn("No hay «caja-ana» en la biblioteca", r.stderr)

    def test_usar_sin_iconos(self):
        archivos = self.modelo / "archivos"
        archivos.mkdir()
        (archivos / "geometria.bin").write_bytes(b"geometria de prueba")
        r = self.ejecutar("usar", "pieza")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, SALIDA, ""))
        for nombre in ("pieza.tsx", "comun.tsx"):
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


if __name__ == "__main__":
    unittest.main()
