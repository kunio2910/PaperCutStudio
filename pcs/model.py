from __future__ import annotations

import base64
import copy
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import uuid
from dataclasses import asdict, dataclass, field, fields

from PySide6.QtCore import QBuffer, QByteArray, QIODevice, QRect, QRectF, Qt
from PySide6.QtGui import QImage, QImageReader, QPainter, QPainterPath

WIDTH, HEIGHT = 1600, 900
MIN_DURATION = 0.1
MAX_DURATION = 3600
MAX_IMAGE_PIXELS = 24_000_000
QImageReader.setAllocationLimit(512)


def resource_path(name: str) -> Path:
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
    return root / "assets" / name


def encode_image(image: QImage) -> str:
    if image.isNull():
        raise ValueError("Ảnh trống hoặc không được hỗ trợ.")
    array = QByteArray()
    buffer = QBuffer(array)
    buffer.open(QIODevice.OpenModeFlag.WriteOnly)
    if not image.save(buffer, "PNG"):
        raise ValueError("Không thể chuyển ảnh sang PNG.")
    return base64.b64encode(bytes(array)).decode("ascii")


def decode_image(data: str) -> QImage:
    try:
        raw = base64.b64decode(data, validate=True)
    except (ValueError, TypeError) as exc:
        raise ValueError("Dữ liệu ảnh trong dự án không hợp lệ.") from exc
    image = QImage.fromData(raw)
    if image.isNull() or image.width() * image.height() > MAX_IMAGE_PIXELS:
        raise ValueError("Ảnh không hợp lệ hoặc lớn hơn 24 megapixel.")
    return image


def read_image(path: str | Path) -> QImage:
    reader = QImageReader(str(path))
    reader.setAutoTransform(True)
    size = reader.size()
    if size.width() * size.height() > MAX_IMAGE_PIXELS:
        raise ValueError("Hãy chọn ảnh nhỏ hơn 24 megapixel.")
    image = reader.read()
    if image.isNull():
        raise ValueError("Không đọc được ảnh: " + reader.errorString())
    return image


@dataclass
class Layer:
    name: str
    image: str
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    x: float = 800
    y: float = 450
    width: float = 400
    height: float = 300
    rotation: float = 0
    opacity: float = 1
    visible: bool = True
    motion: str = "still"
    amplitude: float = 2
    period: float = 4
    phase: float = 0
    loop: bool = True
    anchor: str = "bottom"
    depth: float = 0.5
    shadow: bool = False
    start: float = 0
    end: float = 30
    template_slot: str = ""
    fit: str = "stretch"
    # Visual effects are kept per layer so they survive project round-trips.
    brightness: float = 0
    flicker: str = "off"
    flicker_intensity: float = 0
    flicker_speed: float = 1
    glow_enabled: bool = False
    glow_color: str = "#ffd76a"
    glow_radius: float = 18
    glow_strength: float = 0
    appearance: str = "none"
    appearance_duration: float = 0
    path_x: float = -300
    path_y: float = -200
    path_bend: float = 120
    exit_x: float = 300
    exit_y: float = 0
    hold_time: float = 2
    shadow_angle: float = 55
    shadow_distance: float = 7
    shadow_blur: float = 0
    shadow_opacity: float = .28
    rays: float = 0
    rays_angle: float = 70
    rays_width: float = 45
    particles: float = 0
    particle_size: float = 3
    particle_speed: float = 12
    fog: float = 0
    color_shift: float = 0
    color_from: str = "#304f99"
    color_to: str = "#ffd76a"
    position_locked: bool = False
    effect_preset: str = "custom"


