"""Render the actual Qt interface for design review, without desktop control."""
import os
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from pathlib import Path
import sys
from PySide6.QtGui import QFont, QFontDatabase
from PySide6.QtWidgets import QApplication
from pcs.model import sample_document
from pcs.window import MainWindow

app = QApplication([])
for name in ("segoeui.ttf", "seguisb.ttf", "segoeuib.ttf", "seguisym.ttf"):
    path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / name
    if path.exists():
        QFontDatabase.addApplicationFont(str(path))
app.setStyle("Fusion")
app.setFont(QFont("Segoe UI", 10))
window = MainWindow()
window.install_document(sample_document(aspect_ratio="9:16"))
window.resize(1600, 1040)
window.seek(8)
window.show()
for _ in range(4):
    app.processEvents()
target = Path(sys.argv[1])
if not window.grab().save(str(target)):
    raise RuntimeError("Không lưu được ảnh giao diện.")
window.dirty = False
window.close()
