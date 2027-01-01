#!/usr/bin/env node
// The program behind this plugin (FEAT-095, FEAT-076): it starts the app's MCP server and answers the hooks. It is the
// same file for every app; app.json next to it says which app this is. Node only, no dependencies.
// A hook never gets in the way: whatever goes wrong here, the message goes through, and nothing is printed.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The longest a message waits for the look-up. The hook's own timeout in hooks.json is only a second guard. */
export const LOOK_UP_MS = 2_000;
/** Runs in the background, so nobody waits for it. */
const HAND_OVER_MS = 20_000;
const START_MS = 60_000;
/** Claude Code cuts a longer text into a file. */
const MAX_CONTEXT_CHARS = 9_500;
const SESSION_DAYS = 7;
/** Set by whoever starts a learning run, so that the run does not learn from itself. */
const LEARNING_RUN = "GRAPHKIT_LEARNING_RUN";
const NOBODY = "nobody";
const HERMES = "hermes";
/** Runs a hook's work in a process of its own, for an agent that would wait for it. */
const DETACHED = "--detached";

/** @returns {{ name: string, command: string, npmPackage?: string, container?: string }} */
export function readApp() {
  return JSON.parse(readFileSync(new URL("./app.json", import.meta.url), "utf8"));
}

// ---- Settings and the app's commands ------------------------------------------------------

/** A setting's value; undefined when it is not set or still an unresolved `${...}` reference. An empty one is "". */
export function setting(env, name) {
  for (const key of [`GRAPHKIT_PLUGIN_${name}`, `CLAUDE_PLUGIN_OPTION_${name}`]) {
    const value = env[key];
    if (typeof value === "string" && !value.trim().startsWith("${")) return value.trim();
  }
  return undefined;
}

/**
 * The environment with the settings of ~/.graphkit/settings.json, for an agent that cannot ask for a plugin's
 * settings: `{ "<command>": { "workspace": "...", "profile": "...", "container": "..." } }`. The agent's own win.
 */
function withSettingsFile(app, env) {
  let own;
  try {
    own = JSON.parse(readFileSync(join(home(), "settings.json"), "utf8"))[app.command];
  } catch {
    return env;
  }
  const filled = { ...env };
  for (const name of ["WORKSPACE", "PROFILE", "CONTAINER"]) {
    const value = own?.[name.toLowerCase()];
    if (typeof value === "string" && setting(env, name) === undefined) filled[`GRAPHKIT_PLUGIN_${name}`] = value;
  }
  return filled;
}

function envValue(env, name) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

function isRunnable(file, platform) {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== "win32") accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The full path of a command on PATH, or undefined. On Windows, each PATHEXT extension is tried. */
export function findOnPath(name, env, platform = process.platform) {
  const separator = platform === "win32" ? ";" : ":";
  const extensions = platform === "win32" ? (envValue(env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  for (const entry of (envValue(env, "PATH") ?? "").split(separator)) {
    const dir = entry.replace(/^"(.*)"$/, "$1");
    if (dir === "") continue;
    for (const extension of extensions) {
      const file = join(dir, name + extension);
      if (isRunnable(file, platform)) return file;
    }
  }
  return undefined;
}

const quoteForCmd = (value) => `"${value.replaceAll('"', '""')}"`;

/**
 * How to start a command that was found. On Windows npm installs a `.cmd` shim, which Node starts only through
 * cmd.exe. When the package's script sits next to the shim, this Node runs it instead, so stop signals reach it.
 */
export function startPlan(command, args, script, platform = process.platform, execPath = process.execPath) {
  if (platform === "win32" && /\.(cmd|bat)$/i.test(command)) {
    const file = script === undefined ? undefined : join(dirname(command), "node_modules", ...script.split("/"));
    if (file !== undefined && existsSync(file)) return { file: execPath, args: [file, ...args], shell: false };
    return { file: [command, ...args].map(quoteForCmd).join(" "), args: [], shell: true };
  }
  return { file: command, args, shell: false };
}

/**
 * Stop a command. On Windows, one that runs through cmd.exe is a child of it and would live on, so the whole tree is
 * stopped. That has to end before this program does: Windows stops cmd.exe with it, and then the tree cannot be found.
 */
function stop(child, shell) {
  if (shell && process.platform === "win32" && child.pid !== undefined) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true, timeout: 1_000 });
  } else child.kill();
}

