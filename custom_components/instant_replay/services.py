"""Actions of Instant Replay."""

from __future__ import annotations

import voluptuous as vol
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send

from .const import DOMAIN, SIGNAL_PLAY

PLAY_SCHEMA = vol.Schema(
    {
        vol.Required("dashboard"): vol.All(cv.string, vol.Match(r"^/")),
        vol.Optional("seconds", default=60): vol.All(
            vol.Coerce(int), vol.Range(min=10, max=600)
        ),
    }
)


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the actions."""

    @callback
    def play(call: ServiceCall) -> None:
        async_dispatcher_send(hass, SIGNAL_PLAY, dict(call.data))

    hass.services.async_register(DOMAIN, "play", play, schema=PLAY_SCHEMA)
