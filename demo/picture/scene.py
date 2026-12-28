"""Builds the invented house as a doll's house. Run it through render.py."""

from __future__ import annotations

import math
import random
from typing import ClassVar

import bpy
from mathutils import Vector

FLOOR_HEIGHT = 2.75
DEPTH = 4.2
WALL = 0.16
UP = FLOOR_HEIGHT + 0.2

PALETTE = {
    "outside": (0.93, 0.86, 0.76),
    "roof": (0.62, 0.20, 0.13),
    "wood": (0.62, 0.38, 0.20),
    "light_wood": (0.80, 0.60, 0.40),
    "white": (0.92, 0.90, 0.86),
    "cream": (0.93, 0.84, 0.70),
    "sage": (0.42, 0.55, 0.42),
    "teal": (0.09, 0.27, 0.31),
    "aqua": (0.47, 0.71, 0.73),
    "rose": (0.72, 0.40, 0.38),
    "lilac": (0.50, 0.42, 0.62),
    "yellow": (0.95, 0.66, 0.22),
    "orange": (0.95, 0.38, 0.16),
    "grass": (0.27, 0.46, 0.18),
    "leaf": (0.16, 0.38, 0.17),
    "dark": (0.05, 0.05, 0.06),
    "metal": (0.60, 0.60, 0.62),
    "sofa": (0.86, 0.47, 0.25),
    "stone": (0.66, 0.62, 0.56),
}


def material(name: str, color=None, roughness=0.62, **settings) -> bpy.types.Material:
    """Return a soft clay-like material, made once."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    new = bpy.data.materials.new(name)
    new.use_nodes = True
    shader = new.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*(color or PALETTE[name]), 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Coat Weight"].default_value = settings.get("coat", 0.12)
    shader.inputs["Metallic"].default_value = settings.get("metallic", 0)
    shader.inputs["Transmission Weight"].default_value = settings.get("glass", 0)
    return new


def finish(thing, look, soft: float, name: str = ""):
    """Give an object its material and round edges."""
    thing.data.materials.append(look if not isinstance(look, str) else material(look))
    if soft:
        bevel = thing.modifiers.new("soft", "BEVEL")
        bevel.width = soft
        bevel.segments = 4
        bevel.limit_method = "ANGLE"
    for face in thing.data.polygons:
        face.use_smooth = True
    if name:
        thing.name = name
    return thing


def box(at, size, look, soft=0.05, name="", turn=0.0):
    """Add a rounded box. `at` is the middle of its bottom."""
    x, y, z = at
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + size[2] / 2))
    thing = bpy.context.object
    thing.scale = size
    thing.rotation_euler.z = turn
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(thing, look, min(soft, min(size) * 0.48), name)


def tube(at, radius, height, look, soft=0.03, name="", top=None, lying=None):
    """Add a rounded cylinder or cone. `at` is the middle of its bottom."""
    x, y, z = at
    bpy.ops.mesh.primitive_cone_add(
        vertices=48,
        radius1=radius,
        radius2=radius if top is None else top,
        depth=height,
        location=(x, y, z + (0 if lying else height / 2)),
    )
    thing = bpy.context.object
    if lying:
        thing.rotation_euler = lying
    return finish(thing, look, min(soft, height * 0.45, radius * 0.45), name)


def ball(at, radius, look, squash=1.0, name="", bumps=0.0):
    """Add a ball, or a leafy blob when it has bumps."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=radius, location=at)
    thing = bpy.context.object
    thing.scale.z = squash
    if bumps:
        texture = bpy.data.textures.new("bumps", "CLOUDS")
        texture.noise_scale = radius * 0.45
        displace = thing.modifiers.new("bumps", "DISPLACE")
        displace.texture = texture
        displace.strength = bumps
    return finish(thing, look, 0, name)


