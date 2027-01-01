"""Housedex's graph in Home Assistant (FEAT-084), and the changes a person makes there (FEAT-091).

Home Assistant calls Housedex, and the browser calls Home Assistant. So Housedex's token stays on the
server. The token can do everything a person can, which is why this component passes on a short, fixed list of
changes, and only for an administrator who signed in: never for a long-lived access token, which is what programs
and agents use. For the same reason it has no services, entities or events.
"""

from __future__ import annotations

import asyncio
import hashlib
from collections.abc import Awaitable, Callable
import logging
from pathlib import Path
from typing import Any
from urllib.parse import quote

import aiohttp
import voluptuous as vol

from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

_LOGGER = logging.getLogger(__name__)

DOMAIN = "housedex"
FRONTEND = Path(__file__).parent / "frontend"
TIMEOUT = aiohttp.ClientTimeout(total=15)

NODE_FIELDS = ("id", "kind", "type", "type_label", "domain", "title", "status", "path", "source_kind")
EDGE_FIELDS = ("id", "type", "from", "to", "status")
REVIEW_FIELDS = ("id", "kind", "title", "proposal", "original", "replaces", "evidence", "nodes", "batch", "content")

ID = vol.All(cv.string, vol.Match(r"^[A-Za-z0-9_.-]{1,200}\Z"))
QUEUE_ID = vol.All(cv.string, vol.Match(r"^(edge|node|content):[A-Za-z0-9_.-]{1,200}\Z"))
TEXT_ID = vol.All(cv.string, vol.Match(r"^content:[A-Za-z0-9_.-]{1,200}\Z"))
# The version of the Housedex API that these calls are written for.
API_VERSION = "2"
NAME = vol.All(cv.string, vol.Strip, vol.Length(min=1, max=200))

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


