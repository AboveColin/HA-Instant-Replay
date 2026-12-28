"""Renders the house in layers, which house-card.js puts on top of each other.

Usage: blender --background --python demo/picture/render.py --
       <folder> [<width> [<samples> [<layer>...]]]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))

from scene import Lamp, build

given = sys.argv[sys.argv.index("--") + 1 :]
FOLDER = Path(given[0]).resolve()
WIDTH = int(given[1]) if len(given) > 1 else 800
SAMPLES = int(given[2]) if len(given) > 2 else 32
WANTED = set(given[3:])


def set_up_camera() -> None:
    """Look at the house from the front, a little from above."""
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    bpy.context.collection.objects.link(camera)
    camera.location = (2.6, -30, 6.6)
    aim = Vector((0.4, 1.5, 3.0))
    camera.rotation_euler = (aim - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 46.5
    camera.data.sensor_width = 36
    bpy.context.scene.camera = camera


def set_up_renderer() -> None:
    """Use Cycles on the graphics chip."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    preferences.compute_device_type = "METAL"
    preferences.get_devices()
    for device in preferences.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = round(WIDTH * 9 / 16)
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"


def set_up_sky() -> tuple:
    """Return the world, the sun and the moon."""
    world = bpy.data.worlds.new("sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    lights = []
    for name, angle in (("sun", (0.72, 0.25, -0.55)), ("moon", (0.8, -0.35, 0.7))):
        data = bpy.data.lights.new(name, "SUN")
        data.angle = 0.12
        light = bpy.data.objects.new(name, data)
        light.rotation_euler = angle
        bpy.context.collection.objects.link(light)
        lights.append(data)
    return world, *lights


def place_in_picture(things) -> list[float]:
    """Return left, top, right and bottom as shares of the picture."""
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    corners = [
        world_to_camera_view(scene, scene.camera, thing.matrix_world @ Vector(corner))
        for thing in things
        for corner in thing.bound_box
    ]
    across = [corner.x for corner in corners]
    down = [1 - corner.y for corner in corners]
    return [
        round(min(across) - 0.008, 4),
        round(min(down) - 0.008, 4),
        round(max(across) + 0.008, 4),
        round(max(down) + 0.012, 4),
    ]


def main() -> None:
    """Render every layer."""
    parts = build()
    set_up_camera()
    set_up_renderer()
    world, sun, moon = set_up_sky()
    background = world.node_tree.nodes["Background"]
    scene = bpy.context.scene
    everything = set(bpy.data.objects)

    def hide(names: set[str]) -> None:
        for name, things in parts.items():
            for thing in things:
                thing.hide_render = name in names

    def light(sky, strength, sun_energy=0.0, moon_energy=0.0, room=None) -> None:
        background.inputs["Color"].default_value = (*sky, 1)
        background.inputs["Strength"].default_value = strength
        sun.energy, sun.color = sun_energy, (1.0, 0.86, 0.68)
        moon.energy, moon.color = moon_energy, (0.45, 0.6, 1.0)
        for name, lamps in Lamp.every.items():
            for lamp in lamps:
                lamp.turn(name == room)

    def render(name: str, transparent: bool) -> None:
        if WANTED and name not in WANTED:
            return
        scene.render.film_transparent = transparent
        scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
        scene.render.filepath = str(FOLDER / f"{name}.png")
        bpy.ops.render.render(write_still=True)

    skies = {
        "day": {"sky": (0.62, 0.78, 1.0), "strength": 0.85, "sun_energy": 3.4},
        "night": {"sky": (0.05, 0.09, 0.24), "strength": 0.42, "moon_energy": 0.32},
    }
    come_and_go = set(parts) - {"robot"}
    settings = {name: skies[name] for name in skies}
    settings |= {
        f"light-{room}": {"sky": (0, 0, 0), "strength": 0, "room": room}
        for room in Lamp.every
    }
    for name, how in settings.items():
        light(**how)
        for suffix, hidden in (("", set(parts)), ("-full", {"robot"})):
            hide(hidden)
            render(name + suffix, transparent=name in skies)
    places = {name: place_in_picture(parts[name]) for name in come_and_go}
    (FOLDER / "places.json").write_text(json.dumps(places, indent=2, sort_keys=True))

    light(**skies["day"])
    for thing in everything:
        thing.hide_render = thing not in parts["robot"] and thing.type not in (
            "CAMERA",
            "LIGHT",
        )
    for thing in parts["robot"]:
        thing.location += Vector((3.4, 1.0, 0))
    render("robot", transparent=True)


main()