def wire(points, thickness, look, name="", closed=False):
    """Add a bent tube through points."""
    curve = bpy.data.curves.new(name or "wire", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = thickness
    curve.bevel_resolution = 6
    line = curve.splines.new("POLY")
    line.points.add(len(points) - 1)
    for point, place in zip(line.points, points, strict=True):
        point.co = (*place, 1)
    line.use_cyclic_u = closed
    thing = bpy.data.objects.new(name or "wire", curve)
    bpy.context.collection.objects.link(thing)
    curve.materials.append(material(look) if isinstance(look, str) else look)
    return thing


class Lamp:
    """A lamp that render.py can turn on alone."""

    every: ClassVar[dict[str, list[Lamp]]] = {}

    def __init__(self, room, at, power, color=(1, 0.66, 0.34), size=0.16, shape=None):
        """Put a light in a room."""
        data = bpy.data.lights.new(f"lamp {room}", "POINT")
        data.energy = 0
        data.color = color
        data.shadow_soft_size = size
        self.light = bpy.data.objects.new(f"lamp {room}", data)
        self.light.location = at
        bpy.context.collection.objects.link(self.light)
        self.power = power
        self.color = color
        self.shape = shape
        Lamp.every.setdefault(room, []).append(self)

    def turn(self, on: bool) -> None:
        """Turn it on or off, with the glow of its shade."""
        self.light.data.energy = self.power if on else 0
        if self.shape:
            shader = self.shape.active_material.node_tree.nodes["Principled BSDF"]
            shader.inputs["Emission Color"].default_value = (*self.color, 1)
            shader.inputs["Emission Strength"].default_value = 5.5 if on else 0


def shade(name, color=(0.95, 0.88, 0.76)):
    """Return a lampshade material of its own, because it glows alone."""
    return material(f"shade {name}", color, roughness=0.8)


def pendant(room, x, y, ceiling, drop, power, radius=0.3, look=None):
    """Hang a lamp from the ceiling."""
    z = ceiling - drop
    wire([(x, y, ceiling), (x, y, z + 0.1)], 0.012, "dark")
    hood = tube(
        (x, y, z - 0.13), radius, 0.24, look or shade(f"{room} {x}"), top=radius * 0.35
    )
    Lamp(room, (x, y, z - 0.22), power, shape=hood)


def window(x, z, width, height, name=""):
    """Put a window in the back wall."""
    y = DEPTH - 0.02
    box((x, y, z), (width + 0.2, 0.12, height + 0.2), "white", 0.03)
    pane = material("pane", (0.55, 0.75, 0.92), roughness=0.08, coat=1)
    box((x, y - 0.04, z + 0.1), (width, 0.08, height), pane, 0.02, f"pane {name}")
    box((x, y - 0.09, z + 0.1), (0.05, 0.05, height), "white", 0.01)
    box((x, y - 0.09, z + 0.08 + height / 2), (width, 0.05, 0.05), "white", 0.01)
    box((x, y - 0.12, z - 0.06), (width + 0.34, 0.26, 0.08), "white", 0.03)


def blind(name, x, z, width, height):
    """Hang a closed blind. render.py hides it for the open one."""
    slats = max(6, round(height / 0.13))
    for number in range(slats):
        slat = box(
            (x, DEPTH - 0.24, z + 0.1 + number * height / slats),
            (width + 0.1, 0.03, height / slats * 0.82),
            "cream",
            0.012,
            f"blind {name} {number}",
        )
        slat.rotation_euler.x = 0.25


def room(x_from, x_to, z, wall, floor):
    """Build a back wall and a floor."""
    width = x_to - x_from
    middle = (x_from + x_to) / 2
    box((middle, DEPTH + WALL / 2, z), (width, WALL, FLOOR_HEIGHT), wall, 0)
    box((middle, DEPTH / 2, z - 0.02), (width, DEPTH, 0.05), floor, 0)
    box((middle, DEPTH - 0.03, z + 0.03), (width, 0.05, 0.13), "white", 0.015)
    if floor in ("wood", "light_wood"):
        plank = material(f"{floor} line", tuple(part * 0.72 for part in PALETTE[floor]))
        for number in range(1, 9):
            box(
                (middle, number * DEPTH / 9, z + 0.026), (width, 0.018, 0.008), plank, 0
            )


def house():
    """Build the walls, the floors and the roof."""
    left, right = -6.2, 6.2
    for x in (left - WALL / 2, right + WALL / 2):
        box(
            (x, DEPTH / 2, 0),
            (WALL + 0.06, DEPTH + 0.3, UP + FLOOR_HEIGHT),
            "outside",
            0.05,
        )
    box((0, DEPTH / 2, -0.24), (12.9, DEPTH + 0.5, 0.24), "stone", 0.06)
    box(
        (0, DEPTH / 2, FLOOR_HEIGHT + 0.02), (12.5, DEPTH + 0.16, 0.18), "outside", 0.04
    )
    box((0, DEPTH / 2, UP + FLOOR_HEIGHT), (12.9, DEPTH + 0.34, 0.2), "outside", 0.05)
    for x in (-1.7, 1.35):
        box((x, DEPTH / 2 + 0.1, 0), (WALL, DEPTH - 0.1, FLOOR_HEIGHT), "outside", 0.02)
    for x in (-2.7, 1.55):
        box(
            (x, DEPTH / 2 + 0.1, UP), (WALL, DEPTH - 0.1, FLOOR_HEIGHT), "outside", 0.02
        )
    top = UP + FLOOR_HEIGHT + 0.2
    rise = 1.75
    length = 13.4
    half = DEPTH / 2 + 0.45
    slope = math.atan2(rise, half)
    slant = math.hypot(rise, half)
    for side in (-1, 1):
        rows = 9
        for row in range(rows):
            along = (row + 0.5) / rows
            y = DEPTH / 2 + side * half * (1 - along)
            z = top + rise * along - 0.05
            shingle = box((0, y, z), (length, slant / rows * 1.28, 0.09), "roof", 0.035)
            shingle.rotation_euler.x = -side * slope + side * 0.05
    tube(
        (0, DEPTH / 2, top + rise + 0.02),
        0.11,
        length,
        "roof",
        lying=(0, math.pi / 2, 0),
    )
    for x in (left - 0.05, right + 0.05):
        bpy.ops.mesh.primitive_cylinder_add(vertices=3, radius=1, depth=WALL)
        gable = bpy.context.object
        gable.rotation_euler = (math.pi / 2, 0, math.pi / 2)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        size = gable.dimensions
        gable.scale = (1, (DEPTH + 0.2) / size.y, (rise - 0.1) / size.z)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        low = min((gable.matrix_world @ Vector(corner)).z for corner in gable.bound_box)
        gable.location = (x, DEPTH / 2, top - low - 0.02)
        finish(gable, "outside", 0.02)
    box((3.6, DEPTH / 2 + 0.9, top + 0.5), (0.8, 0.7, 1.75), "rose", 0.05)
    box((3.6, DEPTH / 2 + 0.9, top + 2.2), (0.96, 0.86, 0.14), "stone", 0.04)
    for x in (3.42, 3.78):
        tube((x, DEPTH / 2 + 0.9, top + 2.3), 0.12, 0.26, "roof")


def kitchen():
    """Ground floor, left."""
    room(-6.2, -1.78, 0, "sage", "light_wood")
    back = DEPTH - 0.4
    box((-4.35, back, 0), (2.5, 0.72, 0.86), "white", 0.04)
    box((-4.35, back - 0.02, 0.86), (2.62, 0.82, 0.08), "wood", 0.03)
    for x in (-5.2, -4.63, -4.07, -3.5):
        box((x, back - 0.38, 0.12), (0.5, 0.04, 0.66), "cream", 0.03)
        ball((x + 0.17, back - 0.43, 0.62), 0.03, "metal")
    box((-2.55, back + 0.02, 0), (0.86, 0.78, 1.9), "aqua", 0.13)
    box((-2.55, back - 0.375, 1.18), (0.8, 0.03, 0.03), "metal", 0.01)
    for z in (0.95, 1.35):
        box((-2.86, back - 0.42, z), (0.04, 0.05, 0.3), "metal", 0.015)
    box((-3.6, back - 0.05, 0.94), (0.56, 0.5, 0.02), "dark", 0.008)
    tube((-3.7, back, 0.96), 0.13, 0.16, "orange")
    tube((-3.7, back, 1.12), 0.135, 0.02, "metal")
    window(-4.75, 1.25, 1.1, 0.95)
    box((-3.35, DEPTH - 0.14, 1.72), (0.95, 0.26, 0.05), "wood", 0.015)
    for x, look, size in (
        (-3.65, "rose", 0.09),
        (-3.42, "yellow", 0.075),
        (-3.2, "aqua", 0.085),
    ):
        tube((x, DEPTH - 0.16, 1.77), size, size * 2.4, look)
    tube((-4.55, 1.55, 0.0), 0.3, 0.05, "wood")
    tube((-4.55, 1.55, 0.04), 0.06, 0.7, "wood")
    tube((-4.55, 1.55, 0.72), 0.72, 0.07, "light_wood")
    for x, y in ((-5.45, 1.5), (-3.65, 1.5)):
        tube((x, y, 0.42), 0.23, 0.09, "yellow", soft=0.04)
        for turn in range(3):
            angle = turn * 2.1
            wire(
                [
                    (x + 0.05 * math.cos(angle), y + 0.05 * math.sin(angle), 0.43),
                    (x + 0.21 * math.cos(angle), y + 0.21 * math.sin(angle), 0.03),
                ],
                0.02,
                "wood",
            )
    tube((-4.6, 1.6, 0.79), 0.2, 0.05, "white", top=0.27)
    for x, y, look in (
        (-4.67, 1.58, "orange"),
        (-4.52, 1.55, "yellow"),
        (-4.6, 1.72, "rose"),
    ):
        ball((x, y, 0.9), 0.085, look)
    pendant("kitchen", -4.55, 1.55, FLOOR_HEIGHT, 0.82, 95, 0.33)
    Lamp("kitchen", (-3.9, back - 0.25, 1.65), 16, size=0.05)


def hall():
    """Ground floor, in the middle."""
    room(-1.62, 1.27, 0, "cream", "wood")
    for step in range(9):
        height = (step + 1) * 0.3
        box((1.0 - step * 0.235, DEPTH - 0.62, 0), (0.26, 0.95, height), "white", 0.02)
        box((1.0 - step * 0.235, DEPTH - 0.62, height), (0.3, 1.0, 0.05), "wood", 0.02)
    box((-0.62, 1.75, 0.03), (1.35, 0.85, 0.03), "rose", 0.012)
    box((-0.62, 1.75, 0.045), (1.12, 0.64, 0.03), "cream", 0.012)
    box((-1.42, 2.55, 0), (0.34, 0.95, 0.62), "light_wood", 0.04)
    tube((-1.42, 2.75, 0.62), 0.09, 0.2, "teal", top=0.06)
    for angle in range(7):
        turn = angle * 0.9
        wire(
            [
                (-1.42, 2.75, 0.8),
                (-1.42 + 0.1 * math.cos(turn), 2.75 + 0.1 * math.sin(turn), 1.02),
                (-1.42 + 0.24 * math.cos(turn), 2.75 + 0.24 * math.sin(turn), 1.1),
            ],
            0.018,
            "leaf",
        )
    box((-1.52, 1.6, 1.15), (0.08, 0.95, 0.09), "wood", 0.02)
    for y, coat in ((1.28, "orange"), (1.62, "teal"), (1.94, "yellow")):
        box((-1.4, y, 0.55), (0.16, 0.27, 0.66), coat, 0.075)
    pendant("hall", -0.35, 1.7, FLOOR_HEIGHT, 0.6, 70, 0.24)


def living_room():
    """Ground floor, right."""
    room(1.43, 6.2, 0, "teal", "light_wood")
    box((3.55, 1.75, 0.03), (3.0, 1.9, 0.035), "cream", 0.015)
    box((3.55, 1.75, 0.045), (2.7, 1.62, 0.03), "rose", 0.012)
    box((3.55, 1.75, 0.055), (2.5, 1.44, 0.03), "cream", 0.012)
    seat = DEPTH - 0.85
    box((3.35, seat, 0.12), (2.35, 0.92, 0.36), "sofa", 0.12)
    box((3.35, seat + 0.36, 0.2), (2.35, 0.3, 0.86), "sofa", 0.13)
    for x in (2.1, 4.6):
        box((x, seat, 0.12), (0.3, 0.95, 0.62), "sofa", 0.13)
    for x in (2.82, 3.88):
        box((x, seat - 0.06, 0.45), (1.0, 0.78, 0.18), "sofa", 0.08)
    for x, look, turn in ((2.5, "yellow", 0.3), (4.2, "aqua", -0.3)):
        cushion = box((x, seat + 0.1, 0.62), (0.44, 0.16, 0.42), look, 0.075, turn=turn)
        cushion.rotation_euler.x = -0.25
    tube((3.55, 1.7, 0.06), 0.045, 0.3, "wood")
    tube((3.55, 1.7, 0.34), 0.5, 0.07, "wood")
    box((3.42, 1.65, 0.41), (0.3, 0.2, 0.05), "teal", 0.015, turn=0.4)
    tube((3.78, 1.78, 0.41), 0.055, 0.1, "white")
    window(2.9, 1.28, 1.35, 1.0, "living room")
    blind("living room", 2.9, 1.28, 1.35, 1.0)
    box((5.75, 2.25, 0), (0.5, 1.9, 0.42), "wood", 0.05)
    screen = material("screen", (0.012, 0.012, 0.016), roughness=0.15, coat=1)
    television = box((5.78, 2.25, 0.5), (0.07, 1.62, 0.94), screen, 0.03, "television")
    glow = Lamp(
        "television", (5.45, 2.25, 0.98), 34, (0.36, 0.58, 1.0), 0.45, television
    )
    glow.light.data.energy = 0
    tube((5.35, DEPTH - 0.42, 0), 0.19, 0.05, "dark")
    wire([(5.35, DEPTH - 0.42, 0.04), (5.35, DEPTH - 0.42, 1.55)], 0.022, "dark")
    hood = tube((5.35, DEPTH - 0.42, 1.42), 0.32, 0.42, shade("living floor"), top=0.2)
    Lamp("living_room", (5.35, DEPTH - 0.6, 1.5), 62, shape=hood)
    pendant("living_room", 3.55, 1.7, FLOOR_HEIGHT, 0.62, 78, 0.38)
    tube((1.85, DEPTH - 0.5, 0), 0.2, 0.36, "white", top=0.25)
    rng = random.Random(4)
    for _ in range(15):
        turn, lean, height = (
            rng.uniform(0, 6.3),
            rng.uniform(0.18, 0.46),
            rng.uniform(0.75, 1.45),
        )
        x, y = 1.85 + lean * math.cos(turn), DEPTH - 0.5 + lean * 0.7 * math.sin(turn)
        wire(
            [
                (1.85, DEPTH - 0.5, 0.32),
                ((1.85 + x) / 2, (DEPTH - 0.5 + y) / 2, height * 0.8),
                (x, y, height),
            ],
            0.013,
            "leaf",
        )
        leaf = ball((x, y, height), 0.17, "leaf", squash=0.16)
        leaf.scale.y = 0.55
        leaf.rotation_euler = (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), turn)
    box((4.72, DEPTH - 0.1, 1.62), (0.62, 0.05, 0.78), "wood", 0.02)
    box((4.72, DEPTH - 0.13, 1.67), (0.5, 0.04, 0.66), "cream", 0.01)
    ball((4.72, DEPTH - 0.15, 1.95), 0.16, "orange", squash=1).scale.y = 0.12


