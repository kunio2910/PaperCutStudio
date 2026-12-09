from __future__ import annotations

import math

from PySide6.QtCore import QEvent, QPointF, QRect, QRectF, QSize, Qt, Signal
from PySide6.QtGui import QColor, QFont, QPainter, QPen, QPolygonF
from PySide6.QtWidgets import QStyledItemDelegate, QStyleOptionViewItem, QWidget

from .model import Document, WIDTH, HEIGHT
from .render import Renderer, layer_transform


LAYER_LOCK_ROLE = int(Qt.ItemDataRole.UserRole) + 1


class LayerLockDelegate(QStyledItemDelegate):
    """Keep native row editing/dragging while reserving a small lock target."""

    lock_clicked = Signal(str)

    @staticmethod
    def lock_rect(rect):
        return QRect(rect.right() - 21, rect.center().y() - 9, 20, 18)

    def paint(self, painter, option, index):
        content_option = QStyleOptionViewItem(option)
        content_option.rect.adjust(0, 0, -23, 0)
        super().paint(painter, content_option, index)
        locked = bool(index.data(LAYER_LOCK_ROLE))
        painter.save()
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        rect = self.lock_rect(option.rect)
        painter.translate(rect.x(), rect.y())
        painter.setPen(QPen(QColor("#ba821c" if locked else "#85877e"), 1.45))
        painter.setBrush(QColor("#ffe39a" if locked else "#d5d5ce"))
        painter.drawRoundedRect(QRectF(4, 8, 12, 8), 2, 2)
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawArc(QRectF(6 if locked else 3, 2, 8, 10), 0, 180 * 16)
        painter.drawLine(QPointF(6 if locked else 3, 7), QPointF(6 if locked else 3, 9))
        painter.drawLine(QPointF(14 if locked else 11, 7), QPointF(14 if locked else 11, 9))
        painter.drawPoint(QPointF(10, 12))
        painter.restore()

    def editorEvent(self, event, model, option, index):
        if event.type() in (QEvent.Type.MouseButtonPress, QEvent.Type.MouseButtonRelease, QEvent.Type.MouseButtonDblClick) and event.button() == Qt.MouseButton.LeftButton and self.lock_rect(option.rect).contains(event.position().toPoint()):
            if event.type() == QEvent.Type.MouseButtonRelease:
                self.lock_clicked.emit(index.data(Qt.ItemDataRole.UserRole))
            return True
        return super().editorEvent(event, model, option, index)


class Preview(QWidget):
    selected = Signal(str)
    drag_started = Signal()
    moved = Signal(str, float, float)

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.document = Document()
        self.renderer = Renderer()
        self.time = 0.0
        self.selection = ""
        self.dragging = False
        self.last_point = QPointF()
        self.setMinimumSize(320, 180)
        self.setMouseTracking(True)
        self.setAccessibleName("Xem trước và kéo các lớp giấy")

    def sizeHint(self):
        return QSize(900, 506)

    def stage(self):
        canvas_width, canvas_height = self.document.canvas_size
        width = max(1, min(self.width() - 24, (self.height() - 24) * canvas_width / canvas_height))
        height = width * canvas_height / canvas_width
        return QRectF((self.width() - width) / 2, (self.height() - height) / 2, width, height)

    def scene_point(self, position):
        stage = self.stage()
        canvas_width, canvas_height = self.document.canvas_size
        return QPointF((position.x() - stage.x()) / stage.width() * canvas_width,
                       (position.y() - stage.y()) / stage.height() * canvas_height)

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.fillRect(self.rect(), QColor("#eeeae3"))
        stage = self.stage()
        canvas_width, canvas_height = self.document.canvas_size
        painter.setClipRect(stage)
        painter.translate(stage.x(), stage.y())
        painter.scale(stage.width() / canvas_width, stage.height() / canvas_height)
        self.renderer.draw(painter, self.document, self.time)
        layer = next((l for l in self.document.layers if l.id == self.selection), None)
        if layer and layer.visible and layer.start <= self.time <= layer.end:
            painter.setWorldTransform(layer_transform(self.document, layer, self.time), True)
            pen = QPen(QColor("#fdfcf7"), 1.8 * canvas_width / stage.width(), Qt.PenStyle.DashLine)
            painter.setPen(pen)
            painter.setBrush(Qt.BrushStyle.NoBrush)
            rect = QRectF(-layer.width / 2, -layer.height / 2, layer.width, layer.height)
            painter.drawRect(rect)
            handle = 6 * canvas_width / stage.width()
            painter.setBrush(QColor("#768d50"))
            painter.setPen(QPen(QColor("#ffffff"), canvas_width / stage.width()))
            for p in (rect.topLeft(), rect.topRight(), rect.bottomLeft(), rect.bottomRight()):
                painter.drawRect(QRectF(p.x() - handle / 2, p.y() - handle / 2, handle, handle))
        painter.end()

    def mousePressEvent(self, event):
        if event.button() != Qt.MouseButton.LeftButton:
            return
        self.setFocus(Qt.FocusReason.MouseFocusReason)
        stage = self.stage()
        if not stage.contains(event.position()):
            self.selected.emit("")
            self.dragging = False
            return
        point = self.scene_point(event.position())
        found = self.renderer.hit_test(self.document, self.time, point)
        if found:
            self.selected.emit(found)
            layer = next((l for l in self.document.layers if l.id == found), None)
            if layer is None or layer.position_locked:
                self.dragging = False
                return
            self.dragging = True
            self.last_point = point
            self.drag_started.emit()
            self.setCursor(Qt.CursorShape.ClosedHandCursor)
        else:
            self.selected.emit("")
            self.dragging = False

    def mouseMoveEvent(self, event):
        if self.dragging:
            layer = next((l for l in self.document.layers if l.id == self.selection), None)
            if layer is None or layer.position_locked:
                self.dragging = False
                self.setCursor(Qt.CursorShape.ArrowCursor)
                return
            point = self.scene_point(event.position())
            delta = point - self.last_point
            # Account for camera magnification so dragging follows the pointer.
            progress = self.time / self.document.duration
            ease = progress * progress * (3 - 2 * progress)
            scale = 1 + self.document.zoom / 100 * (ease if self.document.camera == "in" else 1 - ease if self.document.camera == "out" else 0)
            self.moved.emit(self.selection, delta.x() / scale, delta.y() / scale)
            self.last_point = point

    def mouseReleaseEvent(self, event):
        self.dragging = False
        self.setCursor(Qt.CursorShape.ArrowCursor)


