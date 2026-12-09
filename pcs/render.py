from __future__ import annotations

import base64
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlparse

import imageio_ffmpeg
from PySide6.QtCore import QRectF, QPointF, Qt
from PySide6.QtGui import QColor, QImage, QLinearGradient, QRadialGradient, QPainter, QPainterPath, QPolygonF, QTransform

from .model import Document, Layer, MAX_DURATION, MIN_DURATION, WIDTH, HEIGHT, decode_image


_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")


def _is_http_url(source: str) -> bool:
    parsed = urlparse(source)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def materialize_audio_source(document: Document, directory: str | Path | None = None) -> str:
    """Return a playable path for embedded web audio or the original source."""
    source = str(document.audio_source or "").strip()
    if not document.audio_data:
        return source
    suffix = Path(urlparse(source).path).suffix or ".bin"
    fd, temporary = tempfile.mkstemp(prefix=".pcs-embedded-audio-", suffix=suffix, dir=directory)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(base64.b64decode(document.audio_data, validate=True))
    except Exception as exc:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise ValueError("Dữ liệu âm thanh nhúng không hợp lệ.") from exc
    return temporary


def _ffmpeg_failure(result: subprocess.CompletedProcess, source: str) -> ValueError:
    details = (result.stderr or result.stdout or "").strip().splitlines()
    detail = details[-1] if details else "không rõ nguyên nhân"
    return ValueError(f"Không đọc được âm thanh '{source}': {detail}")


def probe_audio_duration(source: str | Path) -> float:
    """Return the duration of the first audio stream in a local file or HTTP(S) URL."""
    source = str(source).strip()
    if not source:
        raise ValueError("Chưa chọn nguồn âm thanh.")
    if not _is_http_url(source) and not Path(source).is_file():
        raise ValueError("Không tìm thấy tệp âm thanh: " + source)
    command = [
        imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-nostdin", "-i", source,
        "-map", "0:a:0", "-f", "null", "-",
    ]
    result = subprocess.run(command, capture_output=True, text=True, errors="replace", timeout=120)
    match = _DURATION_RE.search((result.stderr or "") + "\n" + (result.stdout or ""))
    if result.returncode != 0 or not match:
        raise _ffmpeg_failure(result, source)
    hours, minutes, seconds = match.groups()
    duration = int(hours) * 3600 + int(minutes) * 60 + float(seconds)
    if not MIN_DURATION <= duration <= MAX_DURATION:
        raise ValueError(f"Độ dài âm thanh phải từ {MIN_DURATION:g} đến {MAX_DURATION:g} giây.")
    return duration


def _run_ffmpeg(command: list[str], cancel: threading.Event | None = None) -> None:
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
    )
    while process.poll() is None:
        if cancel and cancel.is_set():
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            raise ExportCancelled()
        time.sleep(.1)
    stderr = ""
    if process.stderr:
        stderr = process.stderr.read()
        process.stderr.close()
    if process.returncode != 0:
        lines = stderr.strip().splitlines()
        detail = lines[-1] if lines else "không rõ nguyên nhân"
        raise RuntimeError("FFmpeg không thể ghép âm thanh: " + detail)


def _sync_document_to_audio(document: Document, source: str | None = None) -> None:
    if not document.audio_source:
        return
    owned_source = source is None and bool(document.audio_data)
    source = source or materialize_audio_source(document)
    try:
        duration = probe_audio_duration(source)
    finally:
        if owned_source and source and os.path.exists(source):
            os.unlink(source)
    if document.audio_start + duration > MAX_DURATION:
        raise ValueError("Âm thanh cộng thời gian chờ vượt quá giới hạn 3600 giây.")
    previous = document.duration
    document.audio_duration = duration
    document.duration = document.audio_start + duration
    for layer in document.layers:
        if abs(layer.end - previous) < .001:
            layer.end = duration
        layer.start = min(layer.start, duration)
        layer.end = max(layer.start, min(layer.end, duration))


