import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
import wave

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from PySide6.QtCore import QPoint, QPointF, Qt, QEventLoop, QTimer
from PySide6.QtGui import QImage, QWheelEvent
from PySide6.QtWidgets import QApplication
import imageio_ffmpeg

from pcs.model import Document, image_layer, sample_document
from pcs.render import ExportCancelled, Renderer, export_mp4, layer_transform, probe_audio_duration
from pcs.window import MainWindow, ExportWorker
from pcs.widgets import Preview

APP = QApplication.instance() or QApplication([])


class StudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sample = sample_document()

    def test_sample_has_separate_transparent_animated_layers(self):
        self.assertEqual(len(self.sample.layers), 7)
        renderer = Renderer()
        for layer in self.sample.layers[1:]:
            image = renderer.image(layer)
            self.assertTrue(image.hasAlphaChannel())
            self.assertGreater(layer.period, 0)
        self.sample.validate()

    def test_project_roundtrip_embeds_images(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "Ngôi nhà giấy.pcut"
            self.sample.save(path)
            loaded = Document.load(path)
            self.assertEqual(self.sample.to_dict(), loaded.to_dict())

    def test_project_roundtrip_preserves_audio_reference(self):
        document = self.sample.clone()
        document.audio_source = "https://example.com/audio.mp3"
        document.audio_duration = 12.5
        document.audio_start = 1.5
        document.duration = 14
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "audio.pcut"
            document.save(path)
            self.assertEqual(Document.load(path).to_dict(), document.to_dict())

    def test_invalid_numbers_and_versions_rejected(self):
        document = self.sample.clone()
        document.layers[0].width = float("nan")
        with self.assertRaises(ValueError):
            document.validate()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.pcut"
            path.write_text(json.dumps({"format": "paper-cut-studio", "version": 99}), encoding="utf-8")
            with self.assertRaises(ValueError):
                Document.load(path)

    def test_frames_are_deterministic_and_motion_is_visible(self):
        renderer = Renderer()
        a = renderer.frame(self.sample, 0, 640)
        b = renderer.frame(self.sample, 8, 640)
        c = renderer.frame(self.sample, 0, 640)
        self.assertEqual(bytes(a.constBits()), bytes(c.constBits()))
        self.assertNotEqual(hashlib.sha256(a.constBits()).digest(), hashlib.sha256(b.constBits()).digest())

    def test_bottom_anchor_holds_during_sway(self):
        document = self.sample.clone()
        document.camera = "still"
        layer = document.layers[-1]
        layer.phase = 0
        pivot = QPointF(0, layer.height / 2)
        p0 = layer_transform(document, layer, 0).map(pivot)
        p1 = layer_transform(document, layer, layer.period / 4).map(pivot)
        self.assertAlmostEqual(p0.x(), p1.x())
        self.assertAlmostEqual(p0.y(), p1.y())

    def test_spin_motion_rotates_one_full_turn_per_period(self):
        image = QImage(100, 100, QImage.Format.Format_ARGB32)
        image.fill(Qt.GlobalColor.red)
        layer = image_layer("spin", image, 800, 450, 200, 200, motion="spin", period=4, anchor="center")
        document = Document(camera="still", layers=[layer])
        transform = layer_transform(document, layer, 1)
        self.assertAlmostEqual(transform.m11(), 0, places=5)
        self.assertAlmostEqual(transform.m12(), 1, places=5)
        document.validate()

    def test_inspector_spinboxes_are_read_only_until_clicked(self):
        window = MainWindow()
        self.assertTrue(window.amplitude.isReadOnly())
        self.assertTrue(window.period.isReadOnly())
        self.assertTrue(all(control.isReadOnly() for control in window.property_inputs.values()))
        toolbar_buttons = {button.accessibleName(): button for button in window.findChildren(type(window.undo_button)) if button.accessibleName()}
        self.assertFalse(toolbar_buttons["Mở dự án"].icon().isNull())
        self.assertFalse(toolbar_buttons["Lưu dự án"].icon().isNull())
        window.close()

    def test_inspector_wheel_does_not_change_locked_value(self):
        window = MainWindow()
        control = window.property_inputs["width"]
        before = control.value()
        event = QWheelEvent(
            QPointF(2, 2), QPointF(2, 2), QPoint(0, 120), QPoint(0, 120),
            Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier,
            Qt.ScrollPhase.ScrollUpdate, False,
        )
        control.wheelEvent(event)
        self.assertEqual(control.value(), before)
        window.close()

    def test_inspector_line_edit_wheel_does_not_change_locked_value(self):
        window = MainWindow()
        control = window.property_inputs["width"]
        before = control.value()
        event = QWheelEvent(
            QPointF(2, 2), QPointF(2, 2), QPoint(0, 120), QPoint(0, 120),
            Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier,
            Qt.ScrollPhase.ScrollUpdate, False,
        )
        control.lineEdit().event(event)
        self.assertEqual(control.value(), before)
        window.close()

    def test_effects_are_persisted_and_rendered(self):
        document = self.sample.clone()
        layer = document.layers[-1]
        layer.brightness = 35
        layer.flicker = "breath"
        layer.flicker_intensity = 18
        layer.flicker_speed = .6
        layer.glow_enabled = True
        layer.glow_color = "#ffd76a"
        layer.glow_radius = 30
        layer.glow_strength = .7
        layer.appearance = "soft"
        layer.appearance_duration = 1.5
        document.validate()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "effects.pcut"
            document.save(path)
            self.assertEqual(Document.load(path).to_dict(), document.to_dict())
        renderer = Renderer()
        frame_plain = renderer.frame(self.sample, 8, 320)
        frame_effect = renderer.frame(document, 8, 320)
        self.assertNotEqual(hashlib.sha256(bytes(frame_plain.constBits())).digest(), hashlib.sha256(bytes(frame_effect.constBits())).digest())

    def test_effects_tab_and_preset_are_available(self):
        window = MainWindow()
        self.assertEqual(window.layer_tabs.tabText(3), "Hiệu ứng")
        self.assertTrue(all(control.isReadOnly() for control in window.effect_numeric_inputs.values()))
        window.effect_preset_combo.setCurrentIndex(window.effect_preset_combo.findData("angel"))
        window.apply_effect_preset()
        self.assertTrue(window.selected_layer().glow_enabled)
        self.assertEqual(window.selected_layer().flicker, "breath")
        window.dirty = False
        window.close()

    def test_edited_layer_size_is_committed_and_persisted(self):
        window = MainWindow()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "size.pcut"
            control = window.property_inputs["width"]
            control.setReadOnly(False)
            control.setValue(777)
            window.path = str(path)
            self.assertTrue(window.save_project())
            loaded = Document.load(path)
            self.assertEqual(loaded.layers[-1].width, 777)
        window.close()

    def test_preview_audio_source_is_loaded_for_playback(self):
        window = MainWindow()
        with tempfile.TemporaryDirectory() as directory:
            audio = Path(directory) / "preview.wav"
            with wave.open(str(audio), "wb") as stream:
                stream.setnchannels(1)
                stream.setsampwidth(2)
                stream.setframerate(8000)
                stream.writeframes(b"\x00\x00" * 4000)
            window.document.audio_source = str(audio)
            window.document.audio_duration = .5
            window.document.duration = .5
            for layer in window.document.layers:
                layer.end = .5
            window.refresh_all()
            window.toggle_play()
            self.assertTrue(window.playing)
            self.assertTrue(window.audio_player.source().isLocalFile())
            window.stop_play()
        window.close()

    def test_hit_testing_uses_alpha_and_z_order(self):
        image = QImage(100, 100, QImage.Format.Format_ARGB32)
        image.fill(Qt.GlobalColor.red)
        layer = image_layer("test", image, 800, 450, 200, 200)
        document = Document(camera="still", layers=[layer])
        renderer = Renderer()
        self.assertEqual(renderer.hit_test(document, 0, QPointF(800, 450)), layer.id)
        self.assertIsNone(renderer.hit_test(document, 0, QPointF(100, 100)))
        layer.visible = False
        self.assertIsNone(renderer.hit_test(document, 0, QPointF(800, 450)))

    def test_export_decodes_at_requested_dimensions_fps_and_duration(self):
        document = self.sample.clone()
        document.duration = 1.25
        document.fps = 24
        document.output_width = 640
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "video có dấu.mp4"
            export_mp4(document, path)
            self.assertGreater(path.stat().st_size, 5000)
            reader = imageio_ffmpeg.read_frames(str(path), pix_fmt="rgb24")
            metadata = next(reader)
            frames = list(reader)
            self.assertEqual(metadata["size"], (640, 360))
            self.assertAlmostEqual(metadata["fps"], 24)
            self.assertEqual(len(frames), 30)
            self.assertAlmostEqual(metadata["duration"], 1.25, places=1)
            self.assertNotEqual(frames[0], frames[-1])

    def test_cancel_preserves_existing_file_and_cleans_partial(self):
        document = self.sample.clone()
        document.output_width = 640
        cancel = threading.Event()
        cancel.set()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "existing.mp4"
            path.write_bytes(b"existing user content")
            with self.assertRaises(ExportCancelled):
                export_mp4(document, path, cancel=cancel)
            self.assertEqual(path.read_bytes(), b"existing user content")
            self.assertEqual(list(Path(directory).iterdir()), [path])

    def test_gui_edit_undo_redo_reorder_duration_and_import(self):
        window = MainWindow()
        self.assertFalse(window.dirty)
        identifier = window.selected_id
        window.set_layer_value("amplitude", 4.5)
        self.assertEqual(window.selected_layer().amplitude, 4.5)
        window.undo()
        self.assertEqual(window.selected_layer().amplitude, 2)
        window.redo()
        self.assertEqual(window.selected_layer().amplitude, 4.5)
        window.duplicate_layer()
        self.assertEqual(len(window.document.layers), 8)
        window.delete_layer()
        self.assertEqual(len(window.document.layers), 7)
        window.duration_spin.setValue(45)
        window.change_duration()
        self.assertTrue(all(layer.end == 45 for layer in window.document.layers))
        window.document.validate()
        window.select_layer(identifier)
        window.move_layer(-1)
        self.assertEqual(window.document.layers[-2].id, identifier)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "ảnh riêng.png"
            image = QImage(80, 100, QImage.Format.Format_ARGB32)
            image.fill(Qt.GlobalColor.green)
            image.save(str(path))
            window.import_images([str(path)])
            self.assertEqual(len(window.document.layers), 8)
            self.assertEqual(window.selected_layer().name, "ảnh riêng")
            window.document.validate()
        window.dirty = False
        window.close()

    def test_background_worker_completes_and_reports_progress(self):
        document = self.sample.clone()
        document.duration = 1
        document.output_width = 640
        document.fps = 24
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "threaded.mp4"
            worker = ExportWorker(document, str(path))
            loop = QEventLoop()
            result = []
            progress = []
            worker.progress.connect(lambda current, total: progress.append((current, total)))
            worker.succeeded.connect(lambda target: result.append(target))
            worker.failed.connect(lambda message: result.append("ERROR: " + message))
            worker.finished.connect(loop.quit)
            QTimer.singleShot(20000, loop.quit)
            worker.start()
            loop.exec()
            worker.wait(20000)
            APP.processEvents()
            self.assertEqual(result, [str(path)])
            self.assertEqual(progress[-1], (24, 24))
            self.assertTrue(path.exists())

    def test_cancellation_after_rendering_starts_preserves_target(self):
        document = self.sample.clone()
        document.output_width = 640
        cancel = threading.Event()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "existing.mp4"
            path.write_bytes(b"original")
            def progress(current, total):
                cancel.set()
            with self.assertRaises(ExportCancelled):
                export_mp4(document, path, progress, cancel)
            self.assertEqual(path.read_bytes(), b"original")
            self.assertEqual(len(list(Path(directory).iterdir())), 1)

    def test_portrait_resolutions_frame_and_project_roundtrip(self):
        document = sample_document(aspect_ratio="9:16")
        self.assertEqual(document.canvas_size, (900, 1600))
        self.assertEqual(document.output_size, (1080, 1920))
        renderer = Renderer()
        for width, height in document.resolutions:
            frame = renderer.frame(document, 8, width)
            self.assertEqual((frame.width(), frame.height()), (width, height))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cảnh dọc.pcut"
            document.save(path)
            self.assertEqual(Document.load(path).to_dict(), document.to_dict())

    def test_portrait_video_decodes_exact_size_and_frame_count(self):
        document = sample_document(aspect_ratio="9:16")
        document.output_width = 360
        document.duration = 1.25
        document.fps = 24
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dọc.mp4"
            export_mp4(document, path)
            reader = imageio_ffmpeg.read_frames(str(path))
            metadata = next(reader)
            frames = list(reader)
            self.assertEqual(metadata["size"], (360, 640))
            self.assertEqual(metadata["fps"], 24)
            self.assertEqual(len(frames), 30)
            self.assertNotEqual(frames[0], frames[-1])

    def test_audio_export_uses_audio_duration_and_muxes_audio(self):
        document = self.sample.clone()
        document.output_width = 640
        document.fps = 24
        with tempfile.TemporaryDirectory() as directory:
            audio = Path(directory) / "voice.wav"
            with wave.open(str(audio), "wb") as stream:
                stream.setnchannels(1)
                stream.setsampwidth(2)
                stream.setframerate(8000)
                stream.writeframes(b"\x00\x00" * 10000)
            duration = probe_audio_duration(audio)
            self.assertAlmostEqual(duration, 1.25, places=2)
            document.audio_source = str(audio)
            document.audio_duration = duration
            document.audio_start = .5
            document.duration = document.audio_start + duration
            for layer in document.layers:
                layer.end = document.duration
            output = Path(directory) / "with-audio.mp4"
            export_mp4(document, output)
            reader = imageio_ffmpeg.read_frames(str(output), pix_fmt="rgb24")
            metadata = next(reader)
            list(reader)
            self.assertEqual(metadata["size"], (640, 360))
            self.assertAlmostEqual(metadata["duration"], 1.75, places=1)
            probe = subprocess.run(
                [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-i", str(output)],
                capture_output=True, text=True, errors="replace",
            )
            self.assertIn("Audio:", probe.stderr)

    def test_aspect_change_preserves_motion_image_proportions_and_extra_layers(self):
        document = self.sample.clone()
        leaf = document.layers[-1]
        leaf.amplitude = 5.5
        leaf.period = 7.3
        leaf.x += 30
        original = document.clone()
        document.change_aspect_ratio("9:16")
        document.validate()
        self.assertEqual(document.output_size, (1080, 1920))
        self.assertEqual(leaf.amplitude, 5.5)
        self.assertEqual(leaf.period, 7.3)
        self.assertAlmostEqual(leaf.width / leaf.height, original.layers[-1].width / original.layers[-1].height)
        document.change_aspect_ratio("16:9")
        for actual, expected in zip(document.layers, original.layers):
            for key in ("x", "y", "width", "height", "amplitude", "period"):
                self.assertAlmostEqual(getattr(actual, key), getattr(expected, key))
            self.assertEqual(actual.image, expected.image)
        image = QImage(40, 80, QImage.Format.Format_ARGB32)
        image.fill(Qt.GlobalColor.red)
        added = image_layer("PNG riêng", image, 800, 450, 40, 80)
        document.layers.append(added)
        document.change_aspect_ratio("9:16")
        self.assertEqual((added.x, added.y, added.width, added.height), (450, 800, 40, 80))

    def test_legacy_project_without_aspect_stays_landscape(self):
        raw = self.sample.to_dict()
        raw["version"] = 1
        raw.pop("aspect_ratio")
        for layer in raw["layers"]:
            layer.pop("template_slot")
            layer.pop("fit")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "old.pcut"
            path.write_text(json.dumps(raw), encoding="utf-8")
            loaded = Document.load(path)
            self.assertEqual(loaded.output_size, (1920, 1080))
            self.assertEqual(loaded.layers[0].template_slot, "background")
            loaded.change_aspect_ratio("9:16")
            self.assertEqual(loaded.output_size, (1080, 1920))

    def test_portrait_stage_and_pointer_coordinates_match(self):
        preview = Preview()
        preview.document = sample_document(aspect_ratio="9:16")
        preview.resize(800, 600)
        rect = preview.stage()
        self.assertAlmostEqual(rect.width() / rect.height(), 9 / 16)
        center = preview.scene_point(rect.center())
        self.assertAlmostEqual(center.x(), 450)
        self.assertAlmostEqual(center.y(), 800)
        top = preview.scene_point(rect.topLeft())
        self.assertAlmostEqual(top.x(), 0)
        self.assertAlmostEqual(top.y(), 0)
        preview.close()

    def test_gui_ratio_resolution_import_and_undo(self):
        window = MainWindow()
        window.aspect_combo.setCurrentIndex(window.aspect_combo.findData("9:16"))
        self.assertEqual(window.document.output_size, (1080, 1920))
        self.assertEqual(window.resolution_combo.currentText(), "1080 × 1920")
        self.assertEqual(window.preview.document.aspect_ratio, "9:16")
        window.resolution_combo.setCurrentIndex(window.resolution_combo.findData(720))
        self.assertEqual(window.document.output_size, (720, 1280))
        window.undo()
        self.assertEqual(window.document.output_size, (1080, 1920))
        window.undo()
        self.assertEqual(window.document.output_size, (1920, 1080))
        window.redo()
        self.assertEqual(window.document.aspect_ratio, "9:16")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "new.png"
            image = QImage(80, 100, QImage.Format.Format_ARGB32)
            image.fill(Qt.GlobalColor.green)
            image.save(str(path))
            window.import_images([str(path)])
            self.assertEqual((window.selected_layer().x, window.selected_layer().y), (450, 800))
        window.dirty = False
        window.close()

    def test_cover_cropping_does_not_stretch_source(self):
        document = sample_document(aspect_ratio="9:16")
        renderer = Renderer()
        layer = document.layers[0]
        source = renderer.source_rect(layer, renderer.image(layer))
        self.assertAlmostEqual(source.width() / source.height(), layer.width / layer.height)


if __name__ == "__main__":
    unittest.main()
