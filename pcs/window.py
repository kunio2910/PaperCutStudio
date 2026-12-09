from __future__ import annotations

import copy
import os
from pathlib import Path
import threading
import time
import uuid
from urllib.parse import urlparse

from PySide6.QtCore import QObject, QEvent, QSignalBlocker, QSize, Qt, QThread, QTimer, QUrl, Signal
from PySide6.QtGui import QAction, QColor, QDesktopServices, QFont, QIcon, QKeySequence, QPixmap, QShortcut
from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer
from PySide6.QtWidgets import (
    QAbstractItemView, QApplication, QCheckBox, QComboBox, QDialog, QDoubleSpinBox,
    QFileDialog, QFormLayout, QFrame, QHBoxLayout, QLabel, QLineEdit, QListWidget,
    QListWidgetItem, QMainWindow, QMessageBox, QProgressBar, QPushButton,
    QInputDialog, QScrollArea, QScrollBar, QSizePolicy, QSlider, QSpinBox, QSplitter, QStyle, QTabWidget, QToolButton, QVBoxLayout, QWidget,
)

from . import __version__
from .model import MAX_DURATION, MIN_DURATION, Document, Layer, WIDTH, HEIGHT, image_layer, read_image, resource_path, sample_document
from .render import ExportCancelled, export_mp4, materialize_audio_source, probe_audio_duration
from .widgets import LAYER_LOCK_ROLE, LayerLockDelegate, Preview, Timeline


STYLE = """
QWidget { font-family: 'Segoe UI'; font-size: 13px; color: #30372d; }
QMainWindow, QDialog { background: #f8f5ee; }
QMenuBar, QMenu { background: #f8f5ee; padding: 3px; }
QMenu::item:selected { background: #e3e8d2; }
QLabel#heading { font-size: 17px; font-weight: 600; }
QLabel#muted { color: #7d806f; font-size: 12px; }
QFrame#panel { background: #fbf8f2; border: 1px solid #ddd7cb; border-radius: 9px; }
QPushButton { background: #fffdf8; border: 1px solid #d7d1c5; border-radius: 6px; padding: 7px 12px; }
QPushButton:hover { background: #eeeedd; border-color: #9ea47f; }
QPushButton:pressed { background: #dde4cb; }
QPushButton:disabled { color: #aaa99f; background: #eeece6; }
QPushButton#primary { background: #bd5b39; color: #ffffff; border-color: #bd5b39; font-weight: 600; padding: 9px 20px; }
QPushButton#primary:hover { background: #a94e30; }
QPushButton#play { background: #738a4d; color: white; border: none; border-radius: 19px; font-size: 17px; }
QPushButton#outline { color: #5e773d; border: 1px solid #8c9c6c; font-weight: 600; }
QLineEdit, QSpinBox, QDoubleSpinBox, QComboBox { background: #fffdf8; border: 1px solid #d8d1c4; border-radius: 5px; padding: 5px; min-height: 19px; selection-background-color: #82985e; }
QLineEdit:focus, QSpinBox:focus, QDoubleSpinBox:focus, QComboBox:focus { border: 1px solid #82985e; }
QLineEdit#project { background: transparent; border: none; font-size: 18px; font-weight: 600; }
QListWidget { background: #fbf8f2; border: none; outline: none; }
QListWidget::item { padding: 8px 4px; border-radius: 5px; border-bottom: 1px solid #e8e1d5; }
QListWidget::item:selected { background: #dce3c7; color: #30372d; }
QListWidget::item:hover { background: #ecefdf; }
QTabWidget::pane { border: none; background: #fbf8f2; }
QTabBar::tab { background: #f7f4ed; border-bottom: 2px solid transparent; padding: 9px 15px; }
QTabBar::tab:selected { background: #e0e6ce; border-bottom: 2px solid #728847; font-weight: 600; }
QSlider::groove:horizontal { background: #d9d4c7; height: 4px; border-radius: 2px; }
QSlider::sub-page:horizontal { background: #82985e; border-radius: 2px; }
QSlider::handle:horizontal { background: #7a9054; border: 2px solid #fffdf7; width: 13px; height: 13px; margin: -6px 0; border-radius: 8px; }
QCheckBox { spacing: 8px; padding: 3px 0; }
QCheckBox::indicator { width: 17px; height: 17px; border: 1px solid #aeb695; border-radius: 4px; background: #fffdf8; }
QCheckBox::indicator:checked { background: #7b9155; border: 2px solid #a0b078; }
QScrollArea { background: #fbf8f2; border: none; }
QScrollBar:vertical { width: 8px; background: #f8f5ee; }
QScrollBar::handle:vertical { background: #d1d5c0; border-radius: 4px; min-height: 25px; }
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical { height: 0; }
QSplitter::handle { background: #ded9cd; width: 1px; height: 1px; }
QStatusBar { background: #f6f2e9; border-top: 1px solid #ded7ca; }
QProgressBar { border: 1px solid #d4d6c6; border-radius: 5px; background: #eaece1; min-height: 20px; text-align: center; }
QProgressBar::chunk { background: #839a5b; border-radius: 4px; }
"""


def heading(text):
    label = QLabel(text)
    label.setObjectName("heading")
    return label


def button(text, callback, name="", tooltip=""):
    control = QPushButton(text)
    if name:
        control.setObjectName(name)
    control.clicked.connect(callback)
    if tooltip:
        control.setToolTip(tooltip)
    return control


