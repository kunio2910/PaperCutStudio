from pathlib import Path

from PySide6.QtGui import QImage

from pcs.model import Document, image_layer
from pcs.render import probe_audio_duration


ASSET_DIR = Path(r"C:\Users\PC\Downloads\Block_01_Papercut_Layers")
AUDIO = Path(r"C:\Users\PC\Downloads\tts_audio_vv0024_306082_20261209_2015.mp3")
OUTPUT_DIR = Path("outputs")


def load_layer(name, filename, motion="still", **kwargs):
    image = QImage(str(ASSET_DIR / filename))
    if image.isNull():
        raise ValueError(f"Không đọc được ảnh: {filename}")
    return image_layer(name, image, 450, 800, 900, 1600, motion=motion, **kwargs)


def main():
    audio_duration = probe_audio_duration(AUDIO)
    document = Document(
        title="Gabriel tại Nadarét",
        duration=audio_duration,
        audio_source=str(AUDIO),
        audio_duration=audio_duration,
        audio_start=0.0,
        fps=30,
        output_width=1080,
        zoom=4,
        camera="in",
        aspect_ratio="9:16",
    )
    document.layers = [
        load_layer("Nền trời xanh", "Block_01_L01_Background.png", depth=0.0),
        load_layer("Dãy núi", "Block_01_L02_Mountains.png", "drift", amplitude=4, period=18, depth=.15, shadow=True),
        load_layer("Làng Nadarét", "Block_01_L03_Nazareth.png", depth=.3, shadow=True),
        load_layer("Tia sáng vàng", "Block_01_L04_Light_Rays.png", "sway", amplitude=.6, period=14, opacity=.86, depth=.45),
        load_layer("Mây trắng", "Block_01_L05_Clouds.png", "drift", amplitude=14, period=12, phase=.5, opacity=.96, depth=.65, shadow=True),
        load_layer("Thiên thần Gabriel xuất hiện", "Block_01_L06_Gabriel.png", "pop", period=2.2, loop=False, depth=.9, shadow=True),
    ]
    document.validate()
    OUTPUT_DIR.mkdir(exist_ok=True)
    project = OUTPUT_DIR / "Gabriel_Nazaret.pcut"
    document.save(project)
    print(project)
    print(f"duration={audio_duration:.3f}")


if __name__ == "__main__":
    main()