def bathroom():
    """Upstairs, left."""
    room(-6.2, -2.78, UP, "aqua", "white")
    tile = material("tile", (0.80, 0.88, 0.87), roughness=0.2, coat=0.6)
    for column in range(12):
        for row in range(4):
            box(
                (-6.05 + 0.29 * column, DEPTH - 0.02, UP + 0.18 + 0.29 * row),
                (0.27, 0.05, 0.27),
                tile,
                0.02,
            )
    tub = box((-5.05, DEPTH - 0.72, UP + 0.12), (1.85, 0.92, 0.6), "white", 0.24)
    tub.active_material = material("enamel", (0.95, 0.95, 0.93), roughness=0.12, coat=1)
    foam = material("foam", (0.86, 0.95, 0.98), roughness=0.4)
    box((-5.05, DEPTH - 0.72, UP + 0.66), (1.55, 0.66, 0.08), foam, 0.035)
    rng = random.Random(2)
    for _ in range(26):
        ball(
            (
                -5.05 + rng.uniform(-0.62, 0.62),
                DEPTH - 0.72 + rng.uniform(-0.24, 0.24),
                UP + 0.74,
            ),
            rng.uniform(0.05, 0.12),
            foam,
        )
    duck = ball((-4.55, DEPTH - 0.86, UP + 0.84), 0.085, "yellow")
    duck.scale.x = 1.25
    ball((-4.48, DEPTH - 0.86, UP + 0.95), 0.055, "yellow")
    wire(
        [
            (-5.85, DEPTH - 0.6, UP + 0.72),
            (-5.85, DEPTH - 0.6, UP + 1.0),
            (-5.68, DEPTH - 0.6, UP + 1.0),
        ],
        0.028,
        "metal",
    )
    box((-3.35, DEPTH - 0.34, UP), (0.8, 0.55, 0.68), "wood", 0.05)
    box((-3.35, DEPTH - 0.34, UP + 0.68), (0.9, 0.62, 0.1), "white", 0.04)
    tube(
        (-3.35, DEPTH - 0.06, UP + 1.62),
        0.36,
        0.06,
        material("mirror", (0.8, 0.86, 0.9), 0.03, metallic=1),
        lying=(math.pi / 2, 0, 0),
    )
    box((-4.6, 1.5, UP + 0.03), (1.0, 0.62, 0.05), "rose", 0.022)
    box((-5.9, 1.6, UP), (0.3, 0.55, 0.85), "light_wood", 0.04)
    for number, look in enumerate(("white", "rose", "yellow")):
        box((-5.9, 1.6, UP + 0.85 + number * 0.1), (0.27, 0.42, 0.1), look, 0.045)
    pendant("bathroom", -4.4, 1.9, UP + FLOOR_HEIGHT, 0.5, 78, 0.2)
    bulb = ball((-3.35, DEPTH - 0.14, UP + 2.1), 0.09, shade("mirror bulb"))
    Lamp("bathroom", (-3.35, DEPTH - 0.4, UP + 2.05), 20, shape=bulb, size=0.08)