class HousedexError(Exception):
    """A problem that the card explains to the user."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class Housedex:
    """The calls to Housedex that the graph view needs, and no others."""

    def __init__(self, session: aiohttp.ClientSession, url: str, token: str) -> None:
        self._session = session
        self._url = url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}", "graphkit-api-version": API_VERSION}

    async def _call(self, method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        try:
            async with self._session.request(
                method, f"{self._url}{path}", json=body, headers=self._headers, timeout=TIMEOUT, allow_redirects=False
            ) as response:
                if response.status in (401, 403):
                    raise HousedexError("refused", "Housedex refused Home Assistant's token or address.")
                if 400 <= response.status < 500:
                    # Housedex's own reason, such as a link that the model does not allow.
                    error = (await response.json()).get("error", {})
                    if error.get("code") == "unsupported-version":
                        raise HousedexError("failed", "Housedex and its Home Assistant integration do not fit together. Update both.")
                    reason = error.get("message", "")
                    raise HousedexError("refused_change", f"Housedex did not accept this. {reason}".strip())
                if not 200 <= response.status < 300:
                    raise HousedexError("failed", f"Housedex answered with an error ({response.status}).")
                return await response.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            _LOGGER.warning("Housedex did not answer: %s", type(err).__name__)
            raise HousedexError("unreachable", "Home Assistant cannot reach Housedex.") from err

    async def graph(self) -> dict[str, Any]:
        """Everything in effect or proposed, with the names of the domains."""
        answer, model = await asyncio.gather(
            self._call("GET", "/graph?include_notes=true&include_proposals=true"),
            self._call("GET", "/model"),
        )
        rows = answer["items"]
        return {
            "nodes": [{f: r.get(f) for f in NODE_FIELDS} for r in rows if r["element"] == "node"],
            "edges": [{f: r.get(f) for f in EDGE_FIELDS} for r in rows if r["element"] == "edge"],
            "domains": [{"id": d["id"], "title": d.get("title") or d["id"]} for d in model["domains"]],
            "types": [{"name": t["name"], "label": t.get("label") or t["name"]} for t in model["types"]],
            "relations": [{f: r[f] for f in ("type", "from", "to", "cardinality")} for r in model["relations"]],
            "truncated": bool(answer.get("truncated")),
        }

    async def review(self) -> dict[str, Any]:
        """What waits for a person."""
        answer = await self._call("GET", "/proposals")
        return {
            "items": [{f: i.get(f) for f in REVIEW_FIELDS} for i in answer["items"]],
            "batches": [{f: b.get(f) for f in ("id", "title", "rationale")} for b in answer.get("batches", [])],
        }

    async def add(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Add a thing, with the item it was made from and its place. All of it, or nothing."""
        thing = (await self._call("POST", "/nodes", {"type": msg["thing_type"], "title": msg["title"]}))["node_id"]
        wanted = (("HAS_SOURCE", msg.get("source")), ("STORED_IN", msg.get("place")))
        try:
            if edges := [{"type": relation, "to": to} for relation, to in wanted if to]:
                await self._set_edges(thing, edges)
        except HousedexError:
            await self._retire(thing)
            raise
        return {"id": thing}

    async def link(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Link two things. A link of which there can be one replaces the one that was there."""
        await self._set_edges(msg["from"], [{"type": msg["relation"], "to": msg["to"]}])
        return {}

    async def unlink(self, msg: dict[str, Any]) -> dict[str, Any]:
        """End a link."""
        await self._change(msg["link"], {"retire": True})
        return {}

    async def rename(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Give a thing another name."""
        await self._change(msg["thing"], {"title": msg["title"]})
        return {}

    async def remove(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Take a thing out of the graph, with its links. Housedex keeps it as history."""
        await self._retire(msg["thing"])
        return {}

    async def decide(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Accept or reject what waits."""
        body = {"decision": "confirm" if msg["accept"] else "reject", "ids": msg["ids"]}
        answer = await self._call("POST", "/proposals/decide", body)
        return {"decided": len(answer.get("results", [])), "skipped": len(answer.get("skipped", []))}

    async def accept_text(self, msg: dict[str, Any]) -> dict[str, Any]:
        """Accept one change to a text. Housedex checks the text first, so it goes on its own."""
        answer = await self._call("POST", f"/proposals/{quote(msg['text'], safe='')}/decide", {"decision": "confirm"})
        content = answer.get("content") or {}
        return {"status": content.get("status"), "reason": content.get("reason")}

    async def _set_edges(self, start: str, edges: list[dict[str, Any]]) -> None:
        answer = await self._call("POST", f"/nodes/{quote(start, safe='')}/edges", {"edges": edges})
        for result in answer["results"]:
            if result["outcome"] == "refused":
                raise HousedexError("refused_change", f"Housedex did not accept this link. {result.get('reason', '')}".strip())

    async def _retire(self, thing: str) -> None:
        await self._call("POST", f"/nodes/{quote(thing, safe='')}/retire", {"status": "archived"})

    async def _change(self, target: str, values: dict[str, Any]) -> None:
        """Housedex changes what is there through a proposal, which the person who asked accepts at once."""
        proposal = await self._call("POST", "/proposals", {"target": target, "values": values})
        if not proposal.get("id") or proposal.get("outcome") == "refused":
            raise HousedexError("refused_change", f"Housedex did not accept this. {proposal.get('reason', '')}".strip())
        item = quote(proposal["id"], safe="")
        try:
            await self._call("POST", f"/proposals/{item}/decide", {"decision": "confirm"})
        except HousedexError:
            await self._call("POST", f"/proposals/{item}/decide", {"decision": "reject"})
            raise


def _version() -> str:
    """Changes with the card's files, so that a browser never keeps an old card."""
    digest = hashlib.sha256()
    for file in sorted(f for f in FRONTEND.rglob("*") if f.suffix in (".js", ".css")):
        digest.update(file.read_bytes())
    return digest.hexdigest()[:12]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the card and answer its commands."""
    settings = config[DOMAIN]
    hass.data[DOMAIN] = Housedex(async_get_clientsession(hass), settings[CONF_URL], settings[CONF_TOKEN])
    if not await hass.async_add_executor_job((FRONTEND / "lib" / "force.js").is_file):
        _LOGGER.warning("The drawing libraries are missing, so the graph shows as a list. Build them first: see the README")
    base = f"/housedex_static/{await hass.async_add_executor_job(_version)}"
    await hass.http.async_register_static_paths([StaticPathConfig(base, str(FRONTEND), True)])
    add_extra_js_url(hass, f"{base}/card.js")
    websocket_api.async_register_command(hass, websocket_graph)
    for name, fields, act in PERSON_COMMANDS:
        websocket_api.async_register_command(hass, _person_command(name, fields, act))
    return True


@callback
@websocket_api.websocket_command({vol.Required("type"): "housedex/graph"})
@websocket_api.async_response
async def websocket_graph(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the graph to a signed-in user."""
    try:
        connection.send_result(msg["id"], await hass.data[DOMAIN].graph())
    except HousedexError as err:
        connection.send_error(msg["id"], err.code, str(err))


type Act = Callable[[Housedex, dict[str, Any]], Awaitable[dict[str, Any]]]

# What an administrator can do from the card.
PERSON_COMMANDS: tuple[tuple[str, dict[Any, Any], Act], ...] = (
    ("review", {}, lambda hub, _msg: hub.review()),
    (
        "add",
        {vol.Required("thing_type"): NAME, vol.Required("title"): NAME, vol.Optional("source"): ID, vol.Optional("place"): ID},
        Housedex.add,
    ),
    ("link", {vol.Required("from"): ID, vol.Required("relation"): ID, vol.Required("to"): ID}, Housedex.link),
    ("unlink", {vol.Required("link"): ID}, Housedex.unlink),
    ("rename", {vol.Required("thing"): ID, vol.Required("title"): NAME}, Housedex.rename),
    ("remove", {vol.Required("thing"): ID}, Housedex.remove),
    (
        "decide",
        {vol.Required("accept"): bool, vol.Required("ids"): vol.All([QUEUE_ID], vol.Length(min=1, max=2000))},
        Housedex.decide,
    ),
    ("accept_text", {vol.Required("text"): TEXT_ID}, Housedex.accept_text),
)


def _signed_in(hass: HomeAssistant, connection: websocket_api.ActiveConnection) -> bool:
    """Whether a person signed in to this connection. A program or an agent comes with a long-lived access token."""
    token = hass.auth.async_get_refresh_token(connection.refresh_token_id) if connection.refresh_token_id else None
    return token is not None and token.token_type == TOKEN_TYPE_NORMAL


def _person_command(name: str, fields: dict[Any, Any], act: Act) -> websocket_api.const.WebSocketCommandHandler:
    """A command that only a signed-in administrator can give."""

    @callback
    @websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/{name}", **fields})
    @websocket_api.require_admin
    @websocket_api.async_response
    async def command(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        if not _signed_in(hass, connection):
            connection.send_error(msg["id"], "not_a_person", "Only a person who signed in can do this, not an access token.")
            return
        try:
            connection.send_result(msg["id"], await act(hass.data[DOMAIN], msg))
        except HousedexError as err:
            connection.send_error(msg["id"], err.code, str(err))

    return command
