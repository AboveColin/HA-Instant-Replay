"""Simulates some days in an invented house."""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from astral import Observer
from astral.sun import elevation

EVENING = 21


def hours_from_utc(now: datetime) -> int:
    """Return where in the world it is between 21:00 and 22:00 now.

    The house stands there, so the demo and its tests look the same at any time of day.
    """
    return (EVENING - now.astimezone(UTC).hour + 12) % 24 - 12


def time_zone_name(hours: int) -> str:
    """Return the time zone. In these names the sign is the other way around."""
    return f"Etc/GMT{-hours:+d}"


WARM = 2700


@dataclass
class Change:
    """One new state. `cause` is the automation or person behind it."""

    at: datetime
    entity_id: str
    state: str
    attributes: dict[str, Any]
    cause: str | None = None


@dataclass
class Entity:
    """What stays the same about an entity."""

    first_state: str
    attributes: dict[str, Any]
    first_attributes: dict[str, Any] = field(default_factory=dict)


def light(name: str, icon: str | None = None) -> Entity:
    """Return a dimmable light."""
    attributes = {
        "friendly_name": name,
        "supported_color_modes": ["color_temp"],
        "supported_features": 0,
        "min_color_temp_kelvin": 2000,
        "max_color_temp_kelvin": 6500,
    }
    if icon:
        attributes["icon"] = icon
    return Entity("off", attributes, {"brightness": None, "color_mode": None})


def sensor(name: str, first: str, unit: str, device_class: str) -> Entity:
    """Return a measuring sensor."""
    return Entity(
        first,
        {
            "friendly_name": name,
            "unit_of_measurement": unit,
            "device_class": device_class,
            "state_class": "measurement",
        },
    )


def detector(name: str, device_class: str) -> Entity:
    """Return a binary sensor."""
    return Entity("off", {"friendly_name": name, "device_class": device_class})


def cover(name: str) -> Entity:
    """Return blinds."""
    return Entity(
        "closed",
        {"friendly_name": name, "device_class": "blind", "supported_features": 15},
        {"current_position": 0},
    )


ENTITIES: dict[str, Entity] = {
    "light.living_room": light("Living room"),
    "light.kitchen": light("Kitchen"),
    "light.hall": light("Hall"),
    "light.bedroom": light("Bedroom"),
    "light.kids_room": light("Kids room"),
    "light.bathroom": light("Bathroom"),
    "light.garden": light("Garden", "mdi:outdoor-lamp"),
    "cover.living_room": cover("Living room blinds"),
    "cover.bedroom": cover("Bedroom blinds"),
    "climate.house": Entity(
        "heat",
        {
            "friendly_name": "Heating",
            "hvac_modes": ["heat", "off"],
            "min_temp": 7,
            "max_temp": 30,
            "target_temp_step": 0.5,
            "supported_features": 1,
        },
        {"temperature": 17, "current_temperature": 18.0, "hvac_action": "idle"},
    ),
    "lock.front_door": Entity(
        "locked", {"friendly_name": "Front door", "supported_features": 0}
    ),
    "binary_sensor.front_door": detector("Front door opening", "door"),
    "binary_sensor.hall_motion": detector("Hall motion", "motion"),
    "media_player.television": Entity(
        "off",
        {"friendly_name": "Television", "device_class": "tv", "supported_features": 21},
    ),
    "vacuum.robbie": Entity(
        "docked", {"friendly_name": "Robbie", "supported_features": 12316}
    ),
    "person.emma": Entity("home", {"friendly_name": "Emma", "user_id": "e" * 32}),
    "person.noah": Entity("home", {"friendly_name": "Noah", "user_id": "a" * 32}),
    "sensor.outside_temperature": sensor("Outside", "4.0", "°C", "temperature"),
    "sensor.inside_temperature": sensor("Inside", "18.0", "°C", "temperature"),
    "sensor.power": sensor("Power", "210", "W", "power"),
    "sensor.solar_power": sensor("Solar panels", "0", "W", "power"),
    "sensor.bathroom_humidity": sensor("Bathroom humidity", "52", "%", "humidity"),
    "sun.sun": Entity("below_horizon", {"friendly_name": "Sun"}),
}

TITLES = ("The Lighthouse", "Kitchen Stories", "Night Train", "Small Planets")