def kids_room():
    """Upstairs, in the middle."""
    room(-2.62, 1.47, UP, "cream", "light_wood")
    stripe = material("stripe", (0.96, 0.74, 0.44))
    for number in range(7):
        box(
            (-2.35 + number * 0.6, DEPTH - 0.005, UP),
            (0.28, 0.03, FLOOR_HEIGHT),
            stripe,
            0,
        )
    bed_x, bed_y = -1.55, DEPTH - 0.95
    box((bed_x, bed_y, UP + 0.1), (1.65, 1.0, 0.22), "white", 0.04)
    box((bed_x, bed_y, UP + 0.3), (1.55, 0.92, 0.2), "aqua", 0.09)
    box((bed_x - 0.55, bed_y, UP + 0.46), (0.42, 0.66, 0.16), "white", 0.075)
    for x in (bed_x - 0.8, bed_x + 0.8):
        for y in (bed_y - 0.47, bed_y + 0.47):
            box((x, y, UP), (0.07, 0.07, 1.35), "white", 0.02)
        wire(
            [
                (x, bed_y - 0.47, UP + 1.33),
                (x, bed_y, UP + 1.85),
                (x, bed_y + 0.47, UP + 1.33),
            ],
            0.035,
            "white",
        )
    wire(
        [(bed_x - 0.8, bed_y, UP + 1.85), (bed_x + 0.8, bed_y, UP + 1.85)],
        0.035,
        "white",
    )
    for number, look in enumerate(
        ("orange", "yellow", "aqua", "rose", "sage", "orange")
    ):
        x = bed_x - 0.66 + number * 0.26
        flag = tube((x, bed_y, UP + 1.6), 0.1, 0.2, look, top=0.1, soft=0.01)
        flag.scale = (1, 0.12, 1)
    box((0.72, DEPTH - 0.25, UP), (1.1, 0.36, 1.0), "white", 0.04)
    for column, row, look in (
        (0, 0, "rose"),
        (1, 0, "aqua"),
        (0, 1, "yellow"),
        (1, 1, "sage"),
    ):
        box(
            (0.46 + column * 0.52, DEPTH - 0.41, UP + 0.08 + row * 0.46),
            (0.44, 0.08, 0.38),
            look,
            0.03,
        )
    ball((0.42, DEPTH - 0.25, UP + 1.19), 0.19, "orange")
    tube((0.95, DEPTH - 0.25, UP + 1.0), 0.15, 0.3, "teal", top=0.03)
    bear = material("bear", (0.55, 0.33, 0.17), roughness=0.95)
    ball((-0.05, 1.55, UP + 0.27), 0.25, bear)
    ball((-0.05, 1.5, UP + 0.62), 0.19, bear)
    for x in (-0.19, 0.09):
        ball((x, 1.52, UP + 0.79), 0.07, bear)
        ball((x * 1.6 + 0.02, 1.32, UP + 0.12), 0.1, bear)
    ball((-0.05, 1.33, UP + 0.58), 0.075, "cream")
    tube((-0.05, 1.8, UP + 0.03), 0.85, 0.035, "sage", soft=0.015)
    for x, y, look, turn in (
        (0.75, 1.2, "rose", 0.3),
        (1.02, 1.35, "aqua", 0.9),
        (0.88, 1.27, "yellow", 0.1),
    ):
        box(
            (x, y, UP + (0.27 if look == "yellow" else 0.03)),
            (0.24, 0.24, 0.24),
            look,
            0.035,
            turn=turn,
        )
    moon = ball((-0.4, DEPTH - 0.5, UP + 2.05), 0.24, shade("moon", (0.98, 0.86, 0.55)))
    wire(
        [(-0.4, DEPTH - 0.5, UP + 2.28), (-0.4, DEPTH - 0.5, UP + FLOOR_HEIGHT)],
        0.01,
        "dark",
    )
    Lamp(
        "kids_room",
        (-0.4, DEPTH - 0.95, UP + 1.95),
        74,
        (1, 0.72, 0.40),
        shape=moon,
        size=0.25,
    )


