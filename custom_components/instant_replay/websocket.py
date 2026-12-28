"""Websocket commands for the replay in the browser."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant, State, callback
from homeassistant.exceptions import TemplateError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.singleton import singleton
from homeassistant.util import dt as dt_util

from .const import DOMAIN, OPTION_SHOW_BUTTON, SIGNAL_PLAY
from .past_templates import PastTemplateRenderer


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the commands."""
    websocket_api.async_register_command(hass, handle_info)
    websocket_api.async_register_command(hass, handle_render_templates)
    websocket_api.async_register_command(hass, handle_subscribe)


@websocket_api.websocket_command({vol.Required("type"): "instant_replay/info"})
@callback
def handle_info(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    message: dict[str, Any],
) -> None:
    """Tell how many days there are to look back on, and the options."""
    entries = hass.config_entries.async_entries(DOMAIN)
    options = entries[0].options if entries else {}
    connection.send_result(
        message["id"],
        {
            "days_kept": get_instance(hass).keep_days,
            OPTION_SHOW_BUTTON: options.get(OPTION_SHOW_BUTTON, True),
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "instant_replay/render_templates",
        vol.Required("moment"): vol.Coerce(float),
        vol.Required("states"): {str: dict},
        vol.Required("templates"): [
            {
                vol.Required("template"): str,
                vol.Optional("variables"): vol.Any(dict, None),
            }
        ],
    }
)
@callback
def handle_render_templates(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    message: dict[str, Any],
) -> None:
    """Render templates with the states of an earlier moment, which the browser has."""
    renderer = _async_get_renderer(hass)
    renderer.show(
        dt_util.utc_from_timestamp(message["moment"]),
        [
            _state_from_browser(entity_id, state)
            for entity_id, state in message["states"].items()
        ],
    )
    may_read = connection.user.permissions.check_entity
    results: list[dict[str, Any]] = []
    for asked in message["templates"]:
        try:
            result, not_given = renderer.render(
                asked["template"], asked.get("variables")
            )
        except TemplateError as error:
            results.append({"error": str(error)})
            continue
        results.append(
            {
                "result": result,
                "not_given": sorted(
                    entity_id
                    for entity_id in not_given
                    if may_read(entity_id, POLICY_READ)
                ),
            }
        )
    connection.send_result(message["id"], results)


@websocket_api.websocket_command({vol.Required("type"): "instant_replay/subscribe"})
@callback
def handle_subscribe(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    message: dict[str, Any],
) -> None:
    """Pass on the calls of the play action."""

    @callback
    def forward(request: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(message["id"], request))

    connection.subscriptions[message["id"]] = async_dispatcher_connect(
        hass, SIGNAL_PLAY, forward
    )
    connection.send_result(message["id"])


@singleton(f"{DOMAIN}_renderer")
@callback
def _async_get_renderer(hass: HomeAssistant) -> PastTemplateRenderer:
    return PastTemplateRenderer(hass)


def _state_from_browser(entity_id: str, state: dict[str, Any]) -> State:
    return State(
        entity_id,
        state["state"],
        state["attributes"],
        last_changed=dt_util.parse_datetime(state["last_changed"]),
        last_updated=dt_util.parse_datetime(state["last_updated"]),
        validate_entity_id=False,
    )