/** The container that the app runs in, or undefined when its commands run on this computer. */
const containerOf = (app, env) => setting(env, "CONTAINER") ?? app.container ?? "";

export function installHint(app, container) {
  if (container) return `${app.name} runs in the container ${container}, which needs Docker on this computer.`;
  return app.npmPackage ? `Install ${app.name}: npm install -g ${app.npmPackage}` : `Install ${app.name} first.`;
}

/**
 * How to run one of the app's two programs, `cli` or `mcp`, with the user's settings; undefined when it is not
 * installed. In a container the workspace is the container's own.
 */
export function programPlan(app, program, args, env, platform = process.platform) {
  const name = program === "mcp" ? `${app.command}-mcp` : app.command;
  const container = containerOf(app, env);
  if (container) {
    const docker = findOnPath("docker", env, platform);
    return docker === undefined ? undefined : startPlan(docker, ["exec", "-i", container, name, ...args], undefined, platform);
  }
  const command = findOnPath(name, env, platform);
  const workspace = setting(env, "WORKSPACE");
  return command === undefined
    ? undefined
    : startPlan(command, [...args, ...(workspace ? ["--workspace", workspace] : [])], app.npmPackage && `${app.npmPackage}/dist/${program}.js`, platform);
}

const profileArgs = (env) => {
  // A learning run hands in answers and may do nothing else (FEAT-097).
  if (env[LEARNING_RUN]) return ["--profile", "learning"];
  const profile = setting(env, "PROFILE");
  return profile ? ["--profile", profile] : [];
};

/** The folder of the project. Without a workspace setting, the app looks for a workspace from here. */
const projectOf = (env, input = {}) => (input.agent === HERMES ? input.cwd : env.CLAUDE_PROJECT_DIR || input.workspace_roots?.[0] || input.cwd) || process.cwd();