def bedroom():
    """Upstairs, right."""
    room(1.63, 6.2, UP, "lilac", "wood")
    bed_x, bed_y = 3.75, DEPTH - 1.15
    box((bed_x, DEPTH - 0.14, UP + 0.1), (2.2, 0.18, 1.15), "rose", 0.08)
    box((bed_x, bed_y, UP + 0.08), (1.95, 1.95, 0.25), "wood", 0.05)
    box((bed_x, bed_y, UP + 0.3), (1.88, 1.88, 0.24), "white", 0.1)
    box((bed_x, bed_y - 0.32, UP + 0.4), (2.02, 1.35, 0.22), "teal", 0.1)
    box((bed_x, bed_y + 0.32, UP + 0.47), (2.04, 0.3, 0.17), "cream", 0.075)
    for x in (bed_x - 0.46, bed_x + 0.46):
        pillow = box((x, DEPTH - 0.52, UP + 0.52), (0.76, 0.42, 0.22), "white", 0.1)
        pillow.rotation_euler.x = 0.35
    for x in (bed_x - 1.4, bed_x + 1.4):
        box((x, DEPTH - 0.35, UP), (0.48, 0.46, 0.5), "light_wood", 0.05)
        tube((x, DEPTH - 0.35, UP + 0.5), 0.07, 0.17, "cream")
        hood = tube(
            (x, DEPTH - 0.35, UP + 0.65), 0.19, 0.25, shade(f"bed {x}"), top=0.12
        )
        Lamp("bedroom", (x, DEPTH - 0.62, UP + 0.85), 26, shape=hood, size=0.12)
    window(bed_x, UP + 1.42, 1.5, 0.8, "bedroom")
    blind("bedroom", bed_x, UP + 1.42, 1.5, 0.8)
    box((3.75, 1.1, UP + 0.03), (2.7, 1.1, 0.045), "cream", 0.02)
    box((5.85, 1.75, UP), (0.56, 1.35, 2.1), "white", 0.06)
    for y in (1.42, 2.08):
        box((5.55, y, UP + 0.12), (0.04, 0.6, 1.86), "cream", 0.03)
    Lamp("bedroom", (3.75, 2.1, UP + 2.2), 26, size=0.4)