def layer_transform(document: Document, layer: Layer, time: float) -> QTransform:
    canvas_width, canvas_height = document.canvas_size
    progress = min(1, max(0, time / document.duration))
    ease = progress * progress * (3 - 2 * progress)
    camera = 1 + document.zoom / 100 * (ease if document.camera == "in" else 1 - ease if document.camera == "out" else 0)
    local_time = max(0, time - layer.start)
    cycle = local_time / layer.period
    if not layer.loop:
        cycle = min(1, cycle)
    wave = math.sin(cycle * 2 * math.pi + layer.phase)
    dx = dy = angle = 0
    scale = 1
    if layer.motion == "sway":
        angle = layer.amplitude * wave
    elif layer.motion == "drift":
        dx = layer.amplitude * wave
    elif layer.motion == "float":
        dy = layer.amplitude * wave
    elif layer.motion == "pop":
        pop_time = local_time % layer.period if layer.loop else local_time
        fraction = min(1, pop_time / min(layer.period, 2))
        scale = .01 + .99 * (1 - (1 - fraction) ** 3)
    elif layer.motion == "spin":
        angle = 360 * cycle + math.degrees(layer.phase)
    elif layer.motion == "curve":
        u = min(1, local_time / layer.period)
        if layer.loop:
            u = (1 - math.cos(2 * math.pi * cycle)) / 2
        u = u * u * (3 - 2 * u)
        dx = layer.path_x * (1 - u)
        dy = layer.path_y * (1 - u) - 4 * layer.path_bend * u * (1 - u)
    elif layer.motion == "enter_exit":
        span = 2 * layer.period + layer.hold_time
        t = local_time % span if layer.loop else local_time
        if t < layer.period:
            u = t / layer.period
            u = u * u * (3 - 2 * u)
            dx, dy = layer.path_x * (1-u), layer.path_y * (1-u)
        elif t > layer.period + layer.hold_time:
            u = min(1, (t-layer.period-layer.hold_time) / layer.period)
            u = u*u*(3-2*u)
            dx, dy = layer.exit_x*u, layer.exit_y*u
    elif layer.motion == "parallax":
        dx = layer.amplitude * wave * layer.depth
    elif layer.motion in ("wing_left", "wing_right"):
        angle = layer.amplitude * wave * (1 if layer.motion == "wing_left" else -1)
    transform = QTransform()
    transform.translate(canvas_width / 2, canvas_height / 2)
    transform.scale(camera, camera)
    transform.translate(-canvas_width / 2, -canvas_height / 2)
    pan = document.zoom / 100 * ease
    transform.translate((1 if document.camera == "pan_right" else -1 if document.camera == "pan_left" else 0) * canvas_width * pan,
                        (1 if document.camera == "pan_down" else -1 if document.camera == "pan_up" else 0) * canvas_height * pan)
    transform.translate(layer.x + dx + (layer.x - canvas_width / 2) * (camera - 1) * layer.depth * .12,
                        layer.y + dy + (layer.y - canvas_height / 2) * (camera - 1) * layer.depth * .12)
    pivot = {"bottom": layer.height / 2, "top": -layer.height / 2, "center": 0}[layer.anchor]
    transform.translate(0, pivot)
    wing_pivot = layer.width / 2 * (1 if layer.motion == "wing_left" else -1 if layer.motion == "wing_right" else 0)
    transform.translate(wing_pivot, 0)
    transform.rotate(layer.rotation + angle)
    transform.translate(-wing_pivot, 0)
    transform.scale(scale, scale)
    transform.translate(0, -pivot)
    return transform


