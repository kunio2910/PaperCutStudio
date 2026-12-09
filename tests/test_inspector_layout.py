import os
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
import unittest
from PySide6.QtCore import QPoint, QPointF, Qt
from PySide6.QtGui import QWheelEvent
from PySide6.QtWidgets import QApplication, QScrollArea, QWidget
from pcs.window import MainWindow

APP = QApplication.instance() or QApplication([])


class InspectorLayoutTests(unittest.TestCase):
    def setUp(self):
        self.window = MainWindow()
        self.window.show()
        APP.processEvents()

    def tearDown(self):
        self.window.refresh_inspector()
        self.window.dirty = False
        self.window.close()

    def settle(self):
        for _ in range(4):
            APP.processEvents()

    def wheel(self, target, delta=-120):
        QApplication.sendEvent(target, QWheelEvent(
            QPointF(2, 2), QPointF(2, 2), QPoint(), QPoint(0, delta),
            Qt.MouseButton.NoButton, Qt.KeyboardModifier.NoModifier,
            Qt.ScrollPhase.ScrollUpdate, False))
        self.settle()

    def test_all_tabs_fit_narrow_and_wide_panel(self):
        w = self.window
        self.assertEqual([w.layer_tabs.tabText(i) for i in range(4)],
                         ["Chuyển động", "Thuộc tính", "Camera", "Hiệu ứng"])
        self.assertTrue(w.camera_tab.isAncestorOf(w.zoom_spin))
        self.assertTrue(w.camera_tab.isAncestorOf(w.audio_source_input))
        for group in w.effect_groups.values():
            group.toggle.setChecked(True)
        for window_size, panel_width in (((1080, 700), 300), ((1920, 1080), 420)):
            w.resize(*window_size)
            w.inspector.setFixedWidth(panel_width)
            for index in range(4):
                w.layer_tabs.setCurrentIndex(index)
                self.settle()
                page = w.layer_tabs.widget(index)
                scroll = page if isinstance(page, QScrollArea) else w.effects_scroll
                self.assertEqual(scroll.horizontalScrollBar().maximum(), 0)
                self.assertLessEqual(scroll.widget().width(), scroll.viewport().width())
                for control in scroll.widget().findChildren(QWidget):
                    if control.isVisible() and control.width() > 0:
                        x = control.mapTo(scroll.widget(), QPoint()).x()
                        self.assertGreaterEqual(x, 0)
                        self.assertLessEqual(x + control.width(), scroll.widget().width())

    def test_wheel_uses_effects_scroll_without_editing_or_moving_camera(self):
        w = self.window
        for group in w.effect_groups.values():
            group.toggle.setChecked(True)
        w.layer_tabs.setCurrentIndex(3)
        self.settle()
        bar = w.effects_scroll.verticalScrollBar()
        self.assertGreater(bar.maximum(), 0)
        camera_position = w.camera_tab.verticalScrollBar().value()
        for target in (w.brightness, w.brightness.lineEdit(), w.flicker_combo,
                       w.effect_preset_combo, w.effects_scroll.viewport(),
                       w.effect_groups["Tia sáng"].header):
            bar.setValue(100)
            old = w.document.to_dict()
            preset_index = w.effect_preset_combo.currentIndex()
            self.wheel(target)
            self.assertGreater(bar.value(), 100)
            self.assertEqual(w.document.to_dict(), old)
            self.assertEqual(w.effect_preset_combo.currentIndex(), preset_index)
            self.assertEqual(w.camera_tab.verticalScrollBar().value(), camera_position)
        bar.setValue(bar.maximum())
        self.wheel(w.brightness)
        self.assertEqual(bar.value(), bar.maximum())
        self.assertEqual(w.camera_tab.verticalScrollBar().value(), camera_position)

    def test_descent_preset_in_list_and_camera_enabled_without_layer(self):
        w = self.window
        index = w.effect_preset_combo.findData("descent")
        self.assertGreater(index, 0)
        w.effect_preset_combo.setCurrentIndex(index)
        w.apply_effect_preset()
        self.assertEqual(w.selected_layer().motion, "curve")
        self.assertEqual(w.document.camera, "pan_down")
        w.undo()
        self.assertEqual(w.selected_layer().motion, "sway")
        w.document.layers = []
        w.selected_id = None
        w.refresh_all()
        self.assertTrue(w.layer_tabs.isTabEnabled(2))
        self.assertTrue(w.zoom_spin.isEnabled())
        self.assertFalse(w.layer_tabs.isTabEnabled(3))


if __name__ == "__main__":
    unittest.main()
