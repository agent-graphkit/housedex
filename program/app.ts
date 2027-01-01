// Housedex's app definition (FEAT-082): what it chooses about the platform.
import { type Program, type ProgramOptions, programOf } from "agent-graphkit/cli/program";
import { fireflyConnector } from "agent-graphkit/connector-firefly-iii";
import { googleDriveConnector } from "agent-graphkit/connector-google-drive";
import { grocyConnector } from "agent-graphkit/connector-grocy";
import { homeAssistantConnector } from "agent-graphkit/connector-home-assistant";
import { notionConnector } from "agent-graphkit/connector-notion";
import type { AppDefinition } from "agent-graphkit/core/app";

export const APP: AppDefinition = {
  name: "Housedex",
  command: "housedex",
  description: "the household's own knowledge graph: what it owns, where that is, which papers belong to it and what handles it. It holds names and links, and the content stays in the other apps",
  // An agent proposes, and only a person confirms or rejects (the blueprint's apps/housedex.md, in agent-graphkit/graphkit).
  levels: { "review.decide": "blocked" },
  // Possible, but blocked until the user allows a connector's writes (FEAT-079).
  externalWrites: true,
  suggestLinks: true,
  guardedQueries: { profiles: ["general"] },
  agentPlugin: { repository: "agent-graphkit/housedex", marketplace: "housedex", container: "housedex" },
  // At night, when nobody waits for it (FEAT-097).
  learning: { at: "03:00", overdueDays: 2 },
};

/** Housedex's program. A new connector is added here. Its default content policy is `none`: the graph holds pointers only. */
export const housedex = (options: Omit<ProgramOptions, "vaultOptional"> = {}): Program => programOf(APP, [fireflyConnector, googleDriveConnector, grocyConnector, homeAssistantConnector, notionConnector], { ...options, vaultOptional: true });