/** Run one of the app's commands and return what it prints; undefined when it fails, is missing or takes too long. */
export function runApp(app, args, { env, cwd, input = "", ms }) {
  return new Promise((done) => {
    const plan = programPlan(app, "cli", args, env);
    if (plan === undefined) return done(undefined);
    let out = "";
    let child;
    const timer = setTimeout(() => {
      if (child) stop(child, plan.shell);
      done(undefined);
    }, ms);
    const end = (result) => {
      clearTimeout(timer);
      done(result);
    };
    try {
      child = spawn(plan.file, plan.args, { stdio: ["pipe", "pipe", "ignore"], shell: plan.shell, windowsHide: true, ...(existsSync(cwd) ? { cwd } : {}) });
    } catch {
      return end(undefined);
    }
    child.stdout.setEncoding("utf8").on("data", (text) => (out += text));
    child.on("error", () => end(undefined));
    child.on("close", (code) => end(code === 0 ? out.trim() : undefined));
    // A program that stops early closes its input; that is not a failure of this one.
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

// ---- Who listens in a project -------------------------------------------------------------
// The apps share no data, so of two apps in one project only the one that the user picks may listen. Their plugins
// can only see each other in a folder that both know: ~/.graphkit. It holds folder names and no conversation text.

const home = () => join(homedir(), ".graphkit");
const choicesFile = () => join(home(), "listening.json");
const key = (text) => createHash("sha256").update(text).digest("hex").slice(0, 32);
const sessionDir = (session) => join(home(), "sessions", key(session));
const placeOf = (folder) => {
  const path = resolve(folder);
  return process.platform === "win32" ? path.toLowerCase() : path;
};

function readChoices() {
  let text;
  try {
    text = readFileSync(choicesFile(), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
  const { projects } = JSON.parse(text);
  if (typeof projects !== "object" || projects === null) throw new Error("listening.json has no projects");
  return projects;
}

/** The user's choice for a folder or the nearest folder above it: an app's command, "nobody", or undefined. */
export function choiceFor(folder) {
  const projects = readChoices();
  for (let dir = placeOf(folder); ; dir = dirname(dir)) {
    if (Object.hasOwn(projects, dir)) return { folder: dir, who: projects[dir] };
    if (dirname(dir) === dir) return undefined;
  }
}

function choose(folder, who) {
  const projects = readChoices();
  if (who === undefined) delete projects[placeOf(folder)];
  else projects[placeOf(folder)] = who;
  mkdirSync(home(), { recursive: true });
  const partial = `${choicesFile()}.${process.pid}`;
  writeFileSync(partial, `${JSON.stringify({ projects }, null, 2)}\n`);
  renameSync(partial, choicesFile());
}

/** Leave a mark that this app's plugin is on in the session, and clear the marks of old sessions. */
function markSession(app, session, now = Date.now()) {
  const dir = sessionDir(session);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, app.command), "");
  utimesSync(dir, new Date(now), new Date(now));
  const all = join(home(), "sessions");
  for (const name of readdirSync(all)) {
    const age = now - (statSync(join(all, name), { throwIfNoEntry: false })?.mtimeMs ?? now);
    if (age > SESSION_DAYS * 86_400_000) rmSync(join(all, name), { recursive: true, force: true });
  }
}

/** Remember something about a session that only its first hook is told. The name cannot be an app's command. */
const noteSession = (app, session, note) => writeFileSync(join(sessionDir(session), `.${app.command}-${note}`), "");
const hasNote = (app, session, note) => existsSync(join(sessionDir(session), `.${app.command}-${note}`));

/** The other apps whose plugin is on in this session. */
function othersIn(app, session) {
  try {
    return readdirSync(sessionDir(session)).filter((name) => name !== app.command && !name.startsWith("."));
  } catch {
    return [];
  }
}

export function mayListen(app, folder, session) {
  const choice = choiceFor(folder);
  return choice === undefined ? othersIn(app, session).length === 0 : choice.who === app.command;
}

/** The notice for a project where two apps could listen: for one of the plugins, once per project. */
function noticeOnce(app, folder, session, how = typeCommand) {
  const others = othersIn(app, session);
  if (others.length === 0 || choiceFor(folder) !== undefined) return undefined;
  const told = join(home(), "told");
  mkdirSync(told, { recursive: true });
  try {
    writeFileSync(join(told, key(placeOf(folder))), "", { flag: "wx" });
  } catch {
    return undefined;
  }
  const apps = [app.command, ...others].sort();
  return `The plugins of ${apps.join(" and ")} are both on in this project, so neither learns from your conversations here. ${how(app, apps)}`;
}
const typeCommand = (app, apps) => `To choose one, type ${apps.map((a) => `/${a}:learning here`).join(" or ")}. To choose neither, type /${app.command}:learning off.`;
// The Agents Window has its own way to start a skill.
const useSkill = () => "To choose one, use the skill learning of its plugin with the word here. To choose neither, use it with the word off.";

// ---- The hooks of the agents -------------------------------------------------------------------
// Four programs call the same hooks. What they send tells them apart; the environment does not, because an agent that
// is started inside another one inherits its variables.
//   claude-code  Claude Code. Takes the look-up before each message, and runs a hook in the background when asked.
//   grok         Grok Build in the terminal. Reads Claude Code's plugins and hooks as they are, but drops the look-up
//                and waits for every hook (seen in 1.0.122).
//   cursor       Grok Build's Agents Window, the former Cursor. Takes text for the agent only when a session starts.
//   hermes       Hermes, through the memory provider in __init__.py.

export function programOf(input) {
  if (input.agent === HERMES) return "hermes";
  if (typeof input.cursor_version === "string") return "cursor";
  return typeof input.hookEventName === "string" ? "grok" : "claude-code";
}

/** The name that a conversation is stored under. */
const agentName = (program) => (program === "grok" || program === "cursor" ? "grok-build" : program);

const sessionOf = (input) => {
  const session = programOf(input) === "cursor" ? (input.conversation_id ?? input.session_id) : input.session_id;
  return typeof session === "string" && session !== "" ? session : undefined;
};

/**
 * Grok Build writes the kind of a session next to its transcript: none for a conversation, "headless" for `grok -p`
 * (seen in 1.0.122). The file can come a moment after the first hook.
 */
async function isGrokConversation(input) {
  for (let tries = 0; tries < 10; tries++) {
    try {
      return (JSON.parse(readFileSync(join(dirname(input.transcript_path), "summary.json"), "utf8")).session_kind ?? null) === null;
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  return false;
}

/** True for a conversation between a person and an agent. */
export async function isAttended(app, input, env) {
  if (env[LEARNING_RUN]) return false;
  switch (programOf(input)) {
    case "hermes":
      return input.attended === true;
    case "grok":
      return isGrokConversation(input);
    case "cursor":
      return input.is_background_agent !== true && !hasNote(app, sessionOf(input) ?? "", "background");
    default:
      // Claude Code says so in two variables that its documentation does not name (seen in 2.1.358): `claude -p` and
      // scheduled runs have ATTENDED 0 and an entry point that starts with sdk.
      if (env.CLAUDE_CODE_SESSION_ATTENDED !== undefined) return env.CLAUDE_CODE_SESSION_ATTENDED === "1";
      return !/^sdk/.test(env.CLAUDE_CODE_ENTRYPOINT ?? "");
  }
}

/** What the person wrote, or undefined for this plugin's own command and for a notice that the agent's program sends as a message. */
export function messageOf(app, input) {
  const { prompt } = input;
  if (typeof prompt !== "string" || prompt.trim() === "") return undefined;
  const notPersons = ["<task-notification>", "<system-reminder>", "<system_reminder>", `/${app.command}:learning`, `/${app.command}:${app.command}-reflect`];
  return notPersons.some((start) => prompt.trimStart().startsWith(start)) ? undefined : prompt;
}

/** The turn to hand over from a hook's input, or undefined when there is none. */
export function turnOf(app, input) {
  const program = programOf(input);
  const session = sessionOf(input);
  const prompt = input.prompt_id ?? input.promptId ?? input.generation_id;
  const speaker = ["Stop", "afterAgentResponse"].includes(input.hook_event_name) ? "agent" : "person";
  const text = speaker === "person" ? messageOf(app, input) : program === "cursor" ? input.text : input.last_assistant_message;
  // A subagent's work is not part of the conversation.
  if (session === undefined || input.agent_id !== undefined || typeof text !== "string" || text.trim() === "") return undefined;
  // The same message has the same ID, so it is stored once, also when the plugin is installed twice.
  return { agent: agentName(program), session, turn_id: typeof prompt === "string" ? key(JSON.stringify([session, prompt, speaker, text])) : randomUUID(), speaker, text };
}

/** Do a hook's work in a process of its own, so that the agent goes on. True when it was passed on. */
async function passOn(name, input) {
  const program = programOf(input);
  if ((program !== "grok" && program !== "cursor") || process.argv.includes(DETACHED)) return false;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), name, DETACHED], { stdio: ["pipe", "ignore", "ignore"], detached: true, windowsHide: true });
  await new Promise((done) => {
    child.on("error", done);
    child.stdin.on("error", done);
    child.stdin.end(JSON.stringify(input), done);
  });
  child.unref();
  return true;
}

const overdue = (app, input, env) => runApp(app, ["learning", "status", "--overdue"], { env, cwd: projectOf(env, input), ms: LOOK_UP_MS });
const lookUp = (app, input, env, message) => runApp(app, ["context", ...profileArgs(env)], { env, cwd: projectOf(env, input), input: message, ms: LOOK_UP_MS });

/**
 * The start of a session in the Agents Window, the only moment when it takes text for the agent. There is no message
 * yet, so the look-up is about the project, by the name of its folder. The agent passes on what the user must know.
 */
async function startInAgentsWindow(app, input, env) {
  const session = sessionOf(input);
  const folder = projectOf(env, input);
  const attended = await isAttended(app, input, env);
  if (session !== undefined && !attended) noteSession(app, session, "background");
  const [found, waits] = await Promise.all([lookUp(app, input, env, basename(folder)), attended ? overdue(app, input, env) : undefined]);
  const notice = attended && session !== undefined ? noticeOnce(app, folder, session, useSkill) : undefined;
  const tell = [waits && `${app.name}: ${waits} To do it now, use the skill ${app.command}-reflect.`, notice].filter(Boolean);
  const parts = [found, ...tell.map((text) => `Tell the user this in your first answer: ${text}`)].filter(Boolean);
  return parts.length === 0 ? undefined : { additional_context: parts.join("\n\n").slice(0, MAX_CONTEXT_CHARS) };
}

const hooks = {
  /** Before the first message: say that this plugin is on, and tell the user when conversations wait too long. */
  async "session-start"(app, input, env) {
    const session = sessionOf(input);
    if (session !== undefined) markSession(app, session);
    if (programOf(input) === "cursor") return startInAgentsWindow(app, input, env);
    // Grok Build writes what kind of session it is only later. In a run without a person the message does no harm.
    if (env[LEARNING_RUN] || (programOf(input) !== "grok" && !(await isAttended(app, input, env)))) return;
    const waits = await overdue(app, input, env);
    return waits ? { systemMessage: `${app.name}: ${waits} To do it now, type /${app.command}:${app.command}-reflect.` } : undefined;
  },

  /** Start the app, so that the first look-up finds it. */
  async warm(app, input, env) {
    // A container runs the app itself.
    if (containerOf(app, env) || env[LEARNING_RUN] || (await passOn("warm", input))) return;
    await runApp(app, ["context", "--start"], { env, cwd: projectOf(env, input), ms: START_MS });
  },

  /** Before the agent answers: add what the graph knows about the message. */
  async "look-up"(app, input, env) {
    const message = env[LEARNING_RUN] ? undefined : messageOf(app, input);
    if (message === undefined) return;
    // Grok Build would drop the answer, so its user does not wait for one.
    const found = programOf(input) === "grok" ? undefined : await lookUp(app, input, env, message);
    let notice;
    try {
      const session = sessionOf(input);
      markSession(app, session);
      if (await isAttended(app, input, env)) notice = noticeOnce(app, projectOf(env, input), session);
    } catch {
      // Without the notice the look-up still counts.
    }
    if (!found && !notice) return;
    return {
      ...(found ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: found.slice(0, MAX_CONTEXT_CHARS) } } : {}),
      ...(notice ? { systemMessage: notice } : {}),
    };
  },

  /** In the background: hand over what the person wrote, or what the agent answered. */
  async "hand-over"(app, input, env) {
    const turn = turnOf(app, input);
    if (turn === undefined) return;
    if (programOf(input) === "cursor" && !process.argv.includes(DETACHED)) {
      // The Agents Window does not say whose answer it is. Only a session in which a person wrote is a conversation.
      if (turn.speaker === "person") {
        markSession(app, turn.session);
        noteSession(app, turn.session, "person");
      } else if (!hasNote(app, turn.session, "person")) return;
    }
    if (await passOn("hand-over", input)) return;
    const folder = projectOf(env, input);
    if (!(await isAttended(app, input, env)) || !mayListen(app, folder, turn.session)) return;
    await runApp(app, ["conversation", "record"], { env, cwd: folder, input: JSON.stringify(turn), ms: HAND_OVER_MS });
  },
};

