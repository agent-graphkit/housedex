// The settings that belong to the container and not to the workspace: how much memory the database may use,
// and whether other containers can call caid.
import { readFileSync } from "node:fs";
import type { ProgramOptions } from "@graphkit/cli/program";

const DEFAULT_MEMORY_MB = 256;
/** The database does not start reliably with less. */
const MIN_MEMORY_MB = 64;
export const DEFAULT_TOKEN_FILE = "/run/secrets/lifehub_token";

/** Throws an Error that names the variable. No message holds the token. */
export function fromEnvironment(env: NodeJS.ProcessEnv): Pick<ProgramOptions, "listen" | "databaseMemory"> {
  const memory = env.LIFEHUB_DATABASE_MEMORY_MB || String(DEFAULT_MEMORY_MB);
  if (!/^\d+$/.test(memory) || Number(memory) < MIN_MEMORY_MB) throw new Error(`LIFEHUB_DATABASE_MEMORY_MB must be a whole number of at least ${MIN_MEMORY_MB}, not ${JSON.stringify(memory)}.`);
  const databaseMemory = Number(memory) * 1024 * 1024;

  const hosts = (env.LIFEHUB_HOSTS ?? "").split(",").map((h) => h.trim()).filter((h) => h !== "");
  if (hosts.length === 0) return { databaseMemory };
  const file = env.LIFEHUB_TOKEN_FILE || DEFAULT_TOKEN_FILE;
  let token: string;
  try {
    token = readFileSync(file, "utf8").trim();
  } catch (e) {
    throw new Error(`LIFEHUB_HOSTS opens the Life Hub to other containers, which needs a token. The secret file ${file} cannot be read: ${(e as NodeJS.ErrnoException).code}.`);
  }
  return { databaseMemory, listen: { address: "0.0.0.0", hosts, token } };
}
