"""Starts Home Assistant with the invented house and its simulated history.

Usage: python demo/run.py [--port 8199] [--folder .demo] [--days 3]
Writes the address and an access token to <folder>/access.json when it is ready.
"""

from __future__ import annotations

import argparse
import json
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from importlib.util import find_spec
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).parent))

from history import write_database
from house import Simulation, hours_from_utc, time_zone_name

HERE = Path(__file__).parent
CLIENT = "http://127.0.0.1/"


def prepare(folder: Path, port: int, days: int) -> None:
    """Make a new configuration folder."""
    shutil.rmtree(folder, ignore_errors=True)
    shutil.copytree(HERE / "config", folder)
    components = folder / "custom_components"
    shutil.copytree(HERE / "custom_components", components)
    (components / "instant_replay").symlink_to(
        (HERE.parent / "custom_components" / "instant_replay").resolve()
    )
    _write_network_settings(folder, port)
    _add_editable_dashboard(folder)
    now = datetime.now(UTC)
    hours = hours_from_utc(now)
    configuration = folder / "configuration.yaml"
    configuration.write_text(
        configuration.read_text()
        .replace("LONGITUDE", str(15.0 * hours))
        .replace("TIME_ZONE", time_zone_name(hours))
    )
    changes = Simulation(now - timedelta(days=days), now - timedelta(minutes=1)).run()
    last_states = write_database(folder / "home-assistant_v2.db", changes)
    last_states["sensor.not_recorded"] = ("5", {"friendly_name": "Not recorded"})
    (folder / "states.json").write_text(json.dumps(last_states, ensure_ascii=False))


def _write_network_settings(folder: Path, port: int) -> None:
    """Choose the port in the storage, because a change in YAML asks for a click.

    Older versions of Home Assistant only read YAML.
    """
    if find_spec("homeassistant.components.http.config") is None:
        with (folder / "configuration.yaml").open("a") as configuration:
            configuration.write(
                f"\nhttp:\n  server_host: 127.0.0.1\n  server_port: {port}\n"
            )
    settings = {"server_port": port, "server_host": ["127.0.0.1"]}
    content = {
        "version": 3,
        "minor_version": 2,
        "key": "http",
        "data": {
            "stable": {
                **settings,
                "ssl_peer_certificate_remote": False,
                "cors_allowed_origins": [],
                "login_attempts_threshold": -1,
                "ip_ban_enabled": False,
                "ssl_profile": "intermediate_v6",
                "use_x_frame_options": True,
                "created_at": datetime.now(UTC).isoformat(),
                "error": None,
                "error_message": None,
            },
            "pending": None,
            "yaml_migration_done": True,
        },
    }
    (folder / ".storage").mkdir(exist_ok=True)
    (folder / ".storage" / "http").write_text(json.dumps(content))


def _add_editable_dashboard(folder: Path) -> None:
    """Add a dashboard that can be edited, because one from YAML can not."""
    dashboard = {
        "id": "editable_house",
        "url_path": "editable-house",
        "title": "Editable",
        "mode": "storage",
        "show_in_sidebar": True,
        "require_admin": False,
    }
    card = {"type": "tile", "entity": "light.kitchen"}
    config = {"views": [{"title": "Home", "path": "home", "cards": [card]}]}
    for key, data in {
        "lovelace_dashboards": {"items": [dashboard]},
        "lovelace.editable_house": {"config": config},
    }.items():
        content = {"version": 1, "minor_version": 1, "key": key, "data": data}
        (folder / ".storage" / key).write_text(json.dumps(content))


def call(
    address: str,
    path: str,
    data: dict | None = None,
    token: str = "",
    form: bool = False,
    method: str | None = None,
) -> Any:
    """Call the API of Home Assistant."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    body = None
    if data is not None:
        if form:
            body = "&".join(f"{key}={value}" for key, value in data.items()).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
    request = urllib.request.Request(address + path, body, headers, method=method)
    with urllib.request.urlopen(request, timeout=20) as response:
        text = response.read()
    return json.loads(text) if text else None


def wait_until_it_answers(
    address: str, process: subprocess.Popen, seconds: int
) -> None:
    """Wait for the first answer."""
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if process.poll() is not None:
            raise SystemExit(
                f"Home Assistant stopped with exit code {process.returncode}"
            )
        try:
            call(address, "/api/onboarding")
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            time.sleep(0.5)
        else:
            return
    raise SystemExit(f"Home Assistant did not answer within {seconds} seconds")


def wait_until_it_runs(address: str, token: str, seconds: int) -> dict[str, Any]:
    """Wait until everything is loaded, because a page that opens earlier can hang."""
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        configuration = call(address, "/api/config", token=token)
        if configuration["state"] == "RUNNING":
            return configuration
        time.sleep(0.5)
    raise SystemExit(f"Home Assistant was not running within {seconds} seconds")


def onboard(address: str) -> str:
    """Make a user, skip the questions and add Instant Replay. Return a token."""
    user = {
        "name": "Demo",
        "username": "demo",
        "password": "demo",
        "client_id": CLIENT,
        "language": "en",
    }
    code = call(address, "/api/onboarding/users", user)["auth_code"]
    grant = {"grant_type": "authorization_code", "code": code, "client_id": CLIENT}
    token = call(address, "/auth/token", grant, form=True)["access_token"]
    for step in ("core_config", "analytics"):
        call(address, f"/api/onboarding/{step}", {}, token)
    done = {"client_id": CLIENT, "redirect_uri": CLIENT}
    call(address, "/api/onboarding/integration", done, token)
    flow = call(
        address,
        "/api/config/config_entries/flow",
        {"handler": "instant_replay"},
        token,
    )
    call(address, f"/api/config/config_entries/flow/{flow['flow_id']}", {}, token)
    _make_demo_user_emma(address, token)
    return token


def _make_demo_user_emma(address: str, token: str) -> None:
    """Link the person Emma to the user who logs in, as in a real house."""
    states = {
        state["entity_id"]: state for state in call(address, "/api/states", token=token)
    }
    attributes = {"user_id": states["person.demo"]["attributes"]["user_id"]}
    data = {"entity": "person.emma", "state": "home", "attributes": attributes}
    call(address, "/api/services/demo_house/set_state", data, token)
    call(address, "/api/states/person.demo", token=token, method="DELETE")


def main() -> None:
    """Prepare, start and wait."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8199)
    parser.add_argument("--folder", type=Path, default=HERE.parent / ".demo")
    parser.add_argument("--days", type=int, default=3)
    options = parser.parse_args()
    folder = options.folder.resolve()
    prepare(folder, options.port, options.days)
    address = f"http://127.0.0.1:{options.port}"
    command = [sys.executable, "-m", "homeassistant", "--config", str(folder)]
    process = subprocess.Popen(command, cwd=folder)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())
    try:
        wait_until_it_answers(address, process, 180)
        token = onboard(address)
        time_zone = wait_until_it_runs(address, token, 180)["time_zone"]
        access = {"address": address, "token": token, "timeZone": time_zone}
        (folder / "access.json").write_text(json.dumps(access))
        print(f"Ready: {address} (user demo, password demo)", flush=True)
        process.wait()
    finally:
        process.terminate()
        process.wait()


if __name__ == "__main__":
    main()