class Renderer:
    def __init__(self):
        self.cache: dict[str, QImage] = {}
        self.shadow_cache: dict[str, QImage] = {}
        self.glow_cache: dict[str, tuple[QImage, int]] = {}

    def image(self, layer: Layer) -> QImage:
        # Include data in the key so undo/reloaded IDs cannot use stale pixels.
        key = layer.id + str(hash(layer.image))
        if key not in self.cache:
            self.cache[key] = decode_image(layer.image).convertToFormat(QImage.Format.Format_ARGB32_Premultiplied)
        return self.cache[key]

    @staticmethod
    def _flicker_wave(layer: Layer, time: float) -> float:
        if layer.flicker not in ("soft", "strong", "breath"):
            return 0.0
        local_time = max(0.0, time - layer.start)
        phase = local_time * layer.flicker_speed * 2 * math.pi + layer.phase
        if layer.flicker == "strong":
            return 0.68 * math.sin(phase) + 0.32 * math.sin(phase * 3.0 + .4)
        return math.sin(phase)

    @classmethod
    def _brightness_value(cls, layer: Layer, time: float) -> float:
        value = layer.brightness + cls._flicker_wave(layer, time) * layer.flicker_intensity
        return min(100.0, max(-100.0, value))

    @staticmethod
    def _appearance_opacity(layer: Layer, time: float) -> float:
        if layer.appearance != "soft" or layer.appearance_duration <= 0:
            return 1.0
        progress = min(1.0, max(0.0, (time - layer.start) / layer.appearance_duration))
        return progress * progress * (3.0 - 2.0 * progress)

    def glow_image(self, layer: Layer, image: QImage) -> tuple[QImage, int]:
        radius = int(round(layer.glow_radius))
        key = f"{layer.id}:{hash(layer.image)}:{layer.glow_color}:{radius}"
        if key in self.glow_cache:
            return self.glow_cache[key]
        pad = max(1, radius)
        colored = QImage(image.size(), QImage.Format.Format_ARGB32_Premultiplied)
        colored.fill(QColor(layer.glow_color))
        mask_painter = QPainter(colored)
        mask_painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_DestinationIn)
        mask_painter.drawImage(0, 0, image)
        mask_painter.end()
        halo = QImage(image.width() + pad * 2, image.height() + pad * 2, QImage.Format.Format_ARGB32_Premultiplied)
        halo.fill(Qt.GlobalColor.transparent)
        painter = QPainter(halo)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        samples = max(10, min(28, radius * 2))
        for index in range(samples):
            angle = 2 * math.pi * index / samples
            distance = pad * .55
            painter.setOpacity(.07)
            painter.drawImage(pad + round(math.cos(angle) * distance), pad + round(math.sin(angle) * distance), colored)
        painter.setOpacity(.08)
        painter.drawImage(pad, pad, colored)
        painter.end()
        self.glow_cache[key] = (halo, pad)
        return halo, pad

    @staticmethod
    def _sweep_gradient(layer: Layer, time: float, target: QRectF) -> QLinearGradient:
        local_time = max(0.0, time - layer.start)
        position = (local_time * layer.flicker_speed) % 1.4 - .2
        center = target.left() + position * target.width()
        span = max(1.0, target.width() * .42)
        gradient = QLinearGradient(center - span, 0, center + span, 0)
        alpha = round(150 * layer.flicker_intensity / 100)
        color = QColor(255, 236, 166, alpha)
        gradient.setColorAt(0.0, QColor(255, 236, 166, 0))
        gradient.setColorAt(.5, color)
        gradient.setColorAt(1.0, QColor(255, 236, 166, 0))
        return gradient

    def draw(self, painter: QPainter, document: Document, time: float):
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        canvas_width, canvas_height = document.canvas_size
        painter.fillRect(QRectF(0, 0, canvas_width, canvas_height), QColor("#eddfbd"))
        for layer in document.layers:
            if not layer.visible or time < layer.start or time > layer.end:
                continue
            image = self.image(layer)
            painter.save()
            painter.setWorldTransform(layer_transform(document, layer, time), True)
            effective_opacity = layer.opacity * self._appearance_opacity(layer, time)
            target = QRectF(-layer.width / 2, -layer.height / 2, layer.width, layer.height)
            source = self.source_rect(layer, image)
            if layer.appearance in ("wipe_down", "wipe_right", "radial") and layer.appearance_duration > 0:
                u = min(1, max(0, (time-layer.start)/layer.appearance_duration))
                mask = QPainterPath()
                if layer.appearance == "radial":
                    radius = math.hypot(layer.width, layer.height) * u / 2
                    mask.addEllipse(QPointF(0, 0), radius, radius)
                else:
                    mask.addRect(QRectF(target.left(), target.top(), target.width() * (u if layer.appearance == "wipe_right" else 1), target.height() * (u if layer.appearance == "wipe_down" else 1)))
                painter.setClipPath(mask)
            if layer.glow_enabled and layer.glow_strength > 0 and layer.glow_radius > 0:
                glow, pad = self.glow_image(layer, image)
                glow_source = QRectF(source.x() + pad, source.y() + pad, source.width(), source.height())
                painter.save()
                painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_Screen)
                painter.setOpacity(effective_opacity * min(1.0, layer.glow_strength * 1.8))
                painter.drawImage(target, glow, glow_source)
                painter.restore()
            painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceOver)
            painter.setOpacity(effective_opacity)
            if layer.shadow:
                key = layer.id + str(hash(layer.image))
                if key not in self.shadow_cache:
                    shadow = QImage(image.size(), QImage.Format.Format_ARGB32_Premultiplied)
                    shadow.fill(QColor(66, 42, 25, 70))
                    shadow_painter = QPainter(shadow)
                    shadow_painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_DestinationIn)
                    shadow_painter.drawImage(0, 0, image)
                    shadow_painter.end()
                    self.shadow_cache[key] = shadow
                angle = math.radians(layer.shadow_angle)
                offset = QPointF(math.cos(angle)*layer.shadow_distance, math.sin(angle)*layer.shadow_distance)
                painter.save()
                painter.setOpacity(effective_opacity * layer.shadow_opacity / .28)
                if layer.shadow_blur > 0:
                    painter.setOpacity(effective_opacity * layer.shadow_opacity / .28 / 12)
                    for i in range(12):
                        a = i * math.tau / 12
                        painter.drawImage(target.translated(offset + QPointF(math.cos(a)*layer.shadow_blur/2, math.sin(a)*layer.shadow_blur/2)), self.shadow_cache[key], source)
                else:
                    painter.drawImage(target.translated(offset), self.shadow_cache[key], source)
                painter.restore()
            painter.drawImage(target, image, source)
            brightness = self._brightness_value(layer, time)
            if abs(brightness) > .01:
                alpha = round(175 * abs(brightness) / 100)
                tint = QColor(255, 255, 255, alpha) if brightness > 0 else QColor(24, 20, 16, alpha)
                painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceAtop)
                painter.setOpacity(1.0)
                painter.fillRect(target, tint)
            if layer.flicker == "sweep" and layer.flicker_intensity > 0:
                painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_Screen)
                painter.setOpacity(effective_opacity)
                painter.fillRect(target, self._sweep_gradient(layer, time, target))
            painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceOver)
            painter.setOpacity(effective_opacity)
            self.draw_atmosphere(painter, layer, time, target)
            painter.restore()

    @staticmethod
    def draw_atmosphere(painter, layer, time, target):
        t = max(0, time-layer.start)
        if layer.color_shift:
            u = min(1, t / max(.1, layer.period))
            a, b = QColor(layer.color_from), QColor(layer.color_to)
            color = QColor(*(round(a.getRgb()[i]*(1-u)+b.getRgb()[i]*u) for i in range(3)), round(layer.color_shift*1.5))
            painter.fillRect(target, color)
        if layer.rays:
            painter.save()
            painter.setClipRect(target)
            origin = QPointF(target.left()+target.width()*.35, target.top())
            length = math.hypot(target.width(), target.height())*1.5
            for i in range(7):
                a = math.radians(layer.rays_angle + (i-3)*layer.rays_width/7 + math.sin(t*.3)*2)
                spread = math.radians(layer.rays_width/22)
                gradient = QLinearGradient(origin, origin+QPointF(math.cos(a)*length, math.sin(a)*length))
                gradient.setColorAt(0, QColor(255, 226, 144, round(layer.rays*1.8)))
                gradient.setColorAt(1, QColor(255, 226, 144, 0))
                painter.setBrush(gradient)
                painter.setPen(Qt.PenStyle.NoPen)
                painter.drawPolygon(QPolygonF([origin, origin+QPointF(math.cos(a-spread)*length, math.sin(a-spread)*length), origin+QPointF(math.cos(a+spread)*length, math.sin(a+spread)*length)]))
            painter.restore()
        if layer.particles:
            painter.save()
            painter.setClipRect(target)
            painter.setPen(Qt.PenStyle.NoPen)
            for i in range(round(layer.particles)):
                x = target.left() + ((i*.61803398875 + math.sin(t*.3+i)*.025) % 1)*target.width()
                y = target.bottom() - ((i*.41421356*target.height()+t*layer.particle_speed) % target.height())
                r = layer.particle_size * (.6 + .4*math.sin(i*2.1)**2)
                color = QColor(layer.glow_color)
                color.setAlpha(round(100+100*(.5+.5*math.sin(t+i))))
                painter.setBrush(color)
                painter.drawEllipse(QPointF(x,y),r,r)
            painter.restore()
        if layer.fog:
            painter.save()
            painter.setClipRect(target)
            painter.setPen(Qt.PenStyle.NoPen)
            for i in range(4):
                x = target.left()+((i*.31+t*.018)%1)*target.width()
                y = target.top()+target.height()*(.25+i*.17)
                radius = max(target.width(), target.height())*.55
                gradient = QRadialGradient(QPointF(x,y), radius)
                gradient.setColorAt(0,QColor(235,240,255,round(layer.fog*.7)))
                gradient.setColorAt(1,QColor(235,240,255,0))
                painter.setBrush(gradient)
                painter.drawEllipse(QPointF(x,y),radius,radius*.3)
            painter.restore()

    def frame(self, document: Document, time: float, width: int = 1280) -> QImage:
        canvas_width, canvas_height = document.canvas_size
        height = round(width * canvas_height / canvas_width)
        image = QImage(width, height, QImage.Format.Format_RGB888)
        image.fill(QColor("#eddfbd"))
        painter = QPainter(image)
        try:
            painter.scale(width / canvas_width, height / canvas_height)
            self.draw(painter, document, time)
        finally:
            painter.end()
        return image

    @staticmethod
    def source_rect(layer: Layer, image: QImage) -> QRectF:
        source = QRectF(0, 0, image.width(), image.height())
        if layer.fit == "cover":
            scale = max(layer.width / image.width(), layer.height / image.height())
            width, height = layer.width / scale, layer.height / scale
            source = QRectF((image.width() - width) / 2, (image.height() - height) / 2, width, height)
        return source

    def hit_test(self, document: Document, time: float, point: QPointF) -> str | None:
        for layer in reversed(document.layers):
            if not layer.visible or not layer.start <= time <= layer.end:
                continue
            transform, invertible = layer_transform(document, layer, time).inverted()
            if not invertible:
                continue
            local = transform.map(point)
            u = (local.x() + layer.width / 2) / layer.width
            v = (local.y() + layer.height / 2) / layer.height
            if 0 <= u < 1 and 0 <= v < 1:
                image = self.image(layer)
                source = self.source_rect(layer, image)
                if image.pixelColor(int(source.x() + u * source.width()), int(source.y() + v * source.height())).alpha() > 30:
                    return layer.id
        return None


