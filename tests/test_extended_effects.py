import os
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
import tempfile
from pathlib import Path
import unittest
from PySide6.QtCore import QPoint, QPointF, Qt
from PySide6.QtGui import QImage, QWheelEvent
from PySide6.QtWidgets import QApplication
from PySide6.QtTest import QTest
from pcs.model import Document, image_layer
from pcs.render import Renderer, layer_transform, export_mp4
import imageio_ffmpeg
from pcs.window import MainWindow

APP = QApplication.instance() or QApplication([])


class ExtendedTests(unittest.TestCase):
    def document(self):
        image = QImage(80, 80, QImage.Format.Format_ARGB32)
        image.fill(Qt.GlobalColor.red)
        return Document(camera="still", layers=[image_layer("Gabriel", image, 800, 450, 400, 400)])

    def test_all_new_effects_render_and_persist(self):
        doc = self.document()
        layer = doc.layers[0]
        layer.rays, layer.particles, layer.fog, layer.color_shift = 60, 50, 40, 35
        layer.shadow, layer.shadow_blur = True, 20
        layer.appearance, layer.appearance_duration = "radial", 2
        doc.validate()
        renderer = Renderer()
        a = renderer.frame(doc, .3, 320)
        b = renderer.frame(doc, 3, 320)
        self.assertNotEqual(bytes(a.constBits()), bytes(b.constBits()))
        repeated = renderer.frame(doc, 3, 320)
        self.assertEqual(bytes(b.constBits()), bytes(repeated.constBits()))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/"effects.pcut"
            doc.save(path)
            self.assertEqual(doc.to_dict(), Document.load(path).to_dict())

    def test_new_paths_reach_destination_and_wings_are_mirrored(self):
        doc = self.document()
        layer = doc.layers[0]
        for motion in ("curve", "enter_exit", "parallax", "wing_left", "wing_right"):
            layer.motion = motion
            doc.validate()
            a = layer_transform(doc, layer, 0)
            b = layer_transform(doc, layer, layer.period/4)
            self.assertNotEqual(a, b)
        layer.motion, layer.loop = "curve", False
        self.assertEqual(layer_transform(doc, layer, layer.period).map(QPointF(0,0)), QPointF(800,450))
        for camera in ("pan_left", "pan_right", "pan_up", "pan_down"):
            doc.camera = camera
            doc.validate()
            self.assertNotEqual(layer_transform(doc, layer, 0), layer_transform(doc, layer, 10))

    def test_extended_effects_export_mp4(self):
        doc = self.document()
        doc.duration, doc.output_width, doc.fps = .5, 640, 24
        layer = doc.layers[0]
        layer.motion, layer.rays, layer.particles, layer.fog = "curve", 40, 20, 30
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/"extended.mp4"
            export_mp4(doc, path)
            reader = imageio_ffmpeg.read_frames(str(path))
            metadata = next(reader)
            frames = list(reader)
            self.assertEqual(metadata["size"], (640,360))
            self.assertEqual(len(frames),12)
            self.assertNotEqual(frames[0], frames[-1])

    def test_wheel_dispatch_does_not_edit_even_after_click(self):
        window = MainWindow()
        window.show()
        APP.processEvents()
        try:
            for group in window.effect_groups.values():
                group.toggle.setChecked(True)
            for tab in range(4):
                window.layer_tabs.setCurrentIndex(tab)
                APP.processEvents()
                controls = [window.amplitude, window.period] if tab == 0 else list(window.property_inputs.values()) if tab == 1 else [window.zoom_spin, window.duration_spin, window.audio_start_spin] if tab == 2 else list(window.effect_numeric_inputs.values())
                for control in controls:
                    before = control.value()
                    for target in (control, control.lineEdit()):
                        for delta in (-120, 120):
                            event = QWheelEvent(QPointF(2,2), QPointF(2,2), QPoint(), QPoint(0,delta), Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier, Qt.ScrollPhase.ScrollUpdate, False)
                            QApplication.sendEvent(target,event)
                            self.assertEqual(before,control.value())
                    QTest.mouseClick(control.lineEdit(), Qt.MouseButton.LeftButton)
                    event = QWheelEvent(QPointF(2,2), QPointF(2,2), QPoint(), QPoint(0,120), Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier, Qt.ScrollPhase.ScrollUpdate, False)
                    QApplication.sendEvent(control,event)
                    self.assertEqual(before,control.value())
            for control in (window.motion_combo, window.camera_combo, window.amplitude_slider):
                before = control.currentIndex() if hasattr(control, "currentIndex") else control.value()
                event = QWheelEvent(QPointF(2,2), QPointF(2,2), QPoint(), QPoint(0,-120), Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier, Qt.ScrollPhase.ScrollUpdate, False)
                QApplication.sendEvent(control,event)
                after = control.currentIndex() if hasattr(control, "currentIndex") else control.value()
                self.assertEqual(before,after)
            window.apply_descent_scene()
            window.document.validate()
            self.assertEqual(window.selected_layer().motion,"curve")
            window.reset_effects()
            self.assertEqual(window.selected_layer().particles,0)
        finally:
            window.refresh_inspector()
            window.dirty = False
            window.close()


if __name__ == "__main__":
    unittest.main()