def garden():
    """Everything outside."""
    lawn = material("grass", roughness=1.0, coat=0)
    box((0.4, DEPTH / 2 - 0.8, -0.95), (21.4, 9.6, 0.74), lawn, 0.34)
    box((0.4, DEPTH / 2 - 0.8, -1.32), (21.0, 9.2, 0.5), "wood", 0.24)
    path = material("path", (0.78, 0.70, 0.58))
    box((-8.75, 0.85, -0.23), (3.5, 6.0, 0.05), path, 0.02)
    for number in range(6):
        slab = box(
            (7.35 + 0.35 * math.sin(number), -1.8 + number * 0.92, -0.23),
            (0.85, 0.62, 0.07),
            "stone",
            0.03,
        )
        slab.rotation_euler.z = 0.2 * math.sin(number * 2)
    trunk = (9.35, 2.9)
    tube((*trunk, -0.25), 0.26, 2.0, "wood", top=0.17)
    for x, y, z, size in (
        (0, 0, 3.0, 1.35),
        (-0.85, 0.2, 2.45, 0.92),
        (0.9, -0.1, 2.5, 0.95),
        (0.1, -0.55, 2.2, 0.8),
        (0.2, 0.2, 3.95, 0.86),
    ):
        ball((trunk[0] + x, trunk[1] + y, z), size, "leaf", bumps=0.22)
    rng = random.Random(8)
    for x, y, size in (
        (7.2, 4.1, 0.62),
        (-6.95, 4.2, 0.55),
        (10.6, 0.2, 0.55),
        (-10.6, 4.3, 0.75),
        (8.6, -2.6, 0.42),
    ):
        ball((x, y, size * 0.45 - 0.22), size, "leaf", bumps=0.16)
        for _ in range(7):
            turn = rng.uniform(3.4, 6.0)
            ball(
                (
                    x + size * 1.0 * math.cos(turn),
                    y + size * 0.95 * math.sin(turn),
                    rng.uniform(0.0, size * 0.8),
                ),
                0.07,
                rng.choice(("rose", "yellow", "white")),
            )
    for _tuft in range(260):
        x, y = rng.uniform(-10.4, 11.2), rng.uniform(-3.3, 5.6)
        if (-7.0 < x < 6.9 and -0.35 < y < 4.8) or -10.6 < x < -6.9 or 6.8 < x < 7.9:
            continue
        for _ in range(3):
            turn = rng.uniform(0, 6.3)
            wire(
                [
                    (x, y, -0.23),
                    (
                        x + 0.05 * math.cos(turn),
                        y + 0.05 * math.sin(turn),
                        -0.23 + rng.uniform(0.1, 0.19),
                    ),
                ],
                0.011,
                "leaf",
            )
    for x, y in ((6.75, -1.6), (8.15, 0.6), (-6.75, -1.6), (10.5, -1.9)):
        tube((x, y, -0.23), 0.055, 0.62, "dark")
        glow = tube((x, y, 0.38), 0.1, 0.15, shade(f"garden {x}"))
        tube((x, y, 0.53), 0.14, 0.05, "dark")
        Lamp("garden", (x, y - 0.24, 0.44), 15, shape=glow, size=0.08)
    box((-6.5, 0.05, 2.28), (0.34, 0.09, 0.07), "dark", 0.02)
    porch = tube((-6.62, 0.05, 2.02), 0.13, 0.25, shade("porch"), top=0.08)
    Lamp("garden", (-6.85, -0.15, 2.05), 30, shape=porch, size=0.12)


