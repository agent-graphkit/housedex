"""The Life Hub's graph in Home Assistant (FEAT-084).

Home Assistant calls the Life Hub, and the browser calls Home Assistant. So the Life Hub's token stays on the
server. The token can do everything a person can, which is why this component has one command, and that only reads.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from pathlib import Path
from typing import Any

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

_LOGGER = logging.getLogger(__name__)

DOMAIN = "lifehub"
FRONTEND = Path(__file__).parent / "frontend"
TIMEOUT = aiohttp.ClientTimeout(total=15)

NODE_FIELDS = ("id", "kind", "type", "type_label", "domain", "title", "status", "path")
EDGE_FIELDS = ("id", "type", "from", "to", "status")

CONFIG_SCHEMA = vol.Schema(
    {
        DOMAIN: vol.Schema(
            {
                vol.Required(CONF_URL): cv.url,
                vol.Required(CONF_TOKEN): cv.string,
            }
        )
    },
    extra=vol.ALLOW_EXTRA,
)


class LifeHubError(Exception):
    """A problem that the card explains to the user."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class LifeHubReader:
    """The two reads that the graph view needs."""

    def __init__(self, session: aiohttp.ClientSession, url: str, token: str) -> None:
        self._session = session
        self._url = url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}"}

    async def _call(self, method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        try:
            async with self._session.request(
                method, f"{self._url}{path}", json=body, headers=self._headers, timeout=TIMEOUT, allow_redirects=False
            ) as response:
                if response.status in (401, 403):
                    raise LifeHubError("refused", "The Life Hub refused Home Assistant's token or address.")
                if response.status != 200:
                    raise LifeHubError("failed", f"The Life Hub answered with an error ({response.status}).")
                return await response.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            _LOGGER.warning("The Life Hub did not answer: %s", type(err).__name__)
            raise LifeHubError("unreachable", "Home Assistant cannot reach the Life Hub.") from err

    async def graph(self) -> dict[str, Any]:
        """Everything in effect or proposed, with the names of the domains."""
        answer, model = await asyncio.gather(
            self._call("POST", "/graph/query", {"name": "explorer-graph", "params": {"include_notes": True}}),
            self._call("GET", "/model"),
        )
        rows = answer["rows"]
        return {
            "nodes": [{f: r.get(f) for f in NODE_FIELDS} for r in rows if r["element"] == "node"],
            "edges": [{f: r.get(f) for f in EDGE_FIELDS} for r in rows if r["element"] == "edge"],
            "domains": [{"id": d["id"], "title": d.get("title") or d["id"]} for d in model["domains"]],
            "truncated": bool(answer.get("truncated")),
        }


def _version() -> str:
    """Changes with the card's files, so that a browser never keeps an old card."""
    digest = hashlib.sha256()
    for file in sorted(f for f in FRONTEND.rglob("*") if f.suffix in (".js", ".css")):
        digest.update(file.read_bytes())
    return digest.hexdigest()[:12]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the card and answer its one command."""
    settings = config[DOMAIN]
    hass.data[DOMAIN] = LifeHubReader(async_get_clientsession(hass), settings[CONF_URL], settings[CONF_TOKEN])
    if not await hass.async_add_executor_job((FRONTEND / "lib" / "force.js").is_file):
        _LOGGER.warning("The drawing libraries are missing, so the graph shows as a list. Build them first: see the README")
    base = f"/lifehub_static/{await hass.async_add_executor_job(_version)}"
    await hass.http.async_register_static_paths([StaticPathConfig(base, str(FRONTEND), True)])
    add_extra_js_url(hass, f"{base}/card.js")
    websocket_api.async_register_command(hass, websocket_graph)
    return True


@callback
@websocket_api.websocket_command({vol.Required("type"): "lifehub/graph"})
@websocket_api.async_response
async def websocket_graph(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the graph to a signed-in user."""
    try:
        connection.send_result(msg["id"], await hass.data[DOMAIN].graph())
    except LifeHubError as err:
        connection.send_error(msg["id"], err.code, str(err))