async function runHook(name, app, env) {
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const answer = await hooks[name](app, input, programOf(input) === "claude-code" ? env : withSettingsFile(app, env));
    if (answer) writeSync(1, JSON.stringify(answer));
  } catch {
    // The message goes through as if there were no plugin.
  }
  process.exit(0);
}

// ---- The user's commands (skills/learning) ----------------------------------------------------

/** Claude Code gives a skill's commands no settings in the environment, so the skill passes them on as options. */
function withOptions(args, env) {
  const options = args.map((arg) => /^--(workspace|container)=(.*)$/s.exec(arg));
  const given = options.filter(Boolean).map(([, name, value]) => [`GRAPHKIT_PLUGIN_${name.toUpperCase()}`, value]);
  return { words: args.filter((_, i) => !options[i]), env: { ...env, ...Object.fromEntries(given) } };
}

async function learning(app, args, given) {
  const options = withOptions(args, given);
  const { words } = options;
  const env = withSettingsFile(app, options.env);
  const [action = "status", path] = words;
  const folder = path === undefined ? projectOf(env) : resolve(path);
  if (action === "pause" || action === "resume") {
    const said = await runApp(app, ["learning", action], { env, cwd: projectOf(env), ms: HAND_OVER_MS });
    if (said === undefined) {
      console.error(`${app.name} did not answer, so nothing changed. ${installHint(app, containerOf(app, env))}`);
      return 1;
    }
    console.log(said);
    return 0;
  }
  if (action === "here") choose(folder, app.command);
  else if (action === "off") choose(folder, NOBODY);
  else if (action === "default") choose(folder, undefined);
  else if (action !== "status") {
    console.error("Use one of: status, here, off, default, pause, resume.");
    return 2;
  }
  const choice = choiceFor(folder);
  const where = choice === undefined ? "" : ` You chose this for ${choice.folder}.`;
  if (choice === undefined) console.log(`In ${folder}, ${app.name} learns from your conversations, unless the plugin of another GraphKit app is on there too.`);
  else if (choice.who === app.command) console.log(`In ${folder}, only ${app.name} learns from your conversations.${where}`);
  else if (choice.who === NOBODY) console.log(`In ${folder}, no app learns from your conversations.${where} Looking things up still works.`);
  else console.log(`In ${folder}, only ${choice.who} learns from your conversations.${where}`);
  return 0;
}

