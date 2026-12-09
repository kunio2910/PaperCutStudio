import json
import os
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from pathlib import Path
import tempfile
import unittest
from PySide6.QtCore import QPoint, Qt
from PySide6.QtGui import QImage
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QApplication
from pcs.model import Document, image_layer
from pcs.widgets import LAYER_LOCK_ROLE
from pcs.window import MainWindow

APP = QApplication.instance() or QApplication([])


class LayerControlTests(unittest.TestCase):
    def setUp(self):
        self.window = MainWindow()
        image = QImage(64, 64, QImage.Format.Format_ARGB32)
        image.fill(Qt.GlobalColor.red)
        document = Document(camera="still", layers=[
            image_layer("Nền", image, 800, 450, 800, 450),
            image_layer("Nhân vật", image, 800, 450, 200, 200),
        ])
        self.window.install_document(document)
        self.window.show()
        self.settle()

    def tearDown(self):
        self.window.refresh_inspector()
        self.window.dirty = False
        self.window.close()

    def settle(self):
        for _ in range(4):
            APP.processEvents()

    def apply_preset(self, key):
        w = self.window
        w.effect_preset_combo.setCurrentIndex(w.effect_preset_combo.findData(key))
        w.apply_effect_preset()

    def test_lock_icon_click_blocks_canvas_and_xy_but_allows_other_edits(self):
        w = self.window
        identifier = w.selected_id
        item = w.layers_list.item(0)
        point = w.layer_lock_delegate.lock_rect(w.layers_list.visualItemRect(item)).center()
        self.assertFalse(w.selected_layer().position_locked)
        QTest.mouseClick(w.layers_list.viewport(), Qt.MouseButton.LeftButton, pos=point)
        self.assertTrue(w.selected_layer().position_locked)
        self.assertTrue(item.data(LAYER_LOCK_ROLE))
        self.assertFalse(w.property_inputs["x"].isEnabled())
        self.assertFalse(w.property_inputs["y"].isEnabled())
        self.assertTrue(w.property_inputs["width"].isEnabled())
        before = (w.selected_layer().x, w.selected_layer().y)
        undo_count = len(w.undo_stack)
        center = w.preview.stage().center().toPoint()
        QTest.mousePress(w.preview, Qt.MouseButton.LeftButton, pos=center)
        QTest.mouseMove(w.preview, center + QPoint(30, 20))
        QTest.mouseRelease(w.preview, Qt.MouseButton.LeftButton, pos=center + QPoint(30, 20))
        self.assertEqual(w.selected_id, identifier)
        self.assertFalse(w.preview.dragging)
        self.assertEqual(len(w.undo_stack), undo_count)
        w.drag_layer(identifier, 30, 20)
        w.set_layer_value("x", 999)
        w.set_layer_value("y", 999)
        self.assertEqual((w.selected_layer().x, w.selected_layer().y), before)
        w.set_layer_value("width", 250)
        self.assertEqual(w.selected_layer().width, 250)
        w.toggle_layer_lock()
        self.assertFalse(w.selected_layer().position_locked)
        w.drag_layer(identifier, 30, 20)
        self.assertEqual((w.selected_layer().x, w.selected_layer().y), (before[0]+30, before[1]+20))

    def test_lock_undo_redo_and_validation(self):
        w = self.window
        w.toggle_layer_lock()
        w.undo()
        self.assertFalse(w.selected_layer().position_locked)
        w.redo()
        self.assertTrue(w.selected_layer().position_locked)
        self.assertTrue(w.layers_list.item(0).data(LAYER_LOCK_ROLE))
        w.document.validate()
        w.selected_layer().position_locked = "yes"
        with self.assertRaises(ValueError):
            w.document.validate()
        w.selected_layer().position_locked = True

    def test_each_preset_survives_layer_switch_and_unchanged_edits(self):
        w = self.window
        selected, other = w.document.layers[-1].id, w.document.layers[0].id
        for preset in ("angel", "candle", "moon", "sweep", "soft", "descent"):
            self.apply_preset(preset)
            w.select_layer(other)
            self.assertEqual(w.effect_preset_combo.currentData(), "custom")
            w.select_layer(selected)
            self.assertEqual(w.effect_preset_combo.currentData(), preset)
            w.flicker_speed.setReadOnly(False)
            w.commit_inspector_edits()
            self.assertEqual(w.selected_layer().effect_preset, preset)
            self.assertEqual(w.effect_preset_combo.currentData(), preset)

    def test_manual_effect_edit_and_undo_restore_preset(self):
        w = self.window
        self.apply_preset("angel")
        w.set_layer_value("x", 810)
        self.assertEqual(w.selected_layer().effect_preset, "angel")
        w.set_layer_value("brightness", 25)
        self.assertEqual(w.effect_preset_combo.currentData(), "custom")
        w.undo()
        self.assertEqual(w.effect_preset_combo.currentData(), "angel")
        self.apply_preset("descent")
        w.slide_amplitude(100)
        self.assertEqual(w.effect_preset_combo.currentData(), "custom")
        w.undo()
        self.assertEqual(w.effect_preset_combo.currentData(), "descent")

    def test_project_roundtrip_and_old_project_defaults(self):
        w = self.window
        self.apply_preset("candle")
        w.toggle_layer_lock()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/"layer-state.pcut"
            w.path = str(path)
            self.assertTrue(w.save_project())
            loaded = Document.load(path)
            w.install_document(loaded, str(path))
            self.assertTrue(w.selected_layer().position_locked)
            self.assertEqual(w.effect_preset_combo.currentData(), "candle")
            raw = loaded.to_dict()
            for layer in raw["layers"]:
                layer.pop("effect_preset")
                layer.pop("position_locked")
            path.write_text(json.dumps(raw), encoding="utf-8")
            old = Document.load(path)
            self.assertTrue(all(not layer.position_locked and layer.effect_preset == "custom" for layer in old.layers))

    def test_timeline_toggle_restores_size_and_keeps_playback_state(self):
        w = self.window
        w.seek(2)
        original = w.workspace_splitter.sizes()
        height = w.preview.height()
        history_count = len(w.undo_stack)
        QTest.mouseClick(w.timeline_toggle_button, Qt.MouseButton.LeftButton)
        self.settle()
        self.assertTrue(w.timeline_panel.isHidden())
        self.assertIn("Hiện", w.timeline_toggle_button.text())
        self.assertGreater(w.preview.height(), height)
        self.assertEqual(w.current_time, 2)
        QTest.mouseClick(w.timeline_toggle_button, Qt.MouseButton.LeftButton)
        self.settle()
        self.assertFalse(w.timeline_panel.isHidden())
        restored = w.workspace_splitter.sizes()
        self.assertLessEqual(abs(original[1]-restored[1]), 2)
        self.assertEqual(w.current_time, 2)
        self.assertEqual(len(w.undo_stack), history_count)

    def test_motion_reset_button_restores_motion_defaults(self):
        w = self.window
        layer = w.selected_layer()
        original_position = (layer.x, layer.y)
        layer.motion = "curve"
        layer.amplitude = 88
        layer.period = 12
        layer.phase = 37
        layer.loop = False
        layer.anchor = "center"
        layer.path_x = 700
        layer.path_y = 500
        layer.path_bend = -90
        layer.exit_x = -450
        layer.exit_y = 180
        layer.hold_time = 9
        layer.depth = 0.9
        layer.effect_preset = "angel"
        w.refresh_inspector()
        QTest.mouseClick(w.reset_motion_button, Qt.MouseButton.LeftButton)
        self.assertEqual(layer.motion, "still")
        self.assertEqual((layer.amplitude, layer.period, layer.phase), (2.0, 4.0, 0.0))
        self.assertTrue(layer.loop)
        self.assertEqual(layer.anchor, "bottom")
        self.assertEqual((layer.path_x, layer.path_y, layer.path_bend), (-300.0, -200.0, 120.0))
        self.assertEqual((layer.exit_x, layer.exit_y, layer.hold_time, layer.depth), (300.0, 0.0, 2.0, 0.5))
        self.assertEqual((layer.x, layer.y), original_position)
        self.assertEqual(layer.effect_preset, "custom")

    def test_arrow_keys_nudge_selected_layer_but_not_locked(self):
        w = self.window
        layer = w.selected_layer()
        before = (layer.x, layer.y)
        w.preview.setFocus()
        QTest.keyClick(w.preview, Qt.Key.Key_Right)
        QTest.keyClick(w.preview, Qt.Key.Key_Down)
        self.assertEqual((layer.x, layer.y), (before[0] + 5, before[1] + 5))
        w.toggle_layer_lock()
        locked = (layer.x, layer.y)
        QTest.keyClick(w.preview, Qt.Key.Key_Left)
        QTest.keyClick(w.preview, Qt.Key.Key_Up)
        self.assertEqual((layer.x, layer.y), locked)

    def test_preview_click_outside_deselects_and_aspect_vertical_input_is_ignored(self):
        w = self.window
        self.assertTrue(w.selected_id)
        QTest.mouseClick(w.preview, Qt.MouseButton.LeftButton, pos=QPoint(1, 1))
        self.assertEqual(w.selected_id, "")
        w.aspect_combo.setCurrentIndex(0)
        QTest.keyClick(w.aspect_combo, Qt.Key.Key_Down)
        self.assertEqual(w.aspect_combo.currentIndex(), 0)
        self.assertLessEqual(w.layer_lock_delegate.lock_rect(w.layers_list.visualItemRect(w.layers_list.item(0))).width(), 20)


if __name__ == "__main__":
    unittest.main()