class ExportCancelled(Exception):
    pass


def export_mp4(document: Document, path: str | Path, progress=None, cancel: threading.Event | None = None):
    """Deterministically render frames and optionally mux a local or HTTP(S) audio source."""
    target = Path(path)
    if target.suffix.lower() != ".mp4":
        raise ValueError("Tệp xuất phải có đuôi .mp4.")
    audio_source = materialize_audio_source(document, target.parent) if document.audio_source and document.audio_data else document.audio_source
    try:
        _sync_document_to_audio(document, audio_source)
        document.validate()
        if cancel and cancel.is_set():
            raise ExportCancelled()
    except Exception:
        if audio_source and audio_source != document.audio_source and os.path.exists(audio_source):
            os.unlink(audio_source)
        raise
    width, height = document.output_size
    total = max(1, round(document.duration * document.fps))
    fd, temporary = tempfile.mkstemp(prefix=".pcs-render-", suffix=".mp4", dir=target.parent)
    os.close(fd)
    renderer = Renderer()
    writer = imageio_ffmpeg.write_frames(temporary, (width, height), fps=document.fps,
        codec="libx264", pix_fmt_in="rgb24", pix_fmt_out="yuv420p", macro_block_size=1,
        ffmpeg_log_level="error", quality=None, output_params=["-crf", "20", "-preset", "fast", "-movflags", "+faststart"])
    muxed = None
    try:
        writer.send(None)
        for index in range(total):
            if cancel and cancel.is_set():
                raise ExportCancelled()
            image = renderer.frame(document, index / document.fps, width)
            writer.send(image.constBits())
            if progress and (index % max(1, document.fps // 4) == 0 or index == total - 1):
                progress(index + 1, total)
        writer.close()
        writer = None
        if cancel and cancel.is_set():
            raise ExportCancelled()
        if document.audio_source:
            fd, muxed = tempfile.mkstemp(prefix=".pcs-audio-", suffix=".mp4", dir=target.parent)
            os.close(fd)
            _run_ffmpeg([
                imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-hide_banner", "-nostdin",
                "-i", temporary, "-itsoffset", f"{document.audio_start:.6f}", "-i", audio_source,
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-t", f"{document.duration:.6f}", "-shortest", "-movflags", "+faststart", muxed,
            ], cancel)
            os.replace(muxed, target)
            muxed = None
        else:
            os.replace(temporary, target)
    finally:
        if writer is not None:
            writer.close()
        if os.path.exists(temporary):
            os.unlink(temporary)
        if muxed and os.path.exists(muxed):
            os.unlink(muxed)
        if audio_source and audio_source != document.audio_source and os.path.exists(audio_source):
            os.unlink(audio_source)
