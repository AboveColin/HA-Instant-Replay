"""An invented house: sets the states that the simulated history ends with."""

import json
from pathlib import Path

import voluptuous as vol
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.helpers.typing import ConfigType

DOMAIN = "demo_house"
CONFIG_SCHEMA = vol.Schema({DOMAIN: vol.Any(None, dict)}, extra=vol.ALLOW_EXTRA)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set the states, and offer an action to change one."""
    states_file = Path(hass.config.path("states.json"))
    states = json.loads(await hass.async_add_executor_job(states_file.read_text))
    for entity_id, (state, attributes) in states.items():
        hass.states.async_set(entity_id, state, attributes)

    @callback
    def set_state(call: ServiceCall) -> None:
        entity_id = call.data["entity"]
        present = hass.states.get(entity_id)
        attributes = {
            **(present.attributes if present else {}),
            **call.data["attributes"],
        }
        hass.states.async_set(entity_id, call.data["state"], attributes)

    hass.services.async_register(
        DOMAIN,
        "set_state",
        set_state,
        vol.Schema(
            {
                vol.Required("entity"): str,
                vol.Required("state"): str,
                vol.Optional("attributes", default=dict): dict,
            }
        ),
    )
    return True
