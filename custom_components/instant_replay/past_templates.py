"""Render dashboard templates as if it is an earlier moment."""

from __future__ import annotations

from collections import ChainMap
from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Any

from homeassistant.core import HomeAssistant, State
from homeassistant.helpers.template import Template, TemplateEnvironment
from homeassistant.util import dt as dt_util
from jinja2 import pass_context


class PastStateMachine:
    """The states of an earlier moment, on top of the states of today."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Start with no moment."""
        self._present = hass.states
        self._past: dict[str, State] = {}
        self.taken_from_present: set[str] = set()

    def show(self, past: Iterable[State]) -> None:
        """Replace the states of the moment."""
        self._past = {state.entity_id: state for state in past}
        self.taken_from_present = set()

    @property
    def _states(self) -> dict[str, State]:
        """All states. Home Assistant reads this name for templates about all states."""
        return {state.entity_id: state for state in self.async_all()}

    def get(self, entity_id: str) -> State | None:
        """Return the state of one entity."""
        if (state := self._past.get(entity_id.lower())) is not None:
            return state
        if (state := self._present.get(entity_id)) is not None:
            self.taken_from_present.add(state.entity_id)
        return state

    def async_all(
        self, domain_filter: str | Iterable[str] | None = None
    ) -> list[State]:
        """Return all states, or those of some domains."""
        states = (
            self.get(entity_id)
            for entity_id in self._present.async_entity_ids(domain_filter)
        )
        return [state for state in states if state is not None]

    def __getattr__(self, name: str) -> Any:
        """Leave everything else to the real states."""
        return getattr(self._present, name)


class PastHomeAssistant:
    """Home Assistant as a template sees it, with the states and clock of the past."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Wrap the running Home Assistant."""
        self._hass = hass
        self.states = PastStateMachine(hass)
        self.data: ChainMap[Any, Any] = ChainMap({}, hass.data)

    def __getattr__(self, name: str) -> Any:
        """Leave everything else to the running Home Assistant."""
        return getattr(self._hass, name)


class PastTemplateRenderer:
    """Renders templates about an earlier moment.

    Home Assistant caches template objects for as long as it runs, so there must be
    one renderer and not one per request.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Prepare a template environment of its own."""
        self._hass = PastHomeAssistant(hass)
        self._moment = dt_util.utcnow()
        environment = TemplateEnvironment(self._hass)  # type: ignore[arg-type]
        self._use_clock_of_the_past(environment)
        self._environment = environment

    def show(self, moment: datetime, states: Iterable[State]) -> None:
        """Choose the moment."""
        self._moment = moment
        self._hass.states.show(states)

    def render(
        self, template: str, variables: dict[str, Any] | None
    ) -> tuple[Any, set[str]]:
        """Return the result, and the entities whose past was not given."""
        past_template = PastTemplate(template, self._hass, self._environment)
        self._hass.states.taken_from_present = set()
        result = past_template.async_render(variables)
        return result, self._hass.states.taken_from_present

    def _use_clock_of_the_past(self, environment: TemplateEnvironment) -> None:
        """Replace every template function that looks at the clock."""

        def now() -> datetime:
            return dt_util.as_local(self._moment)

        def today_at(time: str = "") -> datetime:
            day = now().replace(hour=0, minute=0, second=0, microsecond=0)
            if not time:
                return day
            if (time_of_day := dt_util.parse_time(time)) is None:
                raise ValueError(f"could not convert str to datetime: '{time}'")
            return datetime.combine(day, time_of_day, day.tzinfo)

        def seen_from_today(function_name: str) -> Any:
            real_function = environment.globals[function_name]

            def function(value: Any, *arguments: Any, **options: Any) -> Any:
                if not isinstance(value, datetime):
                    return value
                # In UTC, because in local time an hour goes missing when summer ends.
                in_utc = dt_util.as_utc(value)
                since_the_moment: timedelta = dt_util.utcnow() - self._moment
                moved = real_function(
                    None, in_utc + since_the_moment, *arguments, **options
                )
                return value if isinstance(moved, datetime) else moved

            return function

        functions = {"now": now, "utcnow": lambda: self._moment, "today_at": today_at}
        for name in ("relative_time", "time_since", "time_until"):
            functions[name] = seen_from_today(name)
        for name, function in functions.items():
            evaluated_every_time = _without_context(function)
            environment.globals[name] = evaluated_every_time
            if name in environment.filters:
                environment.filters[name] = evaluated_every_time


class PastTemplate(Template):
    """A template with an environment of its own."""

    __slots__ = ("_past_environment",)

    def __init__(
        self,
        template: str,
        hass: PastHomeAssistant,
        environment: TemplateEnvironment,
    ) -> None:
        """Keep the environment."""
        super().__init__(template, hass)  # type: ignore[arg-type]
        self._past_environment = environment

    @property
    def _env(self) -> TemplateEnvironment:
        return self._past_environment


def _without_context(function: Any) -> Any:
    """Jinja calculates a function without context only once, when it compiles."""

    @pass_context
    def with_context(_context: Any, *arguments: Any, **options: Any) -> Any:
        return function(*arguments, **options)

    return with_context