class ClickToEditDoubleSpinBox(QDoubleSpinBox):
    """Keep inspector values read-only until the user clicks the field."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setReadOnly(True)
        self.lineEdit().installEventFilter(self)

    def eventFilter(self, watched, event):
        if watched is self.lineEdit():
            if event.type() == QEvent.Type.Wheel and self.isReadOnly():
                event.ignore()
                return True
            if event.type() == QEvent.Type.MouseButtonPress:
                self.setReadOnly(False)
        return super().eventFilter(watched, event)

    def mousePressEvent(self, event):
        self.setReadOnly(False)
        super().mousePressEvent(event)

    def wheelEvent(self, event):
        event.ignore()

    def stepBy(self, steps):
        if self.isReadOnly():
            return
        super().stepBy(steps)

    def focusOutEvent(self, event):
        self.setReadOnly(True)
        super().focusOutEvent(event)


class AspectRatioComboBox(QComboBox):
    """Do not let incidental wheel/vertical-arrow input change the canvas ratio."""

    def wheelEvent(self, event):
        event.ignore()

    def keyPressEvent(self, event):
        if event.key() in (Qt.Key.Key_Up, Qt.Key.Key_Down):
            event.ignore()
            return
        super().keyPressEvent(event)


def panel(title):
    frame = QFrame()
    frame.setObjectName("panel")
    layout = QVBoxLayout(frame)
    layout.setContentsMargins(12, 11, 12, 12)
    layout.setSpacing(9)
    layout.addWidget(heading(title))
    return frame, layout


class InspectorWheelGuard(QObject):
    """Route wheel to the nearest tab scroll area, including over inputs."""

    def __init__(self, scroll):
        super().__init__(scroll)
        self.scroll = scroll

    def eventFilter(self, watched, event):
        if event.type() == QEvent.Type.Wheel and isinstance(watched, QWidget) and self.scroll.isAncestorOf(watched):
            if isinstance(watched, QScrollBar) or watched.window() is not self.scroll.window():
                return False
            current = watched
            target = None
            while current is not None:
                if isinstance(current, QScrollArea):
                    target = current
                    break
                current = current.parentWidget()
            if target is None:
                tabs = self.scroll.findChild(QTabWidget)
                page = tabs.currentWidget() if tabs else None
                target = page if isinstance(page, QScrollArea) else page.findChild(QScrollArea) if page else None
            if target is not None:
                bar = target.verticalScrollBar()
                delta = event.pixelDelta().y() or event.angleDelta().y() / 120 * 48
                bar.setValue(bar.value() - round(delta))
                event.accept()
                return True
        return super().eventFilter(watched, event)


def inspector_form(parent=None):
    form = QFormLayout(parent)
    form.setRowWrapPolicy(QFormLayout.RowWrapPolicy.WrapAllRows)
    form.setFieldGrowthPolicy(QFormLayout.FieldGrowthPolicy.AllNonFixedFieldsGrow)
    form.setContentsMargins(8, 8, 8, 8)
    form.setVerticalSpacing(6)
    return form


def inspector_page(content):
    scroll = QScrollArea()
    scroll.setWidgetResizable(True)
    scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
    scroll.setMinimumWidth(0)
    scroll.setWidget(content)
    return scroll


class EffectGroup(QWidget):
    """Compact expandable section; labels sit above fields at any width."""

    def __init__(self, title):
        super().__init__()
        self.title = title
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        self.toggle = QToolButton()
        self.toggle.setCheckable(True)
        self.toggle.setMinimumWidth(0)
        self.toggle.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Minimum)
        header_layout = QHBoxLayout(self.toggle)
        header_layout.setContentsMargins(8, 8, 8, 8)
        self.header = QLabel("▸ " + title)
        self.header.setWordWrap(True)
        self.header.setMinimumWidth(0)
        self.header.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        header_layout.addWidget(self.header)
        self.toggle.setAccessibleName(title)
        self.toggle.setStyleSheet("QToolButton { text-align: left; padding: 9px 4px; background: #e8ecd9; border: none; border-radius: 5px; font-weight: 600; }")
        layout.addWidget(self.toggle)
        self.body = QWidget()
        self.form = inspector_form(self.body)
        layout.addWidget(self.body)
        self.body.hide()
        self.toggle.toggled.connect(self.set_expanded)

    def set_expanded(self, expanded):
        self.body.setVisible(expanded)
        self.header.setText(("▾ " if expanded else "▸ ") + self.title)


class ExportWorker(QThread):
    progress = Signal(int, int)
    succeeded = Signal(str)
    failed = Signal(str)
    cancelled = Signal()

    def __init__(self, document, path, parent=None):
        super().__init__(parent)
        self.document = document.clone()
        self.path = path
        self.cancel_event = threading.Event()

    def run(self):
        try:
            export_mp4(self.document, self.path, self.progress.emit, self.cancel_event)
        except ExportCancelled:
            self.cancelled.emit()
        except Exception as exc:
            self.failed.emit(str(exc))
        else:
            self.succeeded.emit(self.path)


class ExportDialog(QDialog):
    def __init__(self, worker, parent):
        super().__init__(parent)
        self.worker = worker
        self.setWindowTitle("Xuất MP4")
        self.setMinimumWidth(460)
        self.setModal(True)
        layout = QVBoxLayout(self)
        layout.setSpacing(16)
        layout.addWidget(heading("Đang tạo video giấy của bạn…"))
        self.label = QLabel("Chuẩn bị kết xuất từng khung hình")
        layout.addWidget(self.label)
        self.bar = QProgressBar()
        layout.addWidget(self.bar)
        hint = QLabel("Video được xử lý trên máy. Bạn có thể hủy trong lúc xuất.")
        hint.setWordWrap(True)
        hint.setObjectName("muted")
        layout.addWidget(hint)
        self.cancel_button = button("Hủy xuất", self.cancel)
        layout.addWidget(self.cancel_button)
        self.started = time.monotonic()
        worker.progress.connect(self.on_progress)

    def on_progress(self, current, total):
        self.bar.setValue(round(current / total * 100))
        elapsed = time.monotonic() - self.started
        left = max(0, elapsed / max(current, 1) * (total - current))
        self.label.setText(f"Khung hình {current:,} / {total:,} · còn khoảng {left:.0f} giây")

    def cancel(self):
        self.worker.cancel_event.set()
        self.cancel_button.setEnabled(False)
        self.label.setText("Đang hủy và dọn tệp đang xuất…")

    def reject(self):
        if self.worker.isRunning():
            self.cancel()
        else:
            super().reject()


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.document = sample_document()
        self.selected_id = self.document.layers[-1].id
        self.path = None
        self.dirty = False
        self.undo_stack = []
        self.redo_stack = []
        self.syncing = False
        self.playing = False
        self.current_time = 0.0
        self.worker = None
        self.export_dialog = None
        self.last_export_result = None
        self.audio_output = QAudioOutput(self)
        self.audio_output.setVolume(1.0)
        self.audio_player = QMediaPlayer(self)
        self.audio_player.setAudioOutput(self.audio_output)
        self.audio_player.errorOccurred.connect(self.audio_error)
        self.audio_player_source = ""
        self.audio_preview_temp = ""
        self.audio_preview_active = False
        self.resize(1460, 920)
        self.setMinimumSize(1080, 700)
        self.setAcceptDrops(True)
        self.setWindowTitle("Paper Cut Studio")
        self.setWindowIcon(self.style().standardIcon(QStyle.StandardPixmap.SP_FileDialogDetailedView))
        self.setStyleSheet(STYLE)
        self.build_menu()
        self.build_ui()
        self.timer = QTimer(self)
        self.timer.setInterval(33)
        self.timer.timeout.connect(self.tick)
        self.timer.start()
        self.last_tick = time.monotonic()
        self.refresh_all()
        self.statusBar().showMessage("Sẵn sàng · kéo lớp trên cảnh để di chuyển · Space để phát/dừng")

    def build_menu(self):
        file_menu = self.menuBar().addMenu("Tệp")
        edit_menu = self.menuBar().addMenu("Chỉnh sửa")
        help_menu = self.menuBar().addMenu("Trợ giúp")
        def action(menu, title, callback, shortcut=None):
            act = QAction(title, self)
            if shortcut:
                act.setShortcut(shortcut)
            act.triggered.connect(callback)
            menu.addAction(act)
            return act
        action(file_menu, "Cảnh mẫu chuyển động", lambda: self.new_document(True), "Ctrl+N")
        action(file_menu, "Cảnh trống", lambda: self.new_document(False))
        action(file_menu, "Mở dự án…", self.open_project, "Ctrl+O")
        action(file_menu, "Lưu dự án", self.save_project, "Ctrl+S")
        action(file_menu, "Lưu thành…", lambda: self.save_project(True), "Ctrl+Shift+S")
        action(file_menu, "Thêm ảnh…", self.import_images, "Ctrl+I")
        action(file_menu, "Xuất MP4…", self.export_video, "Ctrl+E")
        self.undo_action = action(edit_menu, "Hoàn tác", self.undo, "Ctrl+Z")
        self.redo_action = action(edit_menu, "Làm lại", self.redo, "Ctrl+Y")
        action(edit_menu, "Nhân đôi lớp", self.duplicate_layer, "Ctrl+D")
        action(edit_menu, "Xóa lớp", self.delete_layer)
        self.lock_layer_action = action(edit_menu, "Khóa vị trí lớp", self.toggle_layer_lock, "Ctrl+L")
        self.lock_layer_action.setCheckable(True)
        action(help_menu, "Hướng dẫn nhanh", self.show_help, "F1")
        action(help_menu, "Về Paper Cut Studio", lambda: QMessageBox.information(self, "Paper Cut Studio", f"Paper Cut Studio {__version__}\nTrình dựng hoạt hình giấy chạy trên máy Windows.\nQt for Python · FFmpeg\nKhông cần tài khoản hoặc kết nối mạng để sử dụng."))
        self.play_shortcut = QShortcut(QKeySequence("Space"), self)
        self.play_shortcut.activated.connect(self.toggle_play)

    def build_ui(self):
        root = QWidget()
        self.setCentralWidget(root)
        layout = QVBoxLayout(root)
        layout.setContentsMargins(8, 3, 8, 4)
        layout.setSpacing(7)
        toolbar = QHBoxLayout()
        toolbar.setSpacing(10)
        self.title_input = QLineEdit(self.document.title)
        self.title_input.setObjectName("project")
        self.title_input.setMaximumWidth(370)
        self.title_input.setToolTip("Tên dự án")
        self.title_input.editingFinished.connect(self.change_title)
        toolbar.addWidget(self.title_input)
        self.undo_button = button("↶", self.undo, tooltip="Hoàn tác · Ctrl+Z")
        self.redo_button = button("↷", self.redo, tooltip="Làm lại · Ctrl+Y")
        for control in (self.undo_button, self.redo_button):
            control.setFixedWidth(42)
            toolbar.addWidget(control)
        toolbar.addStretch()
        open_button = button("", self.open_project, tooltip="Mở dự án · Ctrl+O")
        open_button.setIcon(self.style().standardIcon(QStyle.StandardPixmap.SP_DirOpenIcon))
        open_button.setIconSize(QSize(20, 20))
        open_button.setFixedSize(40, 36)
        open_button.setAccessibleName("Mở dự án")
        toolbar.addWidget(open_button)
        save_button = button("", self.save_project, tooltip="Lưu dự án · Ctrl+S")
        save_button.setIcon(self.style().standardIcon(QStyle.StandardPixmap.SP_DialogSaveButton))
        save_button.setIconSize(QSize(20, 20))
        save_button.setFixedSize(40, 36)
        save_button.setAccessibleName("Lưu dự án")
        toolbar.addWidget(save_button)
        self.timeline_toggle_button = button("Ẩn dòng thời gian", self.toggle_timeline)
        self.timeline_toggle_button.setToolTip("Ẩn hoặc hiện panel dòng thời gian")
        toolbar.addWidget(self.timeline_toggle_button)
        toolbar.addWidget(button("Xuất MP4", self.export_video, "primary"))
        layout.addLayout(toolbar)
        vertical = QSplitter(Qt.Orientation.Vertical)
        self.workspace_splitter = vertical
        self.timeline_split_sizes = None
        middle = QSplitter(Qt.Orientation.Horizontal)
        middle.setChildrenCollapsible(False)
        self.left_tabs = QTabWidget()
        self.left_tabs.setMinimumWidth(210)
        self.left_tabs.setMaximumWidth(340)
        layers_page = QWidget()
        layers_layout = QVBoxLayout(layers_page)
        layers_layout.setContentsMargins(8, 8, 8, 8)
        layers_layout.addWidget(button("＋  Thêm ảnh PNG", self.import_images, "outline"))
        self.layers_list = QListWidget()
        self.layer_lock_delegate = LayerLockDelegate(self.layers_list)
        self.layer_lock_delegate.lock_clicked.connect(self.toggle_layer_lock)
        self.layers_list.setItemDelegate(self.layer_lock_delegate)
        self.layers_list.setIconSize(QSize(44, 34))
        self.layers_list.setSelectionMode(QAbstractItemView.SelectionMode.SingleSelection)
        self.layers_list.setDragDropMode(QAbstractItemView.DragDropMode.InternalMove)
        self.layers_list.setDefaultDropAction(Qt.DropAction.MoveAction)
        self.layers_list.currentItemChanged.connect(self.layer_selected)
        self.layers_list.itemChanged.connect(self.layer_edited)
        self.layers_list.model().rowsMoved.connect(self.reorder_layers)
        layers_layout.addWidget(self.layers_list, 1)
        row = QHBoxLayout()
        row.addWidget(button("↑", lambda: self.move_layer(1), tooltip="Đưa lớp lên trước"))
        row.addWidget(button("↓", lambda: self.move_layer(-1), tooltip="Đưa lớp ra sau"))
        row.addWidget(button("Nhân đôi", self.duplicate_layer))
        row.addWidget(button("Xóa", self.delete_layer))
        layers_layout.addLayout(row)
        hint = QLabel("Kéo để đổi thứ tự · bấm đúp để đổi tên\nBỏ dấu chọn để ẩn lớp")
        hint.setObjectName("muted")
        hint.setWordWrap(True)
        layers_layout.addWidget(hint)
        self.left_tabs.addTab(layers_page, "Các lớp")
        library = QWidget()
        library_layout = QVBoxLayout(library)
        thumb = QLabel()
        thumb.setPixmap(QPixmap(str(resource_path("original.png"))).scaled(245, 145, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
        thumb.setAlignment(Qt.AlignmentFlag.AlignCenter)
        library_layout.addWidget(thumb)
        library_layout.addWidget(heading("Ngôi nhà trong gió"))
        note = QLabel("Cảnh mẫu từ ảnh giấy đã duyệt. Mây, cây và hoa có các lớp chuyển động riêng.")
        note.setWordWrap(True)
        note.setObjectName("muted")
        library_layout.addWidget(note)
        library_layout.addWidget(button("Dùng cảnh chuyển động", lambda: self.new_document(True), "outline"))
        library_layout.addWidget(button("Cảnh mẫu dọc 9:16", lambda: self.new_document(True, "9:16"), "outline"))
        library_layout.addWidget(button("Dùng ảnh gốc tĩnh", self.new_original))
        library_layout.addWidget(button("Tạo cảnh trống", lambda: self.new_document(False)))
        library_layout.addStretch()
        library_layout.addWidget(button("Hướng dẫn nhanh", self.show_help))
        self.left_tabs.addTab(library, "Thư viện")
        middle.addWidget(self.left_tabs)
        center = QWidget()
        center_layout = QVBoxLayout(center)
        center_layout.setContentsMargins(8, 7, 8, 4)
        center_header = QHBoxLayout()
        center_header.addWidget(heading("Xem trước"))
        center_header.addStretch()
        self.aspect_combo = AspectRatioComboBox()
        self.aspect_combo.addItem("16:9 · Ngang", "16:9")
        self.aspect_combo.addItem("9:16 · Dọc", "9:16")
        self.aspect_combo.setToolTip("Đổi tỉ lệ khung hình. Các lớp giữ đúng tỉ lệ ảnh.")
        self.aspect_combo.currentIndexChanged.connect(lambda: self.change_aspect_ratio(self.aspect_combo.currentData()))
        center_header.addWidget(self.aspect_combo)
        self.preview_size_label = QLabel("1920 × 1080 · Vừa khung")
        center_header.addWidget(self.preview_size_label)
        center_layout.addLayout(center_header)
        self.preview = Preview()
        self.preview.selected.connect(self.select_layer)
        self.preview.drag_started.connect(self.begin_drag)
        self.preview.moved.connect(self.drag_layer)
        center_layout.addWidget(self.preview, 1)
        transport = QHBoxLayout()
        transport.addStretch()
        transport.addWidget(button("|◀", lambda: self.seek(0), tooltip="Về đầu"))
        self.play_button = button("▶", self.toggle_play, "play")
        self.play_button.setFixedSize(40, 40)
        transport.addWidget(self.play_button)
        self.time_label = QLabel()
        self.time_label.setMinimumWidth(122)
        transport.addWidget(self.time_label)
        self.loop_preview = QCheckBox("Lặp xem trước")
        self.loop_preview.setChecked(True)
        transport.addWidget(self.loop_preview)
        transport.addStretch()
        center_layout.addLayout(transport)
        middle.addWidget(center)
        self.inspector = self.build_inspector()
        middle.addWidget(self.inspector)
        middle.setSizes([255, 870, 285])
        middle.setStretchFactor(1, 1)
        vertical.addWidget(middle)
        timeline_panel = QWidget()
        self.timeline_panel = timeline_panel
        tl = QVBoxLayout(timeline_panel)
        tl.setContentsMargins(3, 3, 3, 0)
        tr = QHBoxLayout()
        tr.addWidget(heading("Dòng thời gian"))
        tr.addStretch()
        timeline_hint = QLabel("Bấm hoặc kéo để tua · cuộn để xem các lớp")
        timeline_hint.setObjectName("muted")
        tr.addWidget(timeline_hint)
        tl.addLayout(tr)
        self.timeline = Timeline()
        self.timeline.seek.connect(self.seek)
        self.timeline.selected.connect(self.select_layer)
        tl.addWidget(self.timeline)
        vertical.addWidget(timeline_panel)
        vertical.setSizes([640, 215])
        vertical.setStretchFactor(0, 1)
        layout.addWidget(vertical, 1)

    def toggle_timeline(self):
        if not self.timeline_panel.isHidden():
            self.timeline_split_sizes = self.workspace_splitter.sizes()
            self.timeline_panel.hide()
            self.timeline_toggle_button.setText("Hiện dòng thời gian")
        else:
            self.timeline_panel.show()
            if self.timeline_split_sizes:
                self.workspace_splitter.setSizes(self.timeline_split_sizes)
            self.timeline_toggle_button.setText("Ẩn dòng thời gian")

    def build_inspector(self):
        content = QWidget()
        content.setMinimumWidth(300)
        content.setMaximumWidth(420)
        layout = QVBoxLayout(content)
        layout.setContentsMargins(10, 8, 10, 8)
        self.selection_label = heading("Hoa tiền cảnh")
        self.selection_label.setWordWrap(True)
        layout.addWidget(self.selection_label)
        self.layer_tabs = QTabWidget()
        self.layer_tabs.setObjectName("inspectorTabs")
        self.layer_tabs.tabBar().setStyleSheet("QTabBar::tab { font-size: 11px; padding: 9px 3px; }")
        self.layer_tabs.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Expanding)
        self.layer_tabs.tabBar().setExpanding(True)
        self.layer_tabs.tabBar().setElideMode(Qt.TextElideMode.ElideNone)
        motion_page = QWidget()
        motion_layout = QVBoxLayout(motion_page)
        motion_layout.setContentsMargins(1, 12, 1, 8)
        motion_layout.setAlignment(Qt.AlignmentFlag.AlignTop)
        motion_layout.addWidget(QLabel("Kiểu chuyển động"))
        self.motion_combo = QComboBox()
        for label, value in (("Đứng yên", "still"), ("Đung đưa", "sway"), ("Trôi ngang", "drift"), ("Nhấp nhô", "float"), ("Bật lên", "pop"), ("Xoay vòng", "spin"), ("Bay đường cong", "curve"), ("Vào – dừng – ra", "enter_exit"), ("Parallax", "parallax"), ("Vỗ cánh trái", "wing_left"), ("Vỗ cánh phải", "wing_right")):
            self.motion_combo.addItem(label, value)
        self.motion_combo.currentIndexChanged.connect(self.change_motion)
        motion_layout.addWidget(self.motion_combo)
        form = inspector_form()
        form.setHorizontalSpacing(10)
        self.amplitude = ClickToEditDoubleSpinBox()
        self.amplitude.setRange(0, 500)
        self.amplitude.setDecimals(1)
        self.amplitude.setSingleStep(.5)
        self.amplitude.editingFinished.connect(lambda: self.set_layer_value("amplitude", self.amplitude.value()))
        form.addRow("Biên độ", self.amplitude)
        self.amplitude_slider = QSlider(Qt.Orientation.Horizontal)
        self.amplitude_slider.setRange(0, 150)
        self.amplitude_slider.sliderPressed.connect(self.checkpoint)
        self.amplitude_slider.valueChanged.connect(self.slide_amplitude)
        form.addRow("", self.amplitude_slider)
        self.period = ClickToEditDoubleSpinBox()
        self.period.setRange(.2, 600)
        self.period.setSuffix(" giây")
        self.period.setSingleStep(.5)
        self.period.editingFinished.connect(lambda: self.set_layer_value("period", self.period.value()))
        form.addRow("Chu kỳ", self.period)
        self.anchor = QComboBox()
        for label, value in (("Gốc", "bottom"), ("Giữa", "center"), ("Đỉnh", "top")):
            self.anchor.addItem(label, value)
        self.anchor.currentIndexChanged.connect(lambda: self.set_layer_value("anchor", self.anchor.currentData()))
        form.addRow("Tâm xoay", self.anchor)
        motion_layout.addLayout(form)
        self.repeat = QCheckBox("Lặp chuyển động")
        self.repeat.toggled.connect(lambda checked: self.set_layer_value("loop", checked))
        motion_layout.addWidget(self.repeat)
        self.reset_motion_button = button("Đặt lại chuyển động", self.reset_motion, tooltip="Đưa các thông số chuyển động của lớp về mặc định")
        self.reset_motion_button.setMinimumWidth(0)
        self.reset_motion_button.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)
        motion_layout.addWidget(self.reset_motion_button)
        self.layer_tabs.addTab(inspector_page(motion_page), "Chuyển động")
        properties = QWidget()
        props = inspector_form(properties)
        props.setContentsMargins(1, 12, 1, 8)
        self.property_inputs = {}
        for key, label, low, high, suffix in (("x", "Vị trí X", -3200, 4800, ""), ("y", "Vị trí Y", -3200, 4800, ""), ("width", "Chiều rộng", 1, 6400, ""), ("height", "Chiều cao", 1, 6400, ""), ("rotation", "Góc xoay", -360, 360, "°"), ("opacity", "Độ hiện", 0, 100, "%"), ("start", "Bắt đầu", 0, MAX_DURATION, " s"), ("end", "Kết thúc", 0, MAX_DURATION, " s")):
            spin = ClickToEditDoubleSpinBox()
            spin.setRange(low, high)
            spin.setDecimals(1)
            spin.setSuffix(suffix)
            spin.editingFinished.connect(lambda k=key, s=spin: self.set_layer_value(k, s.value() / 100 if k == "opacity" else s.value()))
            self.property_inputs[key] = spin
            props.addRow(label, spin)
        self.shadow = QCheckBox("Bóng giấy nhẹ")
        self.shadow.toggled.connect(lambda value: self.set_layer_value("shadow", value))
        props.addRow(self.shadow)
        self.extra_inputs = {}
        for key, label, lo, hi, step in (
            ("path_x", "Điểm đầu ΔX", -6400, 6400, 10), ("path_y", "Điểm đầu ΔY", -6400, 6400, 10),
            ("path_bend", "Độ cong", -3200, 3200, 10), ("exit_x", "Điểm ra ΔX", -6400, 6400, 10), ("exit_y", "Điểm ra ΔY", -6400, 6400, 10),
            ("hold_time", "Dừng tại chỗ (s)", 0, MAX_DURATION, .5), ("depth", "Chiều sâu parallax", 0, 1, .1)):
            control = ClickToEditDoubleSpinBox()
            control.setRange(lo, hi)
            control.setSingleStep(step)
            control.editingFinished.connect(lambda k=key, c=control: self.set_layer_value(k, c.value()))
            self.extra_inputs[key] = control
            props.addRow(label, control)
        self.layer_tabs.addTab(inspector_page(properties), "Thuộc tính")
        camera_page = QWidget()
        camera_page_layout = QVBoxLayout(camera_page)
        camera_page_layout.setContentsMargins(0, 10, 0, 8)
        self.camera_tab = inspector_page(camera_page)
        self.layer_tabs.addTab(self.camera_tab, "Camera")
        effect_page = QWidget()
        effect_page_layout = QVBoxLayout(effect_page)
        effect_page_layout.setContentsMargins(0, 10, 0, 0)
        effect_page_layout.setSpacing(7)
        effect_page_layout.addWidget(QLabel("Preset"))
        effects = QWidget()
        effect_layout = QVBoxLayout(effects)
        effect_layout.setContentsMargins(1, 12, 1, 8)
        effect_layout.setAlignment(Qt.AlignmentFlag.AlignTop)
        preset_row = QHBoxLayout()
        self.effect_preset_combo = QComboBox()
        self.effect_preset_combo.setSizeAdjustPolicy(QComboBox.SizeAdjustPolicy.AdjustToMinimumContentsLengthWithIcon)
        self.effect_preset_combo.setMinimumContentsLength(6)
        self.effect_preset_combo.setMinimumWidth(0)
        for label, value in (("Tùy chỉnh", "custom"), ("Thiên thần vàng", "angel"), ("Thiên thần giáng xuống", "descent"), ("Ánh nến", "candle"), ("Trăng dịu", "moon"), ("Ánh sáng quét", "sweep"), ("Xuất hiện mềm", "soft")):
            self.effect_preset_combo.addItem(label, value)
        preset_row.addWidget(self.effect_preset_combo, 1)
        preset_row.addWidget(button("Áp dụng", self.apply_effect_preset, "outline"))
        effect_page_layout.addLayout(preset_row)
        effect_page_layout.addWidget(button("Đặt lại hiệu ứng", self.reset_effects))
        preset_note = QLabel("Áp dụng cho lớp đang chọn. Preset giáng xuống còn chỉnh các lớp mây và máy quay.")
        preset_note.setObjectName("muted")
        preset_note.setWordWrap(True)
        effect_page_layout.addWidget(preset_note)
        self.effect_groups = {}
        for title in ("Độ sáng và nhấp nháy", "Tỏa sáng", "Tia sáng", "Bụi sáng", "Sương mù", "Bóng đổ", "Xuất hiện và chuyển sắc"):
            group = EffectGroup(title)
            self.effect_groups[title] = group
            effect_layout.addWidget(group)
        effect_form = self.effect_groups["Độ sáng và nhấp nháy"].form
        self.effect_numeric_inputs = {}

        self.brightness = ClickToEditDoubleSpinBox()
        self.brightness.setRange(-100, 100)
        self.brightness.setDecimals(1)
        self.brightness.setSuffix(" %")
        self.brightness.editingFinished.connect(lambda: self.set_layer_value("brightness", self.brightness.value()))
        self.effect_numeric_inputs["brightness"] = self.brightness
        effect_form.addRow("Độ sáng", self.brightness)

        self.flicker_combo = QComboBox()
        for label, value in (("Tắt", "off"), ("Nhấp nháy nhẹ", "soft"), ("Nhấp nháy mạnh", "strong"), ("Thở ánh sáng", "breath"), ("Quét ánh sáng", "sweep")):
            self.flicker_combo.addItem(label, value)
        self.flicker_combo.currentIndexChanged.connect(lambda: self.set_layer_value("flicker", self.flicker_combo.currentData()))
        effect_form.addRow("Ánh sáng động", self.flicker_combo)

        self.flicker_intensity = ClickToEditDoubleSpinBox()
        self.flicker_intensity.setRange(0, 100)
        self.flicker_intensity.setDecimals(1)
        self.flicker_intensity.setSuffix(" %")
        self.flicker_intensity.editingFinished.connect(lambda: self.set_layer_value("flicker_intensity", self.flicker_intensity.value()))
        self.effect_numeric_inputs["flicker_intensity"] = self.flicker_intensity
        effect_form.addRow("Cường độ", self.flicker_intensity)

        self.flicker_speed = ClickToEditDoubleSpinBox()
        self.flicker_speed.setRange(.1, 20)
        self.flicker_speed.setDecimals(2)
        self.flicker_speed.setSuffix(" Hz")
        self.flicker_speed.editingFinished.connect(lambda: self.set_layer_value("flicker_speed", self.flicker_speed.value()))
        self.effect_numeric_inputs["flicker_speed"] = self.flicker_speed
        effect_form.addRow("Tốc độ", self.flicker_speed)

        effect_form = self.effect_groups["Tỏa sáng"].form
        self.glow_enabled = QCheckBox("Bật tỏa sáng")
        self.glow_enabled.toggled.connect(lambda value: self.set_layer_value("glow_enabled", value))
        effect_form.addRow(self.glow_enabled)
        self.glow_color = QLineEdit()
        self.glow_color.setPlaceholderText("#ffd76a")
        self.glow_color.setMaxLength(7)
        self.glow_color.editingFinished.connect(self.change_glow_color)
        effect_form.addRow("Màu tỏa sáng", self.glow_color)

        self.glow_radius = ClickToEditDoubleSpinBox()
        self.glow_radius.setRange(0, 160)
        self.glow_radius.setDecimals(1)
        self.glow_radius.setSuffix(" px")
        self.glow_radius.editingFinished.connect(lambda: self.set_layer_value("glow_radius", self.glow_radius.value()))
        self.effect_numeric_inputs["glow_radius"] = self.glow_radius
        effect_form.addRow("Bán kính", self.glow_radius)

        self.glow_strength = ClickToEditDoubleSpinBox()
        self.glow_strength.setRange(0, 100)
        self.glow_strength.setDecimals(1)
        self.glow_strength.setSuffix(" %")
        self.glow_strength.editingFinished.connect(lambda: self.set_layer_value("glow_strength", self.glow_strength.value() / 100))
        self.effect_numeric_inputs["glow_strength"] = self.glow_strength
        effect_form.addRow("Cường độ tỏa", self.glow_strength)

        effect_form = self.effect_groups["Xuất hiện và chuyển sắc"].form
        self.appearance_combo = QComboBox()
        for label, value in (("Mặc định", "none"), ("Xuất hiện mềm", "soft")):
            self.appearance_combo.addItem(label, value)
        self.appearance_combo.currentIndexChanged.connect(lambda: self.set_layer_value("appearance", self.appearance_combo.currentData()))
        effect_form.addRow("Cách xuất hiện", self.appearance_combo)

        self.appearance_duration = ClickToEditDoubleSpinBox()
        self.appearance_duration.setRange(0, MAX_DURATION)
        self.appearance_duration.setDecimals(1)
        self.appearance_duration.setSuffix(" s")
        self.appearance_duration.editingFinished.connect(lambda: self.set_layer_value("appearance_duration", self.appearance_duration.value()))
        self.effect_numeric_inputs["appearance_duration"] = self.appearance_duration
        effect_form.addRow("Thời gian xuất hiện", self.appearance_duration)
        for label, value in (("Hé lộ từ trên", "wipe_down"), ("Hé lộ từ trái", "wipe_right"), ("Hé lộ từ tâm", "radial")):
            self.appearance_combo.addItem(label, value)
        for key, label, lo, hi in (
            ("shadow_angle", "Hướng bóng (°)", -360, 360), ("shadow_distance", "Độ lệch bóng", 0, 200),
            ("shadow_blur", "Độ mềm bóng", 0, 80), ("shadow_opacity", "Độ đậm bóng (0–1)", 0, 1),
            ("rays", "Tia sáng (%)", 0, 100), ("rays_angle", "Hướng tia (°)", -360, 360), ("rays_width", "Độ mở tia (°)", 1, 160),
            ("particles", "Số hạt sáng", 0, 200), ("particle_size", "Kích thước hạt", .5, 30), ("particle_speed", "Tốc độ hạt", 0, 200),
            ("fog", "Sương mù (%)", 0, 100), ("color_shift", "Chuyển sắc (%)", 0, 100)):
            control = ClickToEditDoubleSpinBox()
            control.setRange(lo, hi)
            control.editingFinished.connect(lambda k=key, c=control: self.set_layer_value(k, c.value()))
            self.effect_numeric_inputs[key] = control
            group_title = "Bóng đổ" if key.startswith("shadow_") else "Tia sáng" if key.startswith("rays") else "Bụi sáng" if key.startswith("particle") else "Sương mù" if key == "fog" else "Xuất hiện và chuyển sắc"
            self.effect_groups[group_title].form.addRow(label, control)
        self.color_inputs = {}
        for key, label in (("color_from", "Màu bắt đầu"), ("color_to", "Màu kết thúc")):
            control = QLineEdit()
            control.setMaxLength(7)
            control.editingFinished.connect(lambda k=key, c=control: self.set_effect_color(k, c))
            self.color_inputs[key] = control
            effect_form.addRow(label, control)
        props.removeWidget(self.shadow)
        self.effect_groups["Bóng đổ"].form.insertRow(0, self.shadow)
        effect_hint = QLabel("Độ sáng và nhấp nháy áp dụng lên lớp; tỏa sáng dùng màu, bán kính và cường độ riêng.")
        effect_hint.setObjectName("muted")
        effect_hint.setWordWrap(True)
        effect_layout.addWidget(effect_hint)
        effect_layout.addStretch()
        self.effects_scroll = inspector_page(effects)
        effect_page_layout.addWidget(self.effects_scroll, 1)
        self.layer_tabs.addTab(effect_page, "Hiệu ứng")
        layout.addWidget(self.layer_tabs, 1)
        camera_frame, camera_layout = panel("Máy quay")
        self.camera_combo = QComboBox()
        for label, value in (("Tiến gần", "in"), ("Lùi ra", "out"), ("Đứng yên", "still")):
            self.camera_combo.addItem(label, value)
        for label, value in (("Lia trái", "pan_left"), ("Lia phải", "pan_right"), ("Lia lên", "pan_up"), ("Lia xuống", "pan_down")):
            self.camera_combo.addItem(label, value)
        self.camera_combo.currentIndexChanged.connect(self.change_camera)
        camera_layout.addWidget(self.camera_combo)
        camera_form = inspector_form()
        self.zoom_spin = QDoubleSpinBox()
        self.zoom_spin.setRange(0, 30)
        self.zoom_spin.setSuffix(" %")
        self.zoom_spin.editingFinished.connect(lambda: self.set_document_value("zoom", self.zoom_spin.value()))
        camera_form.addRow("Mức phóng", self.zoom_spin)
        camera_layout.addLayout(camera_form)
        camera_page_layout.addWidget(camera_frame)
        format_frame, format_layout = panel("Định dạng")
        fmt = inspector_form()
        self.aspect_label = QLabel("16:9 · Ngang")
        fmt.addRow("Tỉ lệ", self.aspect_label)
        self.duration_spin = QDoubleSpinBox()
        self.duration_spin.setRange(MIN_DURATION, MAX_DURATION)
        self.duration_spin.setSuffix(" giây")
        self.duration_spin.setDecimals(1)
        self.duration_spin.editingFinished.connect(self.change_duration)
        fmt.addRow("Độ dài", self.duration_spin)
        audio_box = QVBoxLayout()
        audio_source_row = QHBoxLayout()
        self.audio_source_input = QLineEdit()
        self.audio_source_input.setReadOnly(True)
        self.audio_source_input.setPlaceholderText("Chưa chọn âm thanh")
        self.audio_source_input.setToolTip("Đường dẫn tệp hoặc URL HTTP(S) của âm thanh")
        audio_source_row.addWidget(self.audio_source_input, 1)
        audio_box.addLayout(audio_source_row)
        audio_buttons = QVBoxLayout()
        audio_buttons.setSpacing(5)
        audio_buttons.addWidget(button("Chọn file…", self.choose_audio_file, "outline"))
        audio_buttons.addWidget(button("Nhập URL…", self.choose_audio_url))
        self.clear_audio_button = button("Bỏ", self.clear_audio)
        audio_buttons.addWidget(self.clear_audio_button)
        audio_box.addLayout(audio_buttons)
        self.audio_duration_label = QLabel("Chưa chọn · video dùng độ dài thủ công")
        self.audio_duration_label.setObjectName("muted")
        self.audio_duration_label.setWordWrap(True)
        audio_box.addWidget(self.audio_duration_label)
        fmt.addRow("Âm thanh", audio_box)
        self.audio_start_spin = QDoubleSpinBox()
        self.audio_start_spin.setRange(0, MAX_DURATION)
        self.audio_start_spin.setDecimals(1)
        self.audio_start_spin.setSuffix(" giây")
        self.audio_start_spin.setToolTip("Khoảng chờ trước khi âm thanh bắt đầu phát")
        self.audio_start_spin.editingFinished.connect(self.change_audio_start)
        fmt.addRow("Bắt đầu audio", self.audio_start_spin)
        self.resolution_combo = QComboBox()
        for label, width in (("1920 × 1080", 1920), ("1280 × 720", 1280), ("640 × 360", 640)):
            self.resolution_combo.addItem(label, width)
        self.resolution_combo.currentIndexChanged.connect(lambda: self.set_document_value("output_width", self.resolution_combo.currentData()))
        fmt.addRow("Kích thước", self.resolution_combo)
        self.fps_combo = QComboBox()
        for fps in (24, 25, 30, 60):
            self.fps_combo.addItem(f"{fps} fps", fps)
        self.fps_combo.currentIndexChanged.connect(lambda: self.set_document_value("fps", self.fps_combo.currentData()))
        fmt.addRow("Khung hình", self.fps_combo)
        format_layout.addLayout(fmt)
        camera_page_layout.addWidget(format_frame)
        note = QLabel("Xuất MP4 trên máy · không cần AI\nPNG trong suốt giúp chuyển động từng phần.")
        note.setObjectName("muted")
        note.setWordWrap(True)
        camera_page_layout.addWidget(note)
        camera_page_layout.addStretch()
        for field in content.findChildren(QWidget):
            if isinstance(field, (QComboBox, QLineEdit, QDoubleSpinBox)):
                field.setMinimumWidth(0)
                field.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)
        for label in content.findChildren(QLabel):
            label.setWordWrap(True)
            label.setMinimumWidth(0)
        self.inspector_wheel_guard = InspectorWheelGuard(content)
        QApplication.instance().installEventFilter(self.inspector_wheel_guard)
        return content

    def selected_layer(self):
        return next((layer for layer in self.document.layers if layer.id == self.selected_id), None)

    def checkpoint(self):
        if self.syncing:
            return
        self.undo_stack.append((self.document.clone(), self.selected_id))
        self.undo_stack = self.undo_stack[-50:]
        self.redo_stack.clear()

    def mark_changed(self):
        self.dirty = True
        self.update_title()
        self.preview.document = self.document
        self.timeline.document = self.document
        self.preview.update()
        self.timeline.update()
        output_width, output_height = self.document.output_size
        self.preview_size_label.setText(f"{output_width} × {output_height} · Vừa khung")
        self.update_history_buttons()

    def update_history_buttons(self):
        for control in (self.undo_button, self.undo_action):
            control.setEnabled(bool(self.undo_stack))
        for control in (self.redo_button, self.redo_action):
            control.setEnabled(bool(self.redo_stack))

    def update_title(self):
        self.setWindowTitle(f"{'● ' if self.dirty else ''}{self.document.title} — Paper Cut Studio")

    def refresh_all(self):
        self.syncing = True
        self.title_input.setText(self.document.title)
        self.layers_list.clear()
        for layer in reversed(self.document.layers):
            item = QListWidgetItem(layer.name)
            item.setData(Qt.ItemDataRole.UserRole, layer.id)
            item.setData(LAYER_LOCK_ROLE, layer.position_locked)
            item.setToolTip("Đã khóa vị trí · bấm ổ khóa để mở" if layer.position_locked else "Bấm ổ khóa để khóa vị trí")
            item.setFlags(item.flags() | Qt.ItemFlag.ItemIsUserCheckable | Qt.ItemFlag.ItemIsEditable | Qt.ItemFlag.ItemIsDragEnabled)
            item.setCheckState(Qt.CheckState.Checked if layer.visible else Qt.CheckState.Unchecked)
            image = self.preview.renderer.image(layer)
            item.setIcon(QIcon(QPixmap.fromImage(image).scaled(44, 34, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)))
            item.setSizeHint(QSize(185, 48))
            self.layers_list.addItem(item)
            if layer.id == self.selected_id:
                self.layers_list.setCurrentItem(item)
        self.camera_combo.setCurrentIndex(self.camera_combo.findData(self.document.camera))
        self.zoom_spin.setValue(self.document.zoom)
        self.duration_spin.setValue(self.document.duration)
        self.duration_spin.setEnabled(not bool(self.document.audio_source))
        self.audio_start_spin.setMaximum(max(0, MAX_DURATION - self.document.audio_duration) if self.document.audio_source else MAX_DURATION)
        self.audio_start_spin.setValue(self.document.audio_start)
        self.audio_start_spin.setEnabled(bool(self.document.audio_source))
        self.audio_source_input.setText(self.document.audio_source)
        self.audio_source_input.setToolTip(self.document.audio_source or "Đường dẫn tệp hoặc URL HTTP(S) của âm thanh")
        self.clear_audio_button.setEnabled(bool(self.document.audio_source))
        if self.document.audio_source:
            duration = self.document.audio_duration or self.document.duration
            total = self.document.audio_start + duration
            self.audio_duration_label.setText(f"Audio dài {duration:.2f} giây · bắt đầu sau {self.document.audio_start:.2f} giây · video dài {total:.2f} giây")
        else:
            self.audio_duration_label.setText("Chưa chọn · video dùng độ dài thủ công")
        self.aspect_combo.setCurrentIndex(self.aspect_combo.findData(self.document.aspect_ratio))
        self.aspect_label.setText("9:16 · Dọc" if self.document.aspect_ratio == "9:16" else "16:9 · Ngang")
        self.resolution_combo.clear()
        for width, height in self.document.resolutions:
            self.resolution_combo.addItem(f"{width} × {height}", width)
        self.resolution_combo.setCurrentIndex(self.resolution_combo.findData(self.document.output_width))
        width, height = self.document.output_size
        self.preview_size_label.setText(f"{width} × {height} · Vừa khung")
        self.fps_combo.setCurrentIndex(self.fps_combo.findData(self.document.fps))
        self.syncing = False
        self.preview.document = self.document
        self.timeline.document = self.document
        self.refresh_inspector()
        self.seek(min(self.current_time, self.document.duration))
        self.update_title()
        self.update_history_buttons()

    def refresh_inspector(self):
        layer = self.selected_layer()
        self.syncing = True
        self.amplitude.setReadOnly(True)
        self.period.setReadOnly(True)
        for control in self.property_inputs.values():
            control.setReadOnly(True)
        for control in self.effect_numeric_inputs.values():
            control.setReadOnly(True)
        for control in self.extra_inputs.values():
            control.setReadOnly(True)
        for index in (0, 1, 3):
            self.layer_tabs.setTabEnabled(index, layer is not None)
        self.selection_label.setText(layer.name if layer else "Chọn một lớp")
        self.lock_layer_action.setEnabled(layer is not None)
        with QSignalBlocker(self.lock_layer_action):
            self.lock_layer_action.setChecked(bool(layer and layer.position_locked))
        if layer:
            for key, control in self.extra_inputs.items():
                control.setValue(getattr(layer, key))
            for key, control in self.effect_numeric_inputs.items():
                control.setValue(getattr(layer, key) * (100 if key == "glow_strength" else 1))
            for key, control in self.color_inputs.items():
                control.setText(getattr(layer, key))
            self.motion_combo.setCurrentIndex(self.motion_combo.findData(layer.motion))
            self.amplitude.setValue(layer.amplitude)
            is_rotation = layer.motion == "sway"
            self.amplitude.setSuffix("°" if is_rotation else " px" if layer.motion in ("drift", "float") else "")
            self.amplitude_slider.setMaximum(150 if is_rotation else 2500)
            self.amplitude_slider.setValue(round(layer.amplitude * 10))
            self.amplitude.setEnabled(layer.motion in ("sway", "drift", "float", "parallax", "wing_left", "wing_right"))
            self.amplitude_slider.setEnabled(self.amplitude.isEnabled())
            self.period.setValue(layer.period)
            self.anchor.setCurrentIndex(self.anchor.findData(layer.anchor))
            self.repeat.setChecked(layer.loop)
            self.shadow.setChecked(layer.shadow)
            for key, control in self.property_inputs.items():
                value = getattr(layer, key)
                control.setValue(value * 100 if key == "opacity" else value)
                control.setEnabled(not layer.position_locked if key in ("x", "y") else True)
            self.brightness.setValue(layer.brightness)
            self.flicker_combo.setCurrentIndex(self.flicker_combo.findData(layer.flicker))
            self.flicker_intensity.setValue(layer.flicker_intensity)
            self.flicker_speed.setValue(layer.flicker_speed)
            flicker_enabled = layer.flicker != "off"
            self.flicker_intensity.setEnabled(flicker_enabled)
            self.flicker_speed.setEnabled(flicker_enabled)
            self.glow_enabled.setChecked(layer.glow_enabled)
            self.glow_color.setText(layer.glow_color)
            self.glow_radius.setValue(layer.glow_radius)
            self.glow_strength.setValue(layer.glow_strength * 100)
            self.glow_color.setEnabled(layer.glow_enabled or layer.particles > 0)
            self.glow_radius.setEnabled(layer.glow_enabled)
            self.glow_strength.setEnabled(layer.glow_enabled)
            self.appearance_combo.setCurrentIndex(self.appearance_combo.findData(layer.appearance))
            self.appearance_duration.setValue(layer.appearance_duration)
            self.appearance_duration.setEnabled(layer.appearance != "none")
            self.effect_preset_combo.setCurrentIndex(self.effect_preset_combo.findData(layer.effect_preset))
        self.syncing = False
        self.preview.selection = self.selected_id
        self.timeline.selection = self.selected_id
        self.preview.update()
        self.timeline.update()

    def select_layer(self, identifier):
        self.selected_id = identifier
        self.syncing = True
        with QSignalBlocker(self.layers_list):
            if not identifier:
                self.layers_list.clearSelection()
                self.layers_list.setCurrentItem(None)
            else:
                for i in range(self.layers_list.count()):
                    item = self.layers_list.item(i)
                    if item.data(Qt.ItemDataRole.UserRole) == identifier:
                        self.layers_list.setCurrentItem(item)
                        break
        self.syncing = False
        self.refresh_inspector()
        if identifier:
            self.preview.setFocus(Qt.FocusReason.OtherFocusReason)

    def layer_selected(self, item, previous):
        if not self.syncing and item:
            self.selected_id = item.data(Qt.ItemDataRole.UserRole)
            self.refresh_inspector()

    def layer_edited(self, item):
        if self.syncing:
            return
        layer = next((l for l in self.document.layers if l.id == item.data(Qt.ItemDataRole.UserRole)), None)
        if layer:
            self.checkpoint()
            layer.name = item.text().strip()[:200] or "Lớp giấy"
            layer.visible = item.checkState() == Qt.CheckState.Checked
            self.mark_changed()
            self.refresh_inspector()

    def reorder_layers(self, *args):
        if self.syncing:
            return
        self.checkpoint()
        by_id = {layer.id: layer for layer in self.document.layers}
        self.document.layers = [by_id[self.layers_list.item(i).data(Qt.ItemDataRole.UserRole)] for i in reversed(range(self.layers_list.count()))]
        self.mark_changed()

    def toggle_layer_lock(self, identifier=None):
        if self.syncing or not self.commit_inspector_edits():
            return
        identifier = identifier if isinstance(identifier, str) else self.selected_id
        layer = next((l for l in self.document.layers if l.id == identifier), None)
        if layer is None:
            return
        self.checkpoint()
        layer.position_locked = not layer.position_locked
        self.preview.dragging = False
        self.preview.unsetCursor()
        with QSignalBlocker(self.layers_list):
            for i in range(self.layers_list.count()):
                item = self.layers_list.item(i)
                if item.data(Qt.ItemDataRole.UserRole) == identifier:
                    item.setData(LAYER_LOCK_ROLE, layer.position_locked)
                    item.setToolTip("Đã khóa vị trí · bấm ổ khóa để mở" if layer.position_locked else "Bấm ổ khóa để khóa vị trí")
                    break
        self.mark_changed()
        self.refresh_inspector()

    def invalidate_effect_preset(self, layer, keys):
        effect_keys = set(self._effect_defaults()) | {"shadow"}
        if layer.effect_preset == "descent":
            effect_keys.update(("motion", "amplitude", "period", "phase", "loop", "anchor", "path_x", "path_y", "path_bend", "exit_x", "exit_y", "hold_time"))
        if effect_keys.intersection(keys):
            layer.effect_preset = "custom"
            if layer.id == self.selected_id:
                with QSignalBlocker(self.effect_preset_combo):
                    self.effect_preset_combo.setCurrentIndex(0)

    def set_layer_value(self, key, value):
        layer = self.selected_layer()
        if self.syncing or layer is None or getattr(layer, key) == value:
            return
        if layer.position_locked and key in ("x", "y"):
            self.refresh_inspector()
            return
        if key in ("start", "end"):
            value = min(value, self.document.duration)
            if key == "start" and value > layer.end or key == "end" and value < layer.start:
                self.statusBar().showMessage("Bắt đầu phải trước kết thúc của lớp.", 5000)
                self.refresh_inspector()
                return
        self.checkpoint()
        setattr(layer, key, value)
        self.invalidate_effect_preset(layer, (key,))
        self.mark_changed()
        self.refresh_inspector()

    def _effect_defaults(self):
        return {
            "shadow_angle": 55, "shadow_distance": 7, "shadow_blur": 0, "shadow_opacity": .28,
            "rays": 0, "rays_angle": 70, "rays_width": 45,
            "particles": 0, "particle_size": 3, "particle_speed": 12,
            "fog": 0, "color_shift": 0, "color_from": "#304f99", "color_to": "#ffd76a",
            "brightness": 0,
            "flicker": "off",
            "flicker_intensity": 0,
            "flicker_speed": 1,
            "glow_enabled": False,
            "glow_color": "#ffd76a",
            "glow_radius": 18,
            "glow_strength": 0,
            "appearance": "none",
            "appearance_duration": 0,
        }

    def apply_effect_preset(self):
        layer = self.selected_layer()
        preset = self.effect_preset_combo.currentData()
        if self.syncing or layer is None or preset == "custom":
            return
        if preset == "descent":
            self.apply_descent_scene()
            return
        presets = {
            "angel": {"brightness": 10, "flicker": "breath", "flicker_intensity": 22, "flicker_speed": .45, "glow_enabled": True, "glow_color": "#ffd76a", "glow_radius": 34, "glow_strength": .7, "appearance": "soft", "appearance_duration": 1.8},
            "candle": {"brightness": 2, "flicker": "soft", "flicker_intensity": 12, "flicker_speed": 1.8, "glow_enabled": True, "glow_color": "#ffb347", "glow_radius": 20, "glow_strength": .45, "appearance": "none", "appearance_duration": 0},
            "moon": {"brightness": -12, "flicker": "soft", "flicker_intensity": 7, "flicker_speed": .35, "glow_enabled": True, "glow_color": "#9cc7ff", "glow_radius": 22, "glow_strength": .28, "appearance": "none", "appearance_duration": 0},
            "sweep": {"brightness": 3, "flicker": "sweep", "flicker_intensity": 65, "flicker_speed": .35, "glow_enabled": True, "glow_color": "#ffe4a3", "glow_radius": 12, "glow_strength": .28, "appearance": "none", "appearance_duration": 0},
            "soft": {"appearance": "soft", "appearance_duration": 2},
        }
        values = presets.get(preset)
        if not values:
            return
        self.checkpoint()
        for key, value in values.items():
            setattr(layer, key, value)
        layer.effect_preset = preset
        self.mark_changed()
        self.refresh_inspector()
        self.statusBar().showMessage("Đã áp dụng preset hiệu ứng.", 3000)

    def reset_effects(self):
        layer = self.selected_layer()
        if self.syncing or layer is None:
            return
        values = self._effect_defaults()
        if layer.effect_preset == "custom" and all(getattr(layer, key) == value for key, value in values.items()):
            return
        self.checkpoint()
        for key, value in values.items():
            setattr(layer, key, value)
        layer.effect_preset = "custom"
        self.mark_changed()
        self.refresh_inspector()

    def change_glow_color(self):
        if self.syncing or self.selected_layer() is None:
            return
        value = self.glow_color.text().strip().lower()
        if len(value) != 7 or not value.startswith("#") or not QColor(value).isValid():
            self.statusBar().showMessage("Màu tỏa sáng cần có dạng #RRGGBB.", 5000)
            self.refresh_inspector()
            return
        self.set_layer_value("glow_color", value)

    def set_effect_color(self, key, control):
        if self.syncing:
            return
        value = control.text().strip().lower()
        if len(value) == 7 and value.startswith("#") and QColor(value).isValid():
            self.set_layer_value(key, value)
        else:
            self.statusBar().showMessage("Màu cần có dạng #RRGGBB.", 4000)
            self.refresh_inspector()

    def apply_descent_scene(self):
        """Stage existing layers without replacing the user's images."""
        layer = self.selected_layer()
        if layer is None:
            return
        self.checkpoint()
        layer.motion = "curve"
        layer.path_x, layer.path_y, layer.path_bend = -80, -240, 70
        layer.period, layer.loop = 4, False
        layer.appearance, layer.appearance_duration = "soft", 2
        layer.glow_enabled, layer.glow_strength = True, .65
        layer.glow_color, layer.glow_radius = "#ffd76a", 34
        layer.particles, layer.rays = 35, 30
        layer.effect_preset = "descent"
        for index, other in enumerate(self.document.layers):
            if other is layer:
                continue
            if "cloud" in other.name.lower() or "mây" in other.name.lower():
                self.invalidate_effect_preset(other, ("motion", "amplitude", "period", "phase"))
                other.motion, other.amplitude, other.period = "drift", 70, 18
                other.phase = 0 if index % 2 else 3.14159
        self.document.camera = "pan_down"
        self.document.zoom = 4
        self.mark_changed()
        self.refresh_all()
        self.statusBar().showMessage("Đã dàn cảnh với lớp đang chọn làm thiên thần. Các lớp mây riêng chuyển động ngược chiều nhau.", 8000)

    def commit_inspector_edits(self):
        """Commit a field that still has focus before saving or changing projects."""
        layer = self.selected_layer()
        if layer is None:
            return True
        changes = {}
        if self.amplitude.isEnabled() and not self.amplitude.isReadOnly():
            changes["amplitude"] = self.amplitude.value()
        if not self.period.isReadOnly():
            changes["period"] = self.period.value()
        for key, control in self.property_inputs.items():
            if control.isEnabled() and not control.isReadOnly():
                changes[key] = control.value() / 100 if key == "opacity" else control.value()
        for key, control in self.effect_numeric_inputs.items():
            if not control.isReadOnly():
                changes[key] = control.value() / 100 if key == "glow_strength" else control.value()
        for key, control in self.extra_inputs.items():
            if not control.isReadOnly():
                changes[key] = control.value()
        changes = {key: value for key, value in changes.items()
                   if getattr(layer, key) != value and not (layer.position_locked and key in ("x", "y"))}
        if not changes:
            return True
        start = changes.get("start", layer.start)
        end = changes.get("end", layer.end)
        if start > end:
            self.refresh_inspector()
            self.statusBar().showMessage("Bắt đầu phải trước kết thúc của lớp.", 5000)
            return False
        self.checkpoint()
        for key, value in changes.items():
            if key in ("start", "end"):
                value = min(value, self.document.duration)
            setattr(layer, key, value)
        self.invalidate_effect_preset(layer, changes)
        self.mark_changed()
        self.refresh_inspector()
        return True

    def slide_amplitude(self, value):
        layer = self.selected_layer()
        if self.syncing or layer is None:
            return
        # Keyboard changes also get an undo snapshot; drag gestures use sliderPressed.
        if not self.amplitude_slider.isSliderDown():
            self.checkpoint()
        layer.amplitude = value / 10
        self.invalidate_effect_preset(layer, ("amplitude",))
        with QSignalBlocker(self.amplitude):
            self.amplitude.setValue(layer.amplitude)
        self.mark_changed()

    def change_motion(self):
        if self.syncing:
            return
        layer = self.selected_layer()
        if not layer:
            return
        motion = self.motion_combo.currentData()
        self.checkpoint()
        layer.motion = motion
        layer.amplitude = 2 if motion == "sway" else 25 if motion in ("drift", "float") else layer.amplitude
        self.invalidate_effect_preset(layer, ("motion", "amplitude"))
        self.mark_changed()
        self.refresh_inspector()

    def reset_motion(self):
        """Restore the neutral motion settings without changing layer layout."""
        layer = self.selected_layer()
        if self.syncing or layer is None:
            return
        defaults = {
            "motion": "still",
            "amplitude": 2.0,
            "period": 4.0,
            "phase": 0.0,
            "loop": True,
            "anchor": "bottom",
            "path_x": -300.0,
            "path_y": -200.0,
            "path_bend": 120.0,
            "exit_x": 300.0,
            "exit_y": 0.0,
            "hold_time": 2.0,
            "depth": 0.5,
        }
        if all(getattr(layer, key) == value for key, value in defaults.items()) and layer.effect_preset == "custom":
            return
        self.checkpoint()
        for key, value in defaults.items():
            setattr(layer, key, value)
        layer.effect_preset = "custom"
        self.mark_changed()
        self.refresh_inspector()
        self.statusBar().showMessage("Đã đặt lại chuyển động về mặc định.", 4000)

    def keyPressEvent(self, event):
        delta = {
            Qt.Key.Key_Left: (-1, 0),
            Qt.Key.Key_Right: (1, 0),
            Qt.Key.Key_Up: (0, -1),
            Qt.Key.Key_Down: (0, 1),
        }.get(event.key())
        if delta is None:
            super().keyPressEvent(event)
            return
        focus = self.focusWidget()
        if isinstance(focus, (QLineEdit, QComboBox, QDoubleSpinBox, QSpinBox, QSlider, QAbstractItemView)):
            super().keyPressEvent(event)
            return
        layer = self.selected_layer()
        if layer is None:
            super().keyPressEvent(event)
            return
        if layer.position_locked:
            self.statusBar().showMessage("Lớp đang khóa vị trí.", 2500)
            event.accept()
            return
        step = 25 if event.modifiers() & Qt.KeyboardModifier.ShiftModifier else 5
        self.checkpoint()
        layer.x += delta[0] * step
        layer.y += delta[1] * step
        self.mark_changed()
        self.refresh_inspector()
        event.accept()

    def set_document_value(self, key, value):
        if self.syncing or getattr(self.document, key) == value:
            return
        self.checkpoint()
        setattr(self.document, key, value)
        self.mark_changed()

    def change_camera(self):
        self.set_document_value("camera", self.camera_combo.currentData())

    def change_aspect_ratio(self, ratio):
        if self.syncing or ratio == self.document.aspect_ratio:
            return
        changed = self.document.clone()
        try:
            changed.change_aspect_ratio(ratio)
            changed.validate()
        except Exception as exc:
            self.refresh_all()
            QMessageBox.warning(self, "Chưa đổi được khung hình", str(exc))
            return
        self.stop_play()
        self.checkpoint()
        self.document = changed
        self.mark_changed()
        self.refresh_all()
        self.statusBar().showMessage(f"Đã đổi khung {ratio}. Có thể kéo từng lớp để chỉnh bố cục; Ctrl+Z để hoàn tác.", 7000)

    def change_duration(self):
        value = self.duration_spin.value()
        if self.syncing or self.document.duration == value:
            return
        self.checkpoint()
        old = self.document.duration
        self.document.duration = value
        for layer in self.document.layers:
            if abs(layer.end - old) < .001:
                layer.end = value
            layer.start = min(layer.start, value)
            layer.end = max(layer.start, min(layer.end, value))
        self.mark_changed()
        self.seek(min(self.current_time, value))
        self.refresh_inspector()

    def choose_audio_file(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "Chọn tệp âm thanh", "",
            "Âm thanh (*.mp3 *.wav *.m4a *.aac *.flac *.ogg *.opus *.wma);;Tất cả tệp (*.*)",
        )
        if path:
            self.set_audio_source(str(Path(path).resolve()))

    def choose_audio_url(self):
        current = self.document.audio_source if self.document.audio_source.startswith(("http://", "https://")) else ""
        source, accepted = QInputDialog.getText(self, "Âm thanh từ URL", "URL HTTP(S):", QLineEdit.EchoMode.Normal, current)
        source = source.strip()
        if not accepted or not source:
            return
        parsed = urlparse(source)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            QMessageBox.warning(self, "URL không hợp lệ", "Hãy nhập một URL bắt đầu bằng http:// hoặc https://.")
            return
        self.set_audio_source(source)

    def set_audio_source(self, source):
        try:
            duration = probe_audio_duration(source)
        except Exception as exc:
            QMessageBox.warning(self, "Không đọc được âm thanh", str(exc))
            return
        if self.document.audio_start + duration > MAX_DURATION:
            QMessageBox.warning(self, "Âm thanh quá dài", "Thời lượng âm thanh cộng thời gian chờ không được vượt quá 3600 giây.")
            return
        self.stop_play()
        self.checkpoint()
        previous = self.document.duration
        self.document.audio_source = str(source)
        self.document.audio_data = ""
        self.document.audio_mime = ""
        self.document.audio_duration = duration
        self.document.duration = self.document.audio_start + duration
        for layer in self.document.layers:
            if abs(layer.end - previous) < .001:
                layer.end = duration
            layer.start = min(layer.start, duration)
            layer.end = max(layer.start, min(layer.end, duration))
        self.mark_changed()
        self.refresh_all()
        self.statusBar().showMessage(f"Đã chọn âm thanh · video dài {self.document.duration:.2f} giây (gồm {self.document.audio_start:.2f} giây chờ)", 7000)

    def change_audio_start(self):
        if self.syncing or not self.document.audio_source:
            return
        value = self.audio_start_spin.value()
        if abs(self.document.audio_start - value) < .001:
            return
        if value + self.document.audio_duration > MAX_DURATION:
            self.refresh_all()
            QMessageBox.warning(self, "Thời gian bắt đầu quá lớn", "Thời gian bắt đầu cộng thời lượng âm thanh không được vượt quá 3600 giây.")
            return
        self.stop_play()
        self.checkpoint()
        previous = self.document.duration
        self.document.audio_start = value
        self.document.duration = value + self.document.audio_duration
        for layer in self.document.layers:
            if abs(layer.end - previous) < .001:
                layer.end = self.document.duration
            layer.start = min(layer.start, self.document.duration)
            layer.end = max(layer.start, min(layer.end, self.document.duration))
        self.mark_changed()
        self.refresh_all()
        self.statusBar().showMessage(f"Âm thanh sẽ bắt đầu sau {value:.1f} giây · video dài {self.document.duration:.1f} giây", 7000)

    def clear_audio(self):
        if not self.document.audio_source:
            return
        self.stop_play()
        self.checkpoint()
        self.document.audio_source = ""
        self.document.audio_data = ""
        self.document.audio_mime = ""
        self.document.audio_duration = 0.0
        self.document.audio_start = 0.0
        self.audio_player.setSource(QUrl())
        self.audio_player_source = ""
        self._cleanup_audio_preview()
        self.mark_changed()
        self.refresh_all()
        self.statusBar().showMessage("Đã bỏ âm thanh. Video dùng độ dài thủ công.", 5000)

    def change_title(self):
        title = self.title_input.text().strip()[:200] or "Dự án giấy"
        self.set_document_value("title", title)

    def begin_drag(self):
        self.stop_play()
        self.checkpoint()

    def drag_layer(self, identifier, dx, dy):
        layer = self.selected_layer()
        if layer and layer.id == identifier and not layer.position_locked:
            layer.x = max(-3200, min(4800, layer.x + dx))
            layer.y = max(-3200, min(4800, layer.y + dy))
            self.mark_changed()
            self.refresh_inspector()

    def duplicate_layer(self):
        layer = self.selected_layer()
        if not layer or len(self.document.layers) >= 150:
            return
        self.checkpoint()
        duplicate = copy.deepcopy(layer)
        duplicate.id = uuid.uuid4().hex
        duplicate.name += " · bản sao"
        duplicate.x = min(4800, duplicate.x + 25)
        duplicate.y = min(2700, duplicate.y + 25)
        self.document.layers.insert(self.document.layers.index(layer) + 1, duplicate)
        self.selected_id = duplicate.id
        self.mark_changed()
        self.refresh_all()

    def delete_layer(self):
        layer = self.selected_layer()
        if not layer:
            return
        self.checkpoint()
        self.document.layers.remove(layer)
        self.selected_id = self.document.layers[-1].id if self.document.layers else ""
        self.mark_changed()
        self.refresh_all()

    def move_layer(self, direction):
        layer = self.selected_layer()
        if not layer:
            return
        i = self.document.layers.index(layer)
        j = i + direction
        if not 0 <= j < len(self.document.layers):
            return
        self.checkpoint()
        self.document.layers[i], self.document.layers[j] = self.document.layers[j], self.document.layers[i]
        self.mark_changed()
        self.refresh_all()

    def undo(self):
        if not self.undo_stack:
            return
        self.redo_stack.append((self.document.clone(), self.selected_id))
        self.document, self.selected_id = self.undo_stack.pop()
        self.dirty = True
        self.refresh_all()

    def redo(self):
        if not self.redo_stack:
            return
        self.undo_stack.append((self.document.clone(), self.selected_id))
        self.document, self.selected_id = self.redo_stack.pop()
        self.dirty = True
        self.refresh_all()

    def import_images(self, paths=None):
        if not isinstance(paths, (list, tuple)):
            paths, _ = QFileDialog.getOpenFileNames(self, "Thêm ảnh giấy", "", "Ảnh (*.png *.jpg *.jpeg *.webp *.bmp)")
        if not paths:
            return
        imported = []
        errors = []
        for path in paths[:max(0, 150 - len(self.document.layers))]:
            try:
                image = read_image(path)
                scale = min(1, 600 / image.width(), 600 / image.height())
                width, height = self.document.canvas_size
                imported.append(image_layer(Path(path).stem[:200], image, width / 2, height / 2, image.width() * scale, image.height() * scale, end=self.document.duration, shadow=True))
            except Exception as exc:
                errors.append(f"{Path(path).name}: {exc}")
        if imported:
            self.checkpoint()
            self.document.layers.extend(imported)
            self.selected_id = imported[-1].id
            self.mark_changed()
            self.refresh_all()
        if errors:
            QMessageBox.warning(self, "Không thêm được một số ảnh", "\n".join(errors))

    def dragEnterEvent(self, event):
        if event.mimeData().hasUrls():
            event.acceptProposedAction()

    def dropEvent(self, event):
        paths = [url.toLocalFile() for url in event.mimeData().urls() if url.isLocalFile()]
        self.import_images(paths)

    def _ensure_audio_source(self):
        source = self.document.audio_source
        if not source:
            return False
        if self.audio_player_source != source:
            self.audio_player.stop()
            self._cleanup_audio_preview()
            if self.document.audio_data:
                self.audio_preview_temp = materialize_audio_source(self.document)
                media_url = QUrl.fromLocalFile(str(Path(self.audio_preview_temp).resolve()))
            elif Path(source).is_file():
                media_url = QUrl.fromLocalFile(str(Path(source).resolve()))
            else:
                media_url = QUrl(source)
            self.audio_player.setSource(media_url)
            self.audio_player_source = source
        return True

    def _cleanup_audio_preview(self):
        if self.audio_preview_temp and os.path.exists(self.audio_preview_temp):
            try:
                os.unlink(self.audio_preview_temp)
            except OSError:
                pass
        self.audio_preview_temp = ""

    def _sync_audio_to_timeline(self):
        if not self.document.audio_source:
            self.audio_preview_active = False
            return
        self._ensure_audio_source()
        relative = self.current_time - self.document.audio_start
        if relative <= 0:
            self.audio_player.pause()
            self.audio_player.setPosition(0)
            self.audio_preview_active = False
            return
        self.audio_player.setPosition(round(relative * 1000))
        if self.playing:
            self.audio_player.play()
            self.audio_preview_active = True
        else:
            self.audio_player.pause()
            self.audio_preview_active = False

    def audio_error(self, error, error_string):
        if error != QMediaPlayer.Error.NoError:
            self.statusBar().showMessage("Không phát được âm thanh: " + (error_string or "lỗi không xác định"), 7000)

    def seek(self, value, sync_audio=True):
        self.current_time = max(0, min(self.document.duration, float(value)))
        self.preview.time = self.current_time
        self.timeline.time = self.current_time
        self.preview.update()
        self.timeline.update()
        def timestamp(t):
            return f"{int(t) // 60:02}:{int(t) % 60:02}"
        self.time_label.setText(f"{timestamp(self.current_time)} / {timestamp(self.document.duration)}")
        if sync_audio and self.document.audio_source:
            self._sync_audio_to_timeline()

    def toggle_play(self):
        focus = QApplication.focusWidget()
        if isinstance(focus, (QLineEdit, QSpinBox, QDoubleSpinBox)) and self.sender() == self.play_shortcut:
            return
        if self.current_time >= self.document.duration:
            self.seek(0)
        self.playing = not self.playing
        if self.document.audio_source:
            self._sync_audio_to_timeline()
        self.play_button.setText("Ⅱ" if self.playing else "▶")
        self.last_tick = time.monotonic()

    def stop_play(self):
        self.playing = False
        self.audio_player.stop()
        self.audio_preview_active = False
        self.play_button.setText("▶")

    def tick(self):
        now = time.monotonic()
        elapsed = now - self.last_tick
        self.last_tick = now
        if self.playing:
            position = self.current_time + elapsed
            if position >= self.document.duration:
                if self.loop_preview.isChecked():
                    position %= self.document.duration
                    looped = True
                else:
                    position = self.document.duration
                    self.stop_play()
                    looped = False
            else:
                looped = False
            self.seek(position, sync_audio=looped)
            if not looped and self.document.audio_source and not self.audio_preview_active:
                self._sync_audio_to_timeline()

    def confirm_discard(self):
        if not self.commit_inspector_edits():
            return False
        if not self.dirty:
            return True
        answer = QMessageBox.question(self, "Lưu thay đổi?", "Dự án có thay đổi chưa lưu. Bạn muốn lưu trước khi tiếp tục?", QMessageBox.StandardButton.Save | QMessageBox.StandardButton.Discard | QMessageBox.StandardButton.Cancel, QMessageBox.StandardButton.Save)
        if answer == QMessageBox.StandardButton.Save:
            return self.save_project()
        return answer == QMessageBox.StandardButton.Discard

    def install_document(self, document, path=None):
        self.stop_play()
        self.document = document
        self.path = path
        self.dirty = False
        self.undo_stack.clear()
        self.redo_stack.clear()
        self.selected_id = document.layers[-1].id if document.layers else ""
        self.preview.renderer.cache.clear()
        self.preview.renderer.shadow_cache.clear()
        self.timeline.offset = 0
        self.current_time = 0
        self.refresh_all()

    def new_document(self, animated, aspect_ratio=None):
        if self.confirm_discard():
            ratio = aspect_ratio or self.document.aspect_ratio
            self.install_document(sample_document(aspect_ratio=ratio) if animated else Document(title="Dự án giấy mới", aspect_ratio=ratio, output_width=1080 if ratio == "9:16" else 1920, layers=[]))

    def new_original(self):
        if self.confirm_discard():
            self.install_document(sample_document(False, self.document.aspect_ratio))

    def open_project(self):
        if not self.confirm_discard():
            return
        path, _ = QFileDialog.getOpenFileName(self, "Mở dự án", "", "Paper Cut Studio (*.pcut)")
        if not path:
            return
        try:
            document = Document.load(path)
            self.install_document(document, path)
            self.statusBar().showMessage("Đã mở: " + path, 6000)
        except Exception as exc:
            QMessageBox.warning(self, "Không mở được dự án", str(exc))

    def save_project(self, save_as=False):
        # QAction/QPushButton pass a bool for checked; it means normal Save.
        if not self.commit_inspector_edits():
            return False
        path = None if save_as else self.path
        if not path:
            safe_name = "".join(c for c in self.document.title if c not in '<>:"/\\|?*').strip() or "du-an"
            path, _ = QFileDialog.getSaveFileName(self, "Lưu dự án", safe_name + ".pcut", "Paper Cut Studio (*.pcut)")
            if not path:
                return False
        if not str(path).lower().endswith(".pcut"):
            path += ".pcut"
        try:
            self.document.validate()
            self.document.save(path)
            self.path = path
            self.dirty = False
            self.update_title()
            self.statusBar().showMessage("Đã lưu dự án và toàn bộ ảnh: " + path, 7000)
            return True
        except Exception as exc:
            QMessageBox.warning(self, "Không lưu được dự án", str(exc))
            return False

    def export_video(self):
        if self.worker and self.worker.isRunning():
            return
        path, _ = QFileDialog.getSaveFileName(self, "Xuất video MP4", "paper-cut-video.mp4", "Video MP4 (*.mp4)")
        if not path:
            return
        if not path.lower().endswith(".mp4"):
            path += ".mp4"
        self.start_export(path)

    def start_export(self, path):
        self.stop_play()
        self.last_export_result = None
        self.worker = ExportWorker(self.document, path, self)
        self.export_dialog = ExportDialog(self.worker, self)
        self.worker.succeeded.connect(self.export_done)
        self.worker.failed.connect(self.export_failed)
        self.worker.cancelled.connect(self.export_cancelled)
        self.export_dialog.show()
        self.worker.start()

    def export_done(self, path):
        self.last_export_result = ("ok", path)
        self.export_dialog.accept()
        self.statusBar().showMessage("Đã xuất MP4: " + path)
        box = QMessageBox(self)
        box.setWindowTitle("Video đã sẵn sàng")
        box.setText("Đã xuất video MP4 thành công.")
        box.setInformativeText(path)
        open_button = box.addButton("Mở thư mục", QMessageBox.ButtonRole.ActionRole)
        box.addButton(QMessageBox.StandardButton.Ok)
        box.exec()
        if box.clickedButton() == open_button:
            QDesktopServices.openUrl(QUrl.fromLocalFile(str(Path(path).parent)))

    def export_failed(self, message):
        self.last_export_result = ("error", message)
        self.export_dialog.accept()
        QMessageBox.warning(self, "Xuất video thất bại", message)

    def export_cancelled(self):
        self.last_export_result = ("cancelled", "")
        self.export_dialog.accept()
        self.statusBar().showMessage("Đã hủy xuất. Tệp có sẵn không bị thay đổi.", 8000)

    def show_help(self):
        QMessageBox.information(self, "Hướng dẫn nhanh", "1. Mở cảnh mẫu trong Thư viện hoặc thêm PNG của bạn.\n2. Chọn 16:9 / 9:16 ở phía trên vùng xem trước.\n3. Chọn lớp rồi chỉnh chuyển động, biên độ, chu kỳ và tâm xoay; Xoay vòng là 360° mỗi chu kỳ.\n4. Kéo hình để di chuyển; dùng Thuộc tính để chỉnh kích thước. Các ô số chỉ chỉnh được sau khi click vào ô; cuộn chuột không làm đổi giá trị khi ô đang khóa.\n5. Mở tab Hiệu ứng để chỉnh độ sáng, nhấp nháy, thở/quét ánh sáng, halo và xuất hiện mềm; có preset ánh vàng, ánh nến, trăng dịu.\n6. Chỉnh Máy quay và độ dài (0.1–3600 giây).\n7. Trong phần Định dạng, chọn tệp âm thanh hoặc nhập URL HTTP(S), rồi đặt Bắt đầu audio nếu muốn có đoạn im lặng đầu video. Tổng thời lượng video bằng thời gian chờ cộng thời lượng âm thanh.\n8. Space để phát/dừng; bấm Dòng thời gian để tua cả hình và âm thanh.\n9. Lưu dự án .pcut và Xuất MP4.\n\nCảnh mẫu có bố cục riêng cho khung dọc 9:16.\nĐổi khung giữ thông số chuyển động và tỉ lệ các lớp ảnh.\nDự án chứa toàn bộ ảnh nên có thể chuyển sang máy khác.\nÂm thanh được phát trong preview và ghép vào MP4 bằng FFmpeg; URL cần có kết nối mạng lúc đọc và xuất.\nDự án cũ vẫn mở được; tệp lưu mới dùng định dạng phiên bản 2.\nCtrl+Z: hoàn tác · Ctrl+S: lưu · Ctrl+E: xuất MP4.")

    def closeEvent(self, event):
        if self.worker and self.worker.isRunning():
            self.export_dialog.show()
            event.ignore()
        elif self.confirm_discard():
            self.stop_play()
            self._cleanup_audio_preview()
            event.accept()
        else:
            event.ignore()
