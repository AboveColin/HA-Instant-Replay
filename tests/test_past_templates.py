"""Tests for templates about an earlier moment."""

import gc
from datetime import datetime, timedelta
from typing import Any

import pytest
from homeassistant.core import HomeAssistant, State
from homeassistant.exceptions import TemplateError
from homeassistant.helpers.template import Template
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from custom_components.instant_replay.past_templates import PastTemplateRenderer

MOMENT = datetime(2026, 5, 1, 19, 30, tzinfo=dt_util.UTC)


@pytest.fixture(name="renderer")
async def _renderer(hass: HomeAssistant) -> PastTemplateRenderer:
    """Return a renderer for a house that was dark, while now a light is on."""
    await hass.config.async_set_time_zone("Europe/London")
    hass.states.async_set("light.hall", "on", {"brightness": 200})
    hass.states.async_set("light.porch", "on")
    hass.states.async_set("sensor.outside", "20.5", {"unit_of_measurement": "°C"})
    renderer = PastTemplateRenderer(hass)
    changed = MOMENT - timedelta(hours=2)
    renderer.show(
        MOMENT,
        [
            State("light.hall", "off", {"brightness": None}, changed, None, changed),
            State("sensor.outside", "4.0", {"unit_of_measurement": "°C"}),
        ],
    )
    return renderer


@pytest.mark.parametrize(
    ("template", "expected"),
    [
        ("{{ states('light.hall') }}", "off"),
        ("{{ states.light.hall.state }}", "off"),
        ("{{ is_state('light.hall', 'on') }}", False),
        ("{{ state_attr('light.hall', 'brightness') }}", None),
        ("{{ states('sensor.outside') | float + 1 }}", 5.0),
        ("{{ states('sensor.outside', with_unit=True) }}", "4.0 °C"),
        ("{{ states('sensor.nothing') }}", "unknown"),
        ("{{ now().strftime('%Y-%m-%d %H:%M') }}", "2026-05-01 20:30"),
        ("{{ utcnow().hour }}", 19),
        ("{{ today_at('21:00') > now() }}", True),
        ("{{ today_at().strftime('%d %H:%M') }}", "01 00:00"),
        ("{{ relative_time(states.light.hall.last_changed) }}", "2 hours"),
        ("{{ states.light.hall.last_changed | relative_time }}", "2 hours"),
        ("{{ time_since(now() - timedelta(minutes=90), 2) }}", "1 hour 30 minutes"),
        ("{{ time_until(today_at('23:30')) }}", "3 hours"),
        ("{{ time_since('no time') }}", "no time"),
        ("{{ time_since(today_at('23:00')) == today_at('23:00') }}", True),
        ("{{ states.light | selectattr('state', 'eq', 'on') | list | count }}", 1),
        ("{{ states | map(attribute='entity_id') | sort | first }}", "light.hall"),
        ("{{ who }}", "me"),
    ],
)
async def test_a_template_sees_the_past(
    renderer: PastTemplateRenderer, template: str, expected: Any
) -> None:
    """States, attributes and the clock are those of the moment."""
    result, _ = renderer.render(template, {"who": "me"})
    assert result == expected


async def test_it_tells_which_entities_came_from_today(
    renderer: PastTemplateRenderer,
) -> None:
    """The page then sends their past."""
    template = "{{ states('light.hall') }}{{ states('light.porch') }}"
    assert renderer.render(template, None) == ("offon", {"light.porch"})
    assert renderer.render("{{ states('light.hall') }}", None)[1] == set()
    assert renderer.render("{{ states.light | list | count }}", None)[1] == {
        "light.porch"
    }


async def test_templates_of_today_do_not_notice(
    hass: HomeAssistant, renderer: PastTemplateRenderer
) -> None:
    """The renderer has its own environment."""
    template = "{{ states('light.hall') }} {{ now().year }}"
    present = f"on {dt_util.now().year}"
    assert Template(template, hass).async_render() == present
    assert renderer.render(template, None)[0] == "off 2026"
    assert Template(template, hass).async_render() == present


async def test_nothing_is_calculated_when_a_template_is_compiled(
    renderer: PastTemplateRenderer,
) -> None:
    """The same template gives another time at another moment."""
    template = "{{ now().hour }}"
    assert renderer.render(template, None)[0] == 20
    renderer.show(MOMENT + timedelta(hours=3), [])
    assert renderer.render(template, None)[0] == 23


async def test_the_states_of_a_moment_are_let_go(
    renderer: PastTemplateRenderer,
) -> None:
    """A replay shows thousands of moments, so none may stay in memory."""
    template = "{{ states.light.hall.state }}{{ states.light | list | count }}"
    for number in range(2000):
        state = State("light.hall", "off", {"number": number})
        renderer.show(MOMENT + timedelta(minutes=number), [state])
        renderer.render(template, None)
    del state
    gc.collect()
    kept = {
        thing.attributes["number"]
        for thing in gc.get_objects()
        if isinstance(thing, State) and "number" in thing.attributes
    }
    # Home Assistant itself keeps two lists of at most 512 states for templates.
    assert len(kept) <= 1025


async def test_the_page_can_ask_for_templates(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    """One bad template does not stop the others."""
    assert await async_setup_component(hass, "instant_replay", {})
    hass.states.async_set("light.hall", "on")
    hass.states.async_set("light.porch", "on")
    client = await hass_ws_client()
    past = {
        "state": "off",
        "attributes": {},
        "last_changed": "2026-05-01T17:30:00.000Z",
        "last_updated": "2026-05-01T17:30:00.000Z",
    }
    await client.send_json_auto_id(
        {
            "type": "instant_replay/render_templates",
            "moment": MOMENT.timestamp(),
            "states": {"light.hall": past},
            "templates": [
                {"template": "{{ states('light.hall') }}"},
                {"template": "{{ nothing.at.all }}", "variables": {}},
                {
                    "template": "{{ states('light.porch') ~ user }}",
                    "variables": {"user": 1},
                },
            ],
        }
    )
    results = (await client.receive_json())["result"]
    assert results[0] == {"result": "off", "not_given": []}
    assert "undefined" in results[1]["error"]
    assert results[2] == {"result": "on1", "not_given": ["light.porch"]}


async def test_a_broken_template_is_an_error(renderer: PastTemplateRenderer) -> None:
    """The caller handles it."""
    with pytest.raises(TemplateError):
        renderer.render("{{ states( }}", None)
