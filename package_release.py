"""Collect notices, sample project and redistributable ZIPs. No network access."""
from pathlib import Path
import argparse
import importlib.metadata
import shutil
import subprocess
import sys
import zipfile

import imageio_ffmpeg
from pcs import __version__


def package(output):
    root = Path(__file__).resolve().parent
    output = Path(output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    app = root / "dist" / __version__ / "Paper Cut Studio"
    if not (app / "Paper Cut Studio.exe").exists():
        raise RuntimeError("Build the Windows EXE first.")
    licenses = root / "THIRD_PARTY_LICENSES"
    licenses.mkdir(exist_ok=True)
    for package_name in ("PySide6-Essentials", "shiboken6", "imageio-ffmpeg"):
        distribution = importlib.metadata.distribution(package_name)
        for item in distribution.files or []:
            if "license" in str(item).lower() and ("dist-info" in str(item)):
                source = Path(distribution.locate_file(item))
                if source.is_file():
                    shutil.copy2(source, licenses / (package_name + "-" + source.name))
    python_license = Path(sys.base_prefix) / "LICENSE.txt"
    if python_license.exists():
        shutil.copy2(python_license, licenses / "Python-LICENSE.txt")
    result = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-L"], capture_output=True, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    (licenses / "FFmpeg-build-and-license.txt").write_text(result.stdout + result.stderr, encoding="utf-8")
    for name in ("README.md", "VERIFICATION.md"):
        shutil.copy2(root / name, app / name)
    shutil.copytree(licenses, app / "THIRD_PARTY_LICENSES", dirs_exist_ok=True)
    shutil.copytree(root / "samples", app / "samples", dirs_exist_ok=True)
    with zipfile.ZipFile(output / "PaperCutStudio-Windows.zip", "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in app.rglob("*"):
            if file.is_file():
                archive.write(file, Path("Paper Cut Studio") / file.relative_to(app))
    with zipfile.ZipFile(output / "PaperCutStudio-source.zip", "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in root.rglob("*"):
            if file.is_file() and not any(part in ("build", "dist", "__pycache__", ".venv", ".git") for part in file.relative_to(root).parts) and file.suffix not in (".pyc", ".spec"):
                archive.write(file, Path("Paper Cut Studio") / file.relative_to(root))
    shutil.copy2(root / "README.md", output / "PaperCutStudio-Huong-dan.md")
    shutil.copy2(root / "VERIFICATION.md", output / "PaperCutStudio-Kiem-tra.md")
    for file in sorted(output.glob("PaperCutStudio*")):
        print(file.name, file.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    package(parser.parse_args().output)
