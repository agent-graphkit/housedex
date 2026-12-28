// The Life Hub's app definition (FEAT-082): what it chooses about the platform.
import { type Program, type ProgramOptions, programOf } from "@graphkit/cli/program";
import { fireflyConnector } from "@graphkit/connector-firefly-iii";
import { googleDriveConnector } from "@graphkit/connector-google-drive";
import { grocyConnector } from "@graphkit/connector-grocy";
import { homeAssistantConnector } from "@graphkit/connector-home-assistant";
import { notionConnector } from "@graphkit/connector-notion";
import type { AppDefinition } from "@graphkit/core/app";

export const APP: AppDefinition = {
  name: "Life Hub",
  command: "lifehub",
  description: "the household's own knowledge graph: what it owns, where that is, which papers belong to it and what handles it. It holds names and links, and the content stays in the other apps",
  // An agent proposes, and only a person confirms or rejects (graph-engine-spec.md, section 7).
  levels: { "review.decide": "blocked" },
  // Possible, but blocked until the user allows a connector's writes (FEAT-079).
  externalWrites: true,
  suggestLinks: true,
  guardedQueries: { profiles: ["general"] },
};

/** The Life Hub's program. A new connector is added here. Its default content policy is `none`: the graph holds pointers only. */
export const lifeHub = (options: Omit<ProgramOptions, "vaultOptional"> = {}): Program => programOf(APP, [fireflyConnector, googleDriveConnector, grocyConnector, homeAssistantConnector, notionConnector], { ...options, vaultOptional: true });
