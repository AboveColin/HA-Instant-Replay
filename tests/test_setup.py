"""Tests for setting up, the options and the script that pages load."""

from http import HTTPStatus

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL
from homeassistant.config_entries import SOURCE_USER
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.typing import (
    ClientSessionGenerator,
    WebSocketGenerator,
)

DOMAIN = "instant_replay"


async def _add_entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Instant Replay")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_adding_it_asks_only_for_confirmation(hass: HomeAssistant) -> None:
    """One step without questions, and only once."""
    flow = hass.config_entries.flow
    form = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert form["type"] is FlowResultType.FORM
    result = await flow.async_configure(form["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    again = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert again["reason"] == "single_instance_allowed"


async def test_pages_load_the_script_until_it_is_removed(
    hass: HomeAssistant, hass_client: ClientSessionGenerator
) -> None:
    """The script and the files that it imports are served."""
    entry = await _add_entry(hass)
    scripts = [
        url for url in hass.data[DATA_EXTRA_MODULE_URL].urls if DOMAIN in str(url)
    ]
    assert len(scripts) == 1
    client = await hass_client()
    folder = scripts[0].rsplit("/", 1)[0]
    for name in ("instant-replay.js", "bar.js", "replay.js", "house.js"):
        response = await client.get(f"{folder}/{name}")
        assert response.status == HTTPStatus.OK
        assert "javascript" in response.headers["Content-Type"]

    assert await hass.config_entries.async_unload(entry.entry_id)
    assert not [
        url for url in hass.data[DATA_EXTRA_MODULE_URL].urls if DOMAIN in str(url)
    ]
    assert await hass.config_entries.async_setup(entry.entry_id)


async def test_the_page_learns_the_options(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    """The button is there unless the user turned it off."""
    entry = await _add_entry(hass)
    client = await hass_ws_client()
    await client.send_json_auto_id({"type": "instant_replay/info"})
    answer = await client.receive_json()
    assert answer["result"] == {"days_kept": 10, "show_button": True}

    form = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        form["flow_id"], {"show_button": False}
    )
    await client.send_json_auto_id({"type": "instant_replay/info"})
    assert (await client.receive_json())["result"]["show_button"] is False


async def test_the_play_action_reaches_the_pages(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    """Every page hears it, and decides itself whether it shows that dashboard."""
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client()
    await client.send_json_auto_id({"type": "instant_replay/subscribe"})
    assert (await client.receive_json())["success"]
    await hass.services.async_call(
        DOMAIN, "play", {"dashboard": "/wall/home"}, blocking=True
    )
    message = await client.receive_json()
    assert message["event"] == {"dashboard": "/wall/home", "seconds": 60}