class Timeline(QWidget):
    seek = Signal(float)
    selected = Signal(str)

    def __init__(self, parent=None):
        super().__init__(parent)
        self.document = Document()
        self.time = 0
        self.selection = ""
        self.offset = 0
        self.setMinimumHeight(178)
        self.setMaximumHeight(230)
        self.setAccessibleName("Dòng thời gian · bấm để tua")

    def track_layers(self):
        return list(reversed(self.document.layers))

    def metrics(self):
        return 174, max(100, self.width() - 198), 35, 24

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.fillRect(self.rect(), QColor("#fbf8f2"))
        x, width, top, rowh = self.metrics()
        painter.setFont(QFont("Segoe UI", 9))
        painter.setPen(QColor("#7a786e"))
        duration = self.document.duration
        step = max(1, math.ceil(duration / 7))
        for tick in range(0, math.ceil(duration) + 1, step):
            tx = x + tick / duration * width
            painter.drawText(QRectF(tx - 15, 0, 45, 22), Qt.AlignmentFlag.AlignCenter, f"{tick}s")
            painter.setPen(QColor("#e2ddd1"))
            painter.drawLine(QPointF(tx, 27), QPointF(tx, self.height()))
            painter.setPen(QColor("#7a786e"))
        colors = ["#a3b58d", "#d9b76c", "#a7c8df", "#c0aecb"]
        visible_count = max(1, (self.height() - top - rowh) // rowh)
        layers = self.track_layers()
        for i, layer in enumerate(layers[self.offset:self.offset + visible_count]):
            yy = top + i * rowh
            if layer.id == self.selection:
                painter.fillRect(QRectF(0, yy - 3, self.width(), rowh), QColor("#edf0e3"))
            painter.setPen(QColor("#55584c" if layer.visible else "#a6a499"))
            name = layer.name if len(layer.name) < 23 else layer.name[:21] + "…"
            painter.drawText(QRectF(15, yy - 3, 154, 22), Qt.AlignmentFlag.AlignVCenter, name)
            start = x + min(duration, layer.start) / duration * width
            end = x + min(duration, layer.end) / duration * width
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(QColor(colors[i % len(colors)] if layer.visible else "#dedcd5"))
            painter.drawRoundedRect(QRectF(start, yy, max(1, end - start), 15), 5, 5)
        yy = self.height() - rowh
        painter.setPen(QColor("#55584c"))
        painter.drawText(QRectF(15, yy - 3, 150, 22), Qt.AlignmentFlag.AlignVCenter, "Máy quay")
        painter.setBrush(QColor("#c0aecb"))
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawRoundedRect(QRectF(x, yy, width, 15), 5, 5)
        painter.setPen(QPen(QColor("#8a7099"), 1))
        painter.setBrush(QColor("#fffdf9"))
        for value in (0.015, .985):
            px = x + value * width
            painter.drawPolygon(QPolygonF([QPointF(px, yy + 2), QPointF(px + 5, yy + 7), QPointF(px, yy + 12), QPointF(px - 5, yy + 7)]))
        px = x + self.time / duration * width
        painter.setPen(QPen(QColor("#c3603f"), 2))
        painter.drawLine(QPointF(px, 24), QPointF(px, self.height()))
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor("#c3603f"))
        painter.drawPolygon(QPolygonF([QPointF(px - 5, 22), QPointF(px + 5, 22), QPointF(px, 29)]))
        painter.end()

    def mousePressEvent(self, event):
        x, width, top, rowh = self.metrics()
        if event.position().x() >= x:
            self.seek.emit(max(0, min(self.document.duration, (event.position().x() - x) / width * self.document.duration)))
        if event.position().y() >= top:
            index = int((event.position().y() - top) // rowh) + self.offset
            layers = self.track_layers()
            visible_count = max(1, (self.height() - top - rowh) // rowh)
            if index < min(len(layers), self.offset + visible_count):
                self.selected.emit(layers[index].id)

    def mouseMoveEvent(self, event):
        if event.buttons() & Qt.MouseButton.LeftButton:
            x, width, *_ = self.metrics()
            self.seek.emit(max(0, min(self.document.duration, (event.position().x() - x) / width * self.document.duration)))

    def wheelEvent(self, event):
        count = max(1, (self.height() - 35 - 24) // 24)
        self.offset = max(0, min(max(0, len(self.document.layers) - count), self.offset - (1 if event.angleDelta().y() > 0 else -1)))
        self.update()