@dataclass
class Document:
    title: str = "Ngôi nhà trong gió"
    duration: float = 30
    audio_source: str = ""
    audio_data: str = ""
    audio_mime: str = ""
    audio_duration: float = 0.0
    audio_start: float = 0.0
    fps: int = 30
    output_width: int = 1920
    zoom: float = 6
    camera: str = "in"
    aspect_ratio: str = "16:9"
    layers: list[Layer] = field(default_factory=list)

    @property
    def canvas_size(self) -> tuple[int, int]:
        return (900, 1600) if self.aspect_ratio == "9:16" else (1600, 900)

    @property
    def output_size(self) -> tuple[int, int]:
        a, b = self.canvas_size
        return self.output_width, self.output_width * b // a

    @property
    def resolutions(self) -> tuple[tuple[int, int], ...]:
        return ((1080, 1920), (720, 1280), (360, 640)) if self.aspect_ratio == "9:16" else ((1920, 1080), (1280, 720), (640, 360))

    def change_aspect_ratio(self, ratio: str) -> None:
        if ratio not in ("16:9", "9:16"):
            raise ValueError("Chỉ hỗ trợ khung ngang 16:9 và khung dọc 9:16.")
        if ratio == self.aspect_ratio:
            return
        old_width, old_height = self.canvas_size
        old_resolution = next((i for i, size in enumerate(self.resolutions) if size[0] == self.output_width), 0)
        has_template = any(layer.template_slot for layer in self.layers)
        old_template = {layer.template_slot: layer for layer in sample_document(aspect_ratio=self.aspect_ratio).layers} if has_template else {}
        new_template = {layer.template_slot: layer for layer in sample_document(aspect_ratio=ratio).layers} if has_template else {}
        self.aspect_ratio = ratio
        new_width, new_height = self.canvas_size
        self.output_width = self.resolutions[old_resolution][0]
        # Keep image proportions and normalize positions. Template pieces have
        # composed portrait placements while preserving the user's motion edits.
        for layer in self.layers:
            before = old_template.get(layer.template_slot)
            after = new_template.get(layer.template_slot)
            if before and after:
                layer.x = after.x + (layer.x - before.x) * new_width / old_width
                layer.y = after.y + (layer.y - before.y) * new_height / old_height
                layer.width = after.width * layer.width / before.width
                layer.height = after.height * layer.height / before.height
                if layer.template_slot == "background":
                    layer.image = after.image
                    layer.fit = "cover"
            else:
                layer.x *= new_width / old_width
                layer.y *= new_height / old_height

    def clone(self) -> Document:
        return copy.deepcopy(self)

    def to_dict(self) -> dict:
        return {"format": "paper-cut-studio", "version": 2, **asdict(self)}

    def save(self, path: str | Path) -> None:
        target = Path(path)
        fd, temporary = tempfile.mkstemp(prefix=".pcs-", suffix=".tmp", dir=target.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(self.to_dict(), stream, ensure_ascii=False, separators=(",", ":"))
            os.replace(temporary, target)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

    @classmethod
    def load(cls, path: str | Path) -> Document:
        if Path(path).stat().st_size > 250_000_000:
            raise ValueError("Dự án vượt quá 250 MB.")
        with open(path, encoding="utf-8") as stream:
            data = json.load(stream)
        if not isinstance(data, dict) or data.get("format") != "paper-cut-studio" or data.get("version") not in (1, 2):
            raise ValueError("Đây không phải dự án Paper Cut Studio phiên bản 1 hoặc 2.")
        permitted = {f.name for f in fields(cls)} - {"layers"}
        document = cls(**{key: value for key, value in data.items() if key in permitted})
        layer_fields = {f.name for f in fields(Layer)}
        raw_layers = data.get("layers", [])
        if not isinstance(raw_layers, list) or len(raw_layers) > 150:
            raise ValueError("Dự án có tối đa 150 lớp.")
        for raw in raw_layers:
            if not isinstance(raw, dict):
                raise ValueError("Lớp ảnh không hợp lệ.")
            layer = Layer(**{key: value for key, value in raw.items() if key in layer_fields})
            if not isinstance(layer.image, str) or len(layer.image) > 70_000_000:
                raise ValueError("Dữ liệu ảnh quá lớn.")
            decode_image(layer.image)
            document.layers.append(layer)
        if data["version"] == 1:
            # Recognize only identical bundled images when migrating v0.1 files.
            known = {layer.image: layer.template_slot for layer in sample_document().layers}
            for layer in document.layers:
                layer.template_slot = known.get(layer.image, "")
                if layer.template_slot == "background":
                    layer.fit = "cover"
        document.validate()
        return document

    def validate(self) -> None:
        def numeric(value, lo, hi, name):
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value) or not lo <= value <= hi:
                raise ValueError("Thông số không hợp lệ: " + name)
        if not isinstance(self.title, str) or len(self.title) > 200:
            raise ValueError("Tên dự án không hợp lệ.")
        numeric(self.duration, MIN_DURATION, MAX_DURATION, "độ dài")
        if not isinstance(self.audio_source, str) or len(self.audio_source) > 4096:
            raise ValueError("Nguồn âm thanh không hợp lệ.")
        if not isinstance(self.audio_data, str) or len(self.audio_data) > 120_000_000:
            raise ValueError("Dữ liệu âm thanh nhúng không hợp lệ.")
        if not isinstance(self.audio_mime, str) or len(self.audio_mime) > 120:
            raise ValueError("Định dạng âm thanh không hợp lệ.")
        if self.audio_source.startswith("embedded://") and not self.audio_data:
            raise ValueError("Nguồn âm thanh nhúng không có dữ liệu.")
        numeric(self.audio_duration, 0, MAX_DURATION, "độ dài âm thanh")
        numeric(self.audio_start, 0, MAX_DURATION, "thời điểm bắt đầu âm thanh")
        if self.audio_source and self.audio_duration and self.audio_start + self.audio_duration > MAX_DURATION:
            raise ValueError("Âm thanh cộng thời gian chờ vượt quá giới hạn 3600 giây.")
        if self.aspect_ratio not in ("16:9", "9:16"):
            raise ValueError("Tỉ lệ khung hình không được hỗ trợ.")
        if type(self.fps) is not int or self.fps not in (24, 25, 30, 60) or type(self.output_width) is not int or self.output_width not in tuple(size[0] for size in self.resolutions):
            raise ValueError("Định dạng xuất không được hỗ trợ.")
        if self.camera not in ("in", "out", "still", "pan_left", "pan_right", "pan_up", "pan_down"):
            raise ValueError("Chuyển động máy quay không hợp lệ.")
        numeric(self.zoom, 0, 30, "máy quay")
        ids = set()
        for layer in self.layers:
            if not isinstance(layer.name, str) or len(layer.name) > 200 or not isinstance(layer.id, str) or layer.id in ids:
                raise ValueError("Tên hoặc mã lớp không hợp lệ.")
            ids.add(layer.id)
            for key, lo, hi in (("x", -3200, 4800), ("y", -3200, 4800), ("width", 1, 6400), ("height", 1, 6400), ("rotation", -360, 360), ("opacity", 0, 1), ("amplitude", 0, 500), ("period", .1, MAX_DURATION), ("phase", -1000, 1000), ("depth", 0, 1), ("start", 0, MAX_DURATION), ("end", 0, MAX_DURATION), ("brightness", -100, 100), ("flicker_intensity", 0, 100), ("flicker_speed", .1, 20), ("glow_radius", 0, 160), ("glow_strength", 0, 1), ("appearance_duration", 0, MAX_DURATION)):
                numeric(getattr(layer, key), lo, hi, key)
            if layer.start > layer.end:
                raise ValueError("Thời điểm kết thúc lớp phải sau thời điểm bắt đầu.")
            if layer.motion not in ("still", "sway", "drift", "float", "pop", "spin", "curve", "enter_exit", "parallax", "wing_left", "wing_right") or layer.anchor not in ("bottom", "center", "top"):
                raise ValueError("Chuyển động hoặc tâm xoay không hợp lệ.")
            if layer.fit not in ("stretch", "cover") or not isinstance(layer.template_slot, str) or len(layer.template_slot) > 100:
                raise ValueError("Bố cục lớp không hợp lệ.")
            if layer.flicker not in ("off", "soft", "strong", "breath", "sweep"):
                raise ValueError("Kiểu nhấp nháy không hợp lệ.")
            if layer.appearance not in ("none", "soft", "wipe_down", "wipe_right", "radial"):
                raise ValueError("Kiểu xuất hiện không hợp lệ.")
            if not isinstance(layer.glow_color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", layer.glow_color):
                raise ValueError("Màu tỏa sáng không hợp lệ.")
            if not all(isinstance(v, bool) for v in (layer.visible, layer.loop, layer.shadow, layer.glow_enabled, layer.position_locked)):
                raise ValueError("Trạng thái lớp không hợp lệ.")
            if layer.effect_preset not in ("custom", "angel", "descent", "candle", "moon", "sweep", "soft"):
                raise ValueError("Preset hiệu ứng không hợp lệ.")
            for key, lo, hi in (("path_x", -6400, 6400), ("path_y", -6400, 6400), ("path_bend", -3200, 3200), ("exit_x", -6400, 6400), ("exit_y", -6400, 6400), ("hold_time", 0, MAX_DURATION), ("shadow_angle", -360, 360), ("shadow_distance", 0, 200), ("shadow_blur", 0, 80), ("shadow_opacity", 0, 1), ("rays", 0, 100), ("rays_angle", -360, 360), ("rays_width", 1, 160), ("particles", 0, 200), ("particle_size", .5, 30), ("particle_speed", 0, 200), ("fog", 0, 100), ("color_shift", 0, 100)):
                numeric(getattr(layer, key), lo, hi, key)
            for color in (layer.color_from, layer.color_to):
                if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
                    raise ValueError("Màu chuyển sắc không hợp lệ.")


def image_layer(name: str, image: QImage, x: float, y: float, width: float, height: float, **kwargs) -> Layer:
    return Layer(name=name, image=encode_image(image), x=x, y=y, width=width, height=height, **kwargs)


def sample_document(animated: bool = True, aspect_ratio: str = "16:9") -> Document:
    document = Document(aspect_ratio=aspect_ratio, output_width=1080 if aspect_ratio == "9:16" else 1920)
    plate = resource_path("background.png")
    sheet = resource_path("cutouts.png")
    if not animated or not plate.exists() or not sheet.exists():
        original = read_image(resource_path("original.png"))
        width, height = document.canvas_size
        scale = min(width / original.width(), height / original.height())
        document.layers = [image_layer("Cảnh gốc", original, width / 2, height / 2, original.width() * scale, original.height() * scale, depth=0)]
        return document
    background = read_image(plate)
    atlas = read_image(sheet)
    document.layers.append(image_layer("Bối cảnh · ngôi nhà và đồi", background, 800, 450, WIDTH, HEIGHT, depth=0, template_slot="background", fit="cover"))
    # Normalized regions match the generated transparent animation sheet.
    regions = [
        ("Mây trái", (0, 0, .28, .235), "drift", 22, 38, "center", .05),
        ("Mây giữa", (.42, 0, .23, .235), "drift", 15, 45, "center", .05),
        ("Mây phải", (.70, 0, .30, .235), "drift", 20, 50, "center", .05),
        ("Cây", (.015, .215, .32, .51), "sway", .8, 6, "bottom", .4),
        ("Hoa tiền cảnh trái", (0, .625, .33, .375), "sway", 2, 4, "bottom", 1),
        ("Hoa tiền cảnh phải", (.74, .59, .26, .41), "sway", 2, 4.8, "bottom", 1),
    ]
    for i, (name, rect, motion, amplitude, period, anchor, depth) in enumerate(regions):
        x, y, w, h = rect
        # Clip intersecting bounding boxes into two separate paper groups at runtime.
        # These masks isolate the supplied transparent sheet; they do not generate images.
        source = atlas
        if name in ("Cây", "Hoa tiền cảnh trái"):
            isolated = QImage(atlas.size(), QImage.Format.Format_ARGB32_Premultiplied)
            isolated.fill(Qt.GlobalColor.transparent)
            mask = QPainterPath()
            mask.setFillRule(Qt.FillRule.WindingFill)
            aw, ah = atlas.width(), atlas.height()
            if name == "Cây":
                mask.addRect(QRectF(0, .215 * ah, .34 * aw, .395 * ah))
                mask.addRect(QRectF(.115 * aw, .60 * ah, .10 * aw, .13 * ah))
            else:
                mask.addRect(QRectF(0, .625 * ah, .112 * aw, .375 * ah))
                mask.addRect(QRectF(.112 * aw, .765 * ah, .218 * aw, .235 * ah))
            painter = QPainter(isolated)
            painter.setClipPath(mask)
            painter.drawImage(0, 0, atlas)
            painter.end()
            source = isolated
        crop = source.copy(QRect(round(x * atlas.width()), round(y * atlas.height()), round(w * atlas.width()), round(h * atlas.height())))
        document.layers.append(image_layer(name, crop, (x + w / 2) * WIDTH, (y + h / 2) * HEIGHT, w * WIDTH, h * HEIGHT, motion=motion, amplitude=amplitude, period=period, anchor=anchor, depth=depth, phase=i * .27, template_slot=f"piece-{i}"))
    if aspect_ratio == "9:16":
        portrait = resource_path("background-portrait.png")
        document.layers[0].image = encode_image(read_image(portrait if portrait.exists() else plate))
        document.layers[0].x, document.layers[0].y = 450, 800
        document.layers[0].width, document.layers[0].height = 900, 1600
        placements = [(170, 150, .70), (620, 325, .65), (715, 110, .60),
                      (135, 1085, .70), (160, 1450, .70), (755, 1440, .76)]
        for layer, (x, y, scale) in zip(document.layers[1:], placements):
            layer.x, layer.y = x, y
            layer.width *= scale
            layer.height *= scale
    return document
