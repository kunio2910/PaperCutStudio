"""Run Paper Cut Studio, or render a project from the command line."""
import argparse
import os
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description="Paper Cut Studio for Windows")
    parser.add_argument("project", nargs="?", help="Dự án .pcut cần mở")
    parser.add_argument("--render", metavar="MP4", help="Xuất MP4 không mở giao diện")
    parser.add_argument("--duration", type=float, help="Độ dài video, 0.1–3600 giây")
    parser.add_argument("--width", type=int, choices=[360, 640, 720, 1080, 1280, 1920])
    parser.add_argument("--aspect", choices=["16:9", "9:16"], help="Tỉ lệ khung ngang hoặc dọc")
    parser.add_argument("--fps", type=int, choices=[24, 25, 30, 60])
    parser.add_argument("--frame", metavar="PNG", help="Xuất một khung hình để kiểm tra")
    parser.add_argument("--time", type=float, default=0)
    args = parser.parse_args()
    if args.render or args.frame:
        os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    from PySide6.QtWidgets import QApplication
    from PySide6.QtGui import QFont
    from pcs.model import Document, sample_document
    from pcs.render import Renderer, export_mp4
    app = QApplication(sys.argv[:1])
    app.setApplicationName("Paper Cut Studio")
    app.setOrganizationName("Paper Cut Studio")
    app.setStyle("Fusion")
    app.setFont(QFont("Segoe UI", 10))
    if args.render or args.frame:
        document = Document.load(args.project) if args.project else sample_document()
        if args.aspect:
            document.change_aspect_ratio(args.aspect)
        if args.duration is not None:
            previous = document.duration
            document.duration = args.duration
            for layer in document.layers:
                if layer.end == previous:
                    layer.end = args.duration
        if args.width:
            document.output_width = args.width
        if args.fps:
            document.fps = args.fps
        document.validate()
        if args.frame:
            if not Renderer().frame(document, args.time, document.output_width).save(args.frame):
                raise RuntimeError("Không lưu được khung hình.")
        if args.render:
            export_mp4(document, args.render)
        return 0
    from pcs.window import MainWindow
    window = MainWindow()
    if args.project:
        try:
            window.install_document(Document.load(args.project), args.project)
        except Exception as exc:
            from PySide6.QtWidgets import QMessageBox
            QMessageBox.warning(window, "Không mở được dự án", str(exc))
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