def car():
    """Emma's car on the drive."""
    before = set(bpy.data.objects)
    paint = material("paint", (0.86, 0.30, 0.14), roughness=0.25, coat=1)
    glass = material("car glass", (0.10, 0.16, 0.22), roughness=0.06, coat=1)
    x, y = -8.7, 0.6
    box((x, y, 0.12), (1.62, 3.3, 0.62), paint, 0.27)
    box((x, y + 0.25, 0.62), (1.42, 1.85, 0.68), paint, 0.28)
    box((x, y + 0.25, 0.74), (1.46, 1.35, 0.38), glass, 0.12)
    box((x, y + 0.25, 0.74), (1.12, 1.9, 0.38), glass, 0.12)
    for wheel_x in (x - 0.74, x + 0.74):
        for wheel_y in (y - 1.02, y + 1.02):
            tube(
                (wheel_x, wheel_y, 0.13),
                0.35,
                0.26,
                "dark",
                0.07,
                lying=(0, math.pi / 2, 0),
            )
            tube(
                (wheel_x * 1.0 + (0.02 if wheel_x > x else -0.02), wheel_y, 0.13),
                0.19,
                0.27,
                "white",
                0.03,
                lying=(0, math.pi / 2, 0),
            )
    for light_x in (x - 0.5, x + 0.5):
        ball((light_x, y - 1.6, 0.46), 0.14, "cream").scale.y = 0.45
    box((x, y - 1.66, 0.16), (1.2, 0.1, 0.14), "white", 0.045)
    return set(bpy.data.objects) - before


