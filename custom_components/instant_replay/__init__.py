"""Instant Replay: play back your house on the dashboards you already have."""

from __future__ import annotations

from hashlib import sha256
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from . import services, websocket
from .const import DOMAIN

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

FRONTEND_FOLDER = Path(__file__).parent / "frontend"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up what stays the same until Home Assistant restarts."""
    # The content decides the address, so a browser never keeps an old version.
    version = await hass.async_add_executor_job(_frontend_version)
    folder_url = f"/{DOMAIN}/{version}"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(folder_url, str(FRONTEND_FOLDER), cache_headers=True)]
    )
    hass.data[DOMAIN] = f"{folder_url}/instant-replay.js"
    websocket.async_register(hass)
    services.async_register(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Load the replay on every page."""
    script_url = hass.data[DOMAIN]
    add_extra_js_url(hass, script_url)
    entry.async_on_unload(lambda: remove_extra_js_url(hass, script_url))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Stop loading the replay on new pages."""
    return True


def _frontend_version() -> str:
    content = sha256()
    for script in sorted(FRONTEND_FOLDER.glob("*.js")):
        content.update(script.read_bytes())
    return content.hexdigest()[:12]
