"""Delega en `video-base/scripts/fuente.py` (descarga, reintento <720p, enlaces duros y transcripción)."""

import os
import runpy
import sys
from pathlib import Path

BASE = (Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else Path(__file__).resolve().parents[2]) / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
runpy.run_path(str(BASE / "fuente.py"), run_name="__main__")