def bicycle():
    """Noah's bicycle against the house."""
    before = set(bpy.data.objects)
    x, y = 8.75, -1.15
    frame = material("bicycle", (0.05, 0.42, 0.46), roughness=0.3, coat=1)
    hubs = ((x - 0.62, y, 0.2), (x + 0.62, y, 0.2))
    for hub in hubs:
        ring = [
            (hub[0] + 0.42 * math.cos(turn), y, hub[2] + 0.42 * math.sin(turn))
            for turn in (number * math.pi / 24 for number in range(48))
        ]
        wire(ring, 0.04, "dark", closed=True)
        for number in range(8):
            turn = number * math.pi / 4
            wire(
                [
                    hub,
                    (hub[0] + 0.4 * math.cos(turn), y, hub[2] + 0.4 * math.sin(turn)),
                ],
                0.006,
                "metal",
            )
    back, front = hubs
    pedals, saddle, head = (x - 0.08, y, 0.2), (x - 0.24, y, 0.86), (x + 0.44, y, 0.82)
    for line in (
        [back, pedals, head],
        [pedals, saddle],
        [back, saddle, head],
        [head, front],
        [head, (x + 0.38, y, 1.05), (x + 0.24, y - 0.02, 1.09)],
    ):
        wire(line, 0.034, frame)
    box((saddle[0], y, 0.86), (0.32, 0.15, 0.08), "wood", 0.035)
    box((x + 0.64, y, 0.78), (0.34, 0.32, 0.26), "light_wood", 0.05)
    return set(bpy.data.objects) - before


def robot():
    """Build the vacuum cleaner, which render.py renders alone."""
    before = set(bpy.data.objects)
    body = material("robot", (0.12, 0.13, 0.15), roughness=0.3, coat=1)
    tube((0, 0, 0.03), 0.27, 0.12, body, 0.04)
    tube((0, 0, 0.15), 0.1, 0.035, "white", 0.012)
    light = ball((0, -0.2, 0.15), 0.025, shade("robot light", (0.3, 1.0, 0.5)))
    light.active_material.node_tree.nodes["Principled BSDF"].inputs[
        "Emission Color"
    ].default_value = (0.2, 1, 0.4, 1)
    light.active_material.node_tree.nodes["Principled BSDF"].inputs[
        "Emission Strength"
    ].default_value = 6
    return set(bpy.data.objects) - before


def doll(x, y, dress, hair, long_hair, tall):
    """One of the people who live here."""
    before = set(bpy.data.objects)
    skin = material("skin", (0.87, 0.60, 0.45), roughness=0.6)
    tube((x, y, 0.07), 0.23, tall, dress, 0.1, top=0.13)
    ball((x, y, tall + 0.24), 0.2, skin)
    cap = ball((x, y + 0.03, tall + 0.28), 0.215, hair)
    cap.scale.z = 0.92
    cut = cap.modifiers.new("face", "BOOLEAN")
    bpy.ops.mesh.primitive_cube_add(size=0.5, location=(x, y - 0.3, tall + 0.14))
    face = bpy.context.object
    face.hide_render = True
    face.name = "cutter"
    cut.object = face
    if long_hair:
        box((x, y + 0.1, tall - 0.12), (0.36, 0.17, 0.42), hair, 0.08)
    for side in (-1, 1):
        ball((x + side * 0.07, y - 0.185, tall + 0.24), 0.022, "dark")
        wire(
            [
                (x + side * 0.12, y, tall * 0.86),
                (x + side * 0.26, y - 0.06, tall * 0.55),
            ],
            0.05,
            dress,
        )
        ball((x + side * 0.27, y - 0.07, tall * 0.5), 0.055, skin)
    return {
        thing
        for thing in set(bpy.data.objects) - before
        if not thing.name.startswith("cutter")
    }


def build() -> dict[str, set]:
    """Build everything and return the parts that come and go."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    house()
    for part in (kitchen, hall, living_room, bathroom, kids_room, bedroom, garden):
        part()
    parts = {"car": car(), "bicycle": bicycle(), "robot": robot()}
    hair = material("hair", (0.24, 0.10, 0.05), roughness=0.75)
    blond = material("blond", (0.62, 0.38, 0.14), roughness=0.75)
    parts["emma"] = doll(2.0, 1.05, "yellow", hair, True, 0.86)
    parts["noah"] = doll(5.0, 0.95, "sage", blond, False, 0.98)
    for room_name in ("living room", "bedroom"):
        parts[f"blind {room_name}"] = {
            thing
            for thing in bpy.data.objects
            if thing.name.startswith(f"blind {room_name}")
        }
    return parts
