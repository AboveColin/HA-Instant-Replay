"""Makes small files of the rendered layers.

Usage: python demo/picture/pack.py <folder with renders> <folder for the card>
"""

import json
import sys
from pathlib import Path

from PIL import Image

source, target = Path(sys.argv[1]), Path(sys.argv[2])
target.mkdir(parents=True, exist_ok=True)
for picture in sorted(source.glob("*.png")):
    image = Image.open(picture)
    if picture.stem == "robot":
        box = image.getbbox()
        width, height = image.size
        places = json.loads((source / "places.json").read_text())
        places["robot"] = [
            round(edge / (width if index % 2 == 0 else height), 4)
            for index, edge in enumerate(box)
        ]
        (target / "places.json").write_text(
            json.dumps(places, indent=2, sort_keys=True)
        )
        image = image.crop(box)
    image.save(target / f"{picture.stem}.webp", quality=86, method=6)
print(sum(file.stat().st_size for file in target.iterdir()) // 1024, "KiB")