class Simulation:
    """Writes the diary of the house."""

    def __init__(self, start: datetime, end: datetime, seed: int = 7) -> None:
        """Choose the period. The same seed gives the same days."""
        hours = hours_from_utc(end)
        self._time_zone = ZoneInfo(time_zone_name(hours))
        self._place = Observer(51.5, 15.0 * hours)
        self._start = start.astimezone(self._time_zone)
        self._end = end.astimezone(self._time_zone)
        self._random = random.Random(seed)
        self._changes: list[Change] = []

    def run(self) -> list[Change]:
        """Return all changes in the period, in order."""
        day = datetime.combine(
            self._start.date() - timedelta(days=1), time(), self._time_zone
        )
        while day <= self._end:
            self._live(day)
            day += timedelta(days=1)
        self._sun()
        self._measure()
        inside = [
            change for change in self._changes if self._start <= change.at <= self._end
        ]
        return sorted(inside, key=lambda change: change.at)

    def _add(
        self,
        day: datetime,
        clock: float,
        entity_id: str,
        state: str,
        cause: str | None = None,
        **attributes: Any,
    ) -> None:
        moment = day + timedelta(hours=clock, seconds=self._random.uniform(0, 50))
        lasting = ENTITIES[entity_id].attributes
        self._changes.append(
            Change(moment, entity_id, state, {**lasting, **attributes}, cause)
        )

    def _light(
        self, day: datetime, room: str, on: float, off: float, percent: int, cause: str
    ) -> None:
        self._add(
            day,
            on,
            f"light.{room}",
            "on",
            cause,
            brightness=round(percent * 2.55),
            color_mode="color_temp",
            color_temp_kelvin=WARM,
        )
        self._add(
            day, off, f"light.{room}", "off", cause, brightness=None, color_mode=None
        )

    def _walk_through_hall(self, day: datetime, clock: float, dark: bool) -> None:
        self._add(day, clock, "binary_sensor.hall_motion", "on")
        self._add(day, clock + 0.05, "binary_sensor.hall_motion", "off")
        if dark:
            self._light(
                day, "hall", clock + 0.001, clock + 0.09, 45, "Hall light on motion"
            )

    def _use_front_door(self, day: datetime, clock: float, who: str) -> None:
        self._add(day, clock, "lock.front_door", "unlocked", who)
        self._add(day, clock + 0.02, "binary_sensor.front_door", "on")
        self._add(day, clock + 0.05, "binary_sensor.front_door", "off")
        self._add(day, clock + 0.1, "lock.front_door", "locked", "Lock the front door")

    def _live(self, day: datetime) -> None:
        vary = lambda spread: self._random.uniform(-spread, spread)  # noqa: E731
        weekend = day.weekday() >= 5
        wake = (8.4 if weekend else 6.75) + vary(0.2)
        bed = (23.6 if weekend else 22.8) + vary(0.3)

        for clock in (1.4 + vary(0.5), 4.2 + vary(0.5)):
            self._walk_through_hall(day, clock, dark=True)
            self._light(day, "bathroom", clock + 0.02, clock + 0.12, 15, "Night light")

        self._light(day, "bedroom", wake, wake + 0.7, 40, "Wake-up light")
        self._add(
            day,
            wake + 0.3,
            "cover.bedroom",
            "open",
            "Wake-up light",
            current_position=100,
        )
        self._light(day, "bathroom", wake + 0.15, wake + 0.75, 90, "Emma")
        self._light(day, "kids_room", wake + 0.35, wake + 1.0, 70, "Noah")
        self._light(day, "kitchen", wake + 0.5, wake + 1.35, 85, "Emma")
        self._add(
            day,
            wake + 0.9,
            "cover.living_room",
            "open",
            "Blinds at sunrise",
            current_position=100,
        )
        for offset in (0.1, 0.45, 0.8, 1.1):
            self._walk_through_hall(day, wake + offset, dark=True)

        if weekend:
            self._weekend(day, vary)
        else:
            self._working_day(day, vary)

        dusk = 16.1 + vary(0.15)
        self._light(day, "garden", dusk + 0.3, bed + 0.3, 60, "Garden light at dusk")
        self._light(day, "living_room", dusk, bed - 0.05, 75, "Lights at dusk")
        self._add(
            day,
            20.4,
            "light.living_room",
            "on",
            "Film night",
            brightness=70,
            color_mode="color_temp",
            color_temp_kelvin=2200,
        )
        self._add(
            day,
            dusk + 0.8,
            "cover.living_room",
            "closed",
            "Blinds at dusk",
            current_position=0,
        )
        self._light(day, "kitchen", 17.4 + vary(0.2), 19.3 + vary(0.2), 100, "Noah")
        self._light(day, "kids_room", 18.9 + vary(0.2), 20.2 + vary(0.1), 55, "Emma")
        self._light(day, "bathroom", 19.4, 19.9, 80, "Emma")
        self._light(day, "bathroom", bed, bed + 0.25, 60, "Noah")
        self._light(day, "bedroom", bed + 0.1, bed + 0.8, 35, "Emma")
        self._add(day, bed, "cover.bedroom", "closed", "Good night", current_position=0)
        for clock in (17.2, 18.8, 19.35, 20.3, bed - 0.02, bed + 0.1):
            self._walk_through_hall(day, clock + vary(0.05), dark=True)

        title = self._random.choice(TITLES)
        self._add(
            day,
            20.35,
            "media_player.television",
            "playing",
            "Noah",
            media_title=title,
            media_content_type="tvshow",
            volume_level=0.3,
        )
        self._add(
            day,
            21.3,
            "media_player.television",
            "paused",
            "Emma",
            media_title=title,
            media_content_type="tvshow",
            volume_level=0.3,
        )
        self._add(
            day,
            21.5,
            "media_player.television",
            "playing",
            "Emma",
            media_title=title,
            media_content_type="tvshow",
            volume_level=0.3,
        )
        self._add(day, bed - 0.1, "media_player.television", "off", "Good night")

    def _working_day(self, day: datetime, vary: Any) -> None:
        for person, leaves, returns in (
            ("Emma", 7.95 + vary(0.1), 17.3 + vary(0.3)),
            ("Noah", 8.35 + vary(0.1), 16.6 + vary(0.3)),
        ):
            entity_id = f"person.{person.lower()}"
            self._use_front_door(day, leaves, person)
            self._add(day, leaves + 0.1, entity_id, "not_home")
            self._add(day, returns, entity_id, "home")
            self._use_front_door(day, returns + 0.02, person)
            self._walk_through_hall(day, leaves - 0.03, dark=False)
            self._walk_through_hall(day, returns + 0.05, dark=True)
        self._clean(day, 10.0 + vary(0.3), "Clean when nobody is home")

    def _weekend(self, day: datetime, vary: Any) -> None:
        self._use_front_door(day, 11.2 + vary(0.4), "Emma")
        self._add(day, 11.4, "person.emma", "not_home")
        self._add(day, 12.9 + vary(0.3), "person.emma", "home")
        self._use_front_door(day, 12.95, "Emma")
        self._clean(day, 14.0 + vary(0.4), "Noah")
        self._add(
            day,
            15.0,
            "media_player.television",
            "playing",
            "Noah",
            media_title="Saturday Match",
            media_content_type="tvshow",
            volume_level=0.4,
        )
        self._add(day, 16.7, "media_player.television", "off", "Noah")

    def _clean(self, day: datetime, clock: float, cause: str) -> None:
        self._add(day, clock, "vacuum.robbie", "cleaning", cause)
        self._add(day, clock + 0.9, "vacuum.robbie", "returning", cause)
        self._add(day, clock + 1.0, "vacuum.robbie", "docked")

    def _sun(self) -> None:
        moment = self._start - timedelta(days=1)
        while moment <= self._end:
            height = elevation(self._place, moment)
            state = "above_horizon" if height > -0.8 else "below_horizon"
            attributes = {
                **ENTITIES["sun.sun"].attributes,
                "elevation": round(height, 2),
                "rising": elevation(self._place, moment + timedelta(minutes=5))
                > height,
            }
            self._changes.append(Change(moment, "sun.sun", state, attributes))
            moment += timedelta(minutes=4)

    def _measure(self) -> None:
        """Sensors that follow from the rest."""
        inside = 18.0
        humidity = 52.0
        heated = None
        events = sorted(self._changes, key=lambda change: change.at)
        on_now: dict[str, bool] = {}
        next_event = 0
        moment = self._start - timedelta(hours=6)
        while moment <= self._end:
            while next_event < len(events) and events[next_event].at <= moment:
                change = events[next_event]
                active = change.state in ("on", "playing", "cleaning")
                on_now[change.entity_id] = active
                next_event += 1
            clock = moment.hour + moment.minute / 60
            sun = max(
                0.0, math.sin(math.radians(max(0, elevation(self._place, moment))))
            )
            clouds = 0.65 + 0.35 * math.sin(moment.timestamp() / 2300)
            outside = 5.5 + 3.2 * math.sin((clock - 9.5) / 24 * 2 * math.pi)
            outside += 0.8 * math.sin(moment.timestamp() / 40000)
            target = 20.5 if 6.5 <= clock < 22.5 else 17.0
            heating = inside < target - 0.15 if not heated else inside < target + 0.2
            inside += 0.055 if heating else -0.004 * (inside - outside) / 3
            showering = on_now.get("light.bathroom") and 6 < clock < 10
            humidity += 3.2 if showering else (52 - humidity) * 0.06
            lights = sum(on for name, on in on_now.items() if name.startswith("light."))
            power = 180 + 14 * lights + 25 * math.sin(moment.timestamp() / 700)
            power += 110 * on_now.get("media_player.television", False)
            power += 1900 * (17.5 <= clock < 18.4) + 900 * (wake_up_coffee(clock))
            power += self._random.uniform(-12, 12)
            minute = moment.minute
            self._reading(moment, "sensor.power", round(max(90, power)))
            if minute % 5 == 0:
                self._reading(moment, "sensor.solar_power", round(3400 * sun * clouds))
                self._reading(moment, "sensor.outside_temperature", round(outside, 1))
                self._reading(moment, "sensor.inside_temperature", round(inside, 1))
                self._reading(
                    moment, "sensor.bathroom_humidity", round(min(97, humidity))
                )
            if heating != heated or minute % 10 == 0:
                self._changes.append(
                    Change(
                        moment,
                        "climate.house",
                        "heat",
                        {
                            **ENTITIES["climate.house"].attributes,
                            "temperature": target,
                            "current_temperature": round(inside, 1),
                            "hvac_action": "heating" if heating else "idle",
                        },
                    )
                )
            heated = heating
            moment += timedelta(minutes=2)

    def _reading(self, moment: datetime, entity_id: str, value: float) -> None:
        self._changes.append(
            Change(moment, entity_id, str(value), ENTITIES[entity_id].attributes)
        )


def wake_up_coffee(clock: float) -> bool:
    """Somebody makes coffee."""
    return 7.2 <= clock < 7.35
