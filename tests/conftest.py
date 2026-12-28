"""Fixtures for the tests of Instant Replay."""

import pytest


@pytest.fixture(autouse=True)
def _use_custom_integrations(
    recorder_mock: None, enable_custom_integrations: None
) -> None:
    """Load the integration from this repository, with a recorder."""
