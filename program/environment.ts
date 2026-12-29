// The settings that belong to the container and not to the workspace: how much memory the database may use,
// whether other containers can call graphkitd, and where the secret files are.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProgramOptions } from "@agent-graphkit/cli/program";
import { ConnectorError } from "@agent-graphkit/connector-sdk";

const DEFAULT_MEMORY_MB = 256;
/** The database does not start reliably with less. */
const MIN_MEMORY_MB = 64;
export const DEFAULT_TOKEN_FILE = "/run/secrets/housedex_token";
const DEFAULT_SECRETS_DIR = "/run/secrets";

/** Reads a connector's secret from the file with its name. It is read again at each run, so a new token needs no restart. */
const secretFile = (dir: string) => async (name: string): Promise<string | undefined> => {
  // A name in workspace.yaml must not lead out of the folder.
  if (!/^[\w-][\w.-]*$/.test(name)) throw new ConnectorError("settings", `The secret name ${JSON.stringify(name)} must be the name of a file in ${dir}, with only letters, digits, dots, dashes and underscores.`);
  try {
    return readFileSync(join(dir, name), "utf8").trim() || undefined;
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === "ENOENT") return undefined;
    throw new ConnectorError("access", `The secret file ${join(dir, name)} cannot be read: ${code}.`);
  }
};

/** Throws an Error that names the variable. No message holds the token. */
export function fromEnvironment(env: NodeJS.ProcessEnv): Pick<ProgramOptions, "listen" | "databaseMemory" | "secret"> {
  const memory = env.HOUSEDEX_DATABASE_MEMORY_MB || String(DEFAULT_MEMORY_MB);
  if (!/^\d+$/.test(memory) || Number(memory) < MIN_MEMORY_MB) throw new Error(`HOUSEDEX_DATABASE_MEMORY_MB must be a whole number of at least ${MIN_MEMORY_MB}, not ${JSON.stringify(memory)}.`);
  const databaseMemory = Number(memory) * 1024 * 1024;

  const hosts = (env.HOUSEDEX_HOSTS ?? "").split(",").map((h) => h.trim()).filter((h) => h !== "");
  const secret = secretFile(env.HOUSEDEX_SECRETS_DIR || DEFAULT_SECRETS_DIR);
  if (hosts.length === 0) return { databaseMemory, secret };
  const file = env.HOUSEDEX_TOKEN_FILE || DEFAULT_TOKEN_FILE;
  let token: string;
  try {
    token = readFileSync(file, "utf8").trim();
  } catch (e) {
    throw new Error(`HOUSEDEX_HOSTS opens Housedex to other containers, which needs a token. The secret file ${file} cannot be read: ${(e as NodeJS.ErrnoException).code}.`);
  }
  return { databaseMemory, secret, listen: { address: "0.0.0.0", hosts, token } };
}
