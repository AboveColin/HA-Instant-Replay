"""Config flow for Instant Replay."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback

from .const import DOMAIN, OPTION_SHOW_BUTTON


class InstantReplayConfigFlow(ConfigFlow, domain=DOMAIN):
    """There is nothing to fill in, only to confirm."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for confirmation."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="Instant Replay", data={})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Return the options."""
        return InstantReplayOptionsFlow()


class InstantReplayOptionsFlow(OptionsFlow):
    """Options of Instant Replay."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask whether dashboards show the button."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        show_button = self.config_entry.options.get(OPTION_SHOW_BUTTON, True)
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(
                {vol.Required(OPTION_SHOW_BUTTON, default=show_button): bool}
            ),
        )
