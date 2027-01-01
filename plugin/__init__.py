"""The plugin's side in Hermes (FEAT-095): a memory provider that looks up before each message and hands over after it.

It is the same file for every app; scripts/app.json says which app this is. The work is done by scripts/plugin.mjs, the
program that the other agents' hooks run, so that the rules on who listens where are written once. Whatever goes wrong
here, the message goes through.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from agent.memory_provider import MemoryProvider

_HERE = Path(__file__).resolve().parent
_APP = json.loads((_HERE / "scripts" / "app.json").read_text(encoding="utf-8"))
_COMMAND: str = _APP["command"]
_SETTINGS = ("workspace", "profile", "container")

# A little longer than the program's own limits, which decide.
_LOOK_UP_S = 4
_HAND_OVER_S = 30
_WARM_S = 70

# Platforms that send events or requests of a program. In the others a person writes.
_NOT_A_PERSON = {"cron", "webhook", "msgraph_webhook", "homeassistant", "api_server"}
# The options of the command line for one question without a conversation.
_ONE_QUESTION = ("-q", "--query", "-z", "--oneshot")


def _config() -> Dict[str, Any]:
    try:
        from hermes_cli.config import load_config

        config = load_config()
        return config if isinstance(config, dict) else {}
    except Exception:
        return {}


def _is_conversation(kwargs: Dict[str, Any]) -> bool:
    """True for a conversation between one person and the agent."""
    platform = str(kwargs.get("platform") or "cli")
    if kwargs.get("agent_context", "primary") != "primary" or platform in _NOT_A_PERSON:
        return False
    # In a group, others write too, and they did not choose this.
    if kwargs.get("chat_type") not in (None, "", "dm"):
        return False
    if platform == "cli":
        one_question = any(arg in _ONE_QUESTION or arg.startswith(("--query=", "--oneshot=")) for arg in sys.argv[1:])
        return not one_question and sys.stdin is not None and sys.stdin.isatty()
    return True


class GraphKitProvider(MemoryProvider):
    def __init__(self) -> None:
        self._session = ""
        self._attended = False

    @property
    def name(self) -> str:
        return _COMMAND

    def is_available(self) -> bool:
        return shutil.which("node") is not None

    def initialize(self, session_id: str, **kwargs: Any) -> None:
        self._session = session_id
        self._attended = _is_conversation(kwargs)
        threading.Thread(target=self._run, args=("warm", "SessionStart", {}, _WARM_S), daemon=True, name=f"{_COMMAND}-warm").start()

    def on_session_switch(self, new_session_id: str, **kwargs: Any) -> None:
        self._session = new_session_id

    def system_prompt_block(self) -> str:
        """The rule on when to look things up, when the app's tools are connected."""
        try:
            if _COMMAND not in (_config().get("mcp_servers") or {}):
                return ""
            return (_HERE / "rules" / f"{_COMMAND}.mdc").read_text(encoding="utf-8").split("---\n", 2)[2].strip()
        except Exception:
            return ""

    def prefetch(self, query: str, *, session_id: str = "") -> str:
        answer = self._run("look-up", "UserPromptSubmit", {"prompt": query}, _LOOK_UP_S, session_id)
        try:
            return json.loads(answer)["hookSpecificOutput"]["additionalContext"] if answer else ""
        except Exception:
            return ""

    def sync_turn(self, user_content: str, assistant_content: str, *, session_id: str = "") -> None:
        # Hermes calls this in the background, once for each finished turn.
        if not self._attended:
            return
        turn = str(uuid.uuid4())
        self._run("hand-over", "UserPromptSubmit", {"prompt": user_content, "prompt_id": turn}, _HAND_OVER_S, session_id)
        self._run("hand-over", "Stop", {"last_assistant_message": assistant_content, "prompt_id": turn}, _HAND_OVER_S, session_id)

    def get_tool_schemas(self) -> List[Dict[str, Any]]:
        # The app's tools come from its MCP server.
        return []

    def get_config_schema(self) -> List[Dict[str, Any]]:
        name = _APP["name"]
        return [
            {"key": "workspace", "description": f"{name} workspace folder (empty: GRAPHKIT_WORKSPACE, or the folder that Hermes runs in)"},
            {"key": "profile", "description": "Autonomy profile from workspace.yaml (empty: the general profile)"},
            {"key": "container", "description": f"Docker container that {name} runs in (empty: this computer)", "default": _APP.get("container")},
        ]

    def save_config(self, values: Dict[str, Any], hermes_home: str) -> None:
        from hermes_cli.config import load_config, save_config

        config = load_config()
        config.setdefault("memory", {})[_COMMAND] = values
        save_config(config)

    def _environment(self) -> Dict[str, str]:
        env = dict(os.environ)
        settings = (_config().get("memory") or {}).get(_COMMAND)
        for key in _SETTINGS:
            value = settings.get(key) if isinstance(settings, dict) else None
            if isinstance(value, str):
                env[f"GRAPHKIT_PLUGIN_{key.upper()}"] = value
        return env

    def _run(self, hook: str, event: str, fields: Dict[str, Any], seconds: float, session_id: str = "") -> Optional[str]:
        """Run one of the program's hooks. None when it fails or takes too long."""
        try:
            given = {"agent": "hermes", "hook_event_name": event, "session_id": session_id or self._session, "cwd": os.getcwd(), "attended": self._attended, **fields}
            done = subprocess.run(
                ["node", str(_HERE / "scripts" / "plugin.mjs"), hook],
                input=json.dumps(given),
                capture_output=True,
                encoding="utf-8",
                timeout=seconds,
                env=self._environment(),
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            return done.stdout if done.returncode == 0 else None
        except Exception:
            return None


def register(ctx: Any) -> None:
    ctx.register_memory_provider(GraphKitProvider())