// ---- The MCP server -----------------------------------------------------------------------------

function mcp(app, env) {
  const plan = programPlan(app, "mcp", profileArgs(env), env);
  if (!plan) {
    const container = containerOf(app, env);
    process.stderr.write(`${container ? "docker" : `${app.command}-mcp`} is not on PATH. ${installHint(app, container)}\n`);
    process.exitCode = 1;
    return;
  }
  const cwd = env.CLAUDE_PROJECT_DIR;
  // stdio is inherited: the MCP server speaks to the agent directly.
  const child = spawn(plan.file, plan.args, { stdio: "inherit", shell: plan.shell, windowsHide: true, ...(cwd && existsSync(cwd) ? { cwd } : {}) });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    });
  }
  child.on("error", (error) => {
    process.stderr.write(`${app.command}-mcp did not start: ${error.message}\n`);
    process.exit(1);
  });
  child.on("exit", (code, signal) => {
    if (signal) {
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 1);
  });
}

export async function main([command, ...args], env = process.env) {
  if (Object.hasOwn(hooks, command ?? "")) return runHook(command, readApp(), env);
  if (command === "mcp") return mcp(readApp(), withSettingsFile(readApp(), env));
  if (command === "learning") {
    try {
      process.exitCode = await learning(readApp(), args, env);
    } catch (e) {
      console.error(`Nothing changed: ${e.message}`);
      process.exitCode = 1;
    }
    return;
  }
  console.error("Usage: plugin.mjs mcp | learning <action> [folder]");
  process.exitCode = 2;
}

const entry = process.argv[1];
if (entry && resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) await main(process.argv.slice(2));
