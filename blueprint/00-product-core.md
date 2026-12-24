---
id: "00"
title: Life Hub Product Core
status: proposed
owner: Ben (product owner)
last_reviewed: 2026-12-24
---

# 00 — Life Hub Product Core

*Proposed. It becomes the Life Hub's product core when the product owner approves it.*

## What the Life Hub is

The Life Hub is the memory of a household, and the place where every agent looks first. It has one entry for each real thing, such as a dishwasher, a person, a project or an insurance policy, and links to every place where that thing appears: a paper in a folder, an order in a shop, an automation in Home Assistant.

It knows where things are. It does not hold them.

It is an app on the same platform as CAI, and shares no data with it. Everything runs on the household's own hardware, next to Home Assistant.

## Who it is for

- **The household:** one household, one graph. One person looks after it, decides what goes in, and does not need to know how the graph works inside.
- **AI agents:** any agent that speaks MCP. No agent gets special treatment.

## Jobs to be done

1. **Find.** Ask about anything the household owns or arranged, and get to the right paper, page or device.
2. **Route.** Tell an agent which app holds the answer, which skill handles the task and what it may do.
3. **Connect.** Link the same thing across apps, once.
4. **Keep up.** Notice when a link goes stale, and say so.

## Principles

1. **Context first.** An agent asks the graph before it reads, writes or answers. One call gives it what it needs.
2. **Pointers only.** The graph keeps names, links and a few typed facts. The content stays in the other app. Reading Markdown exports is an exception that the person turns on.
3. **Agents propose, a person decides.** No agent accepts or rejects a proposal, also not when asked. A rejected proposal does not come back.
4. **The model belongs to the household.** The app brings a starting model once. After that no update changes it.
5. **The household's own words.** Things have the names that the people in the house use, in their own language.
6. **Local and light.** It works without internet and without an account, and runs on a small computer next to Home Assistant.
7. **Nothing outward by default.** A write to another app is blocked until the person allows it for that app.

## Scope of the first version

**In:** the graph with its starting model, access for agents through MCP, a container to run it in, Home Assistant as the first connected app.

**Out:** a second truth for money, inventory or calendars; storing or searching file contents; more than one household; accounts and roles; access from the internet; cloud hosting; replacing what the connected apps do well.

## What success looks like

- "When does my dishwasher warranty end?" gets the right date from an agent that never saw the household before, and its first call is to the Life Hub.
- An agent rarely needs a second call to find out where something is.
- The person confirms a link once.
- It uses under 300 MB when idle and opens its graph in under 2 seconds on small hardware.
- Replacing the container loses nothing.

## The documents

The platform's blueprint describes the shared parts: the graph's rules (03), the architecture (04), the interfaces (05). This document says only what is different or specific to the Life Hub, and wins for the Life Hub where they differ. The [source documents](../docs/README.md) are input. More documents follow when a feature needs them.
