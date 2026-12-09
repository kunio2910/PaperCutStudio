"""Reproducible folder build with bundled Qt, FFmpeg and sample assets."""
from pathlib import Path
import subprocess
import sys
from pcs import __version__

root = Path(__file__).resolve().parent
subprocess.run([
    sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--windowed", "--onedir",
    "--name", "Paper Cut Studio", "--add-data", f"{root / 'assets'};assets",
    "--collect-all", "imageio_ffmpeg", "--exclude-module", "PySide6.QtQml",
    "--exclude-module", "PySide6.QtQuick", "--exclude-module", "PySide6.QtNetwork",
    "--distpath", str(root / "dist" / __version__), "--workpath", str(root / "build"), str(root / "main.py"),
], cwd=root, check=True)
