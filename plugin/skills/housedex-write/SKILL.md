---
name: housedex-write
description: Write or improve the text that people read about one thing, such as a feature description, a page about an appliance or a recipe, with what Housedex knows about it. Use it when the user asks to write, improve, shorten or update such a text, or to put a remembered detail into it.
---

# Write a clear text about one thing

You know the whole context while you write. The reader gets one clear text about one thing. The context stays out of the text.

## 1. Know the thing first

1. Call `get_context` with `intent: "write"` and the thing in the task, by its ID when you know it. When the match is unclear, ask the user which thing they mean.
2. Read `writing` in the answer. It says where the text lives (`home`), what a good text of this type contains (`template`) and what the domain asks for (`guidance`).
3. Read the current text at the home: a note as a file, a page with the tools of its own app. Never rewrite a text that you have not read.
4. Read the sources and the neighbors that the text needs. Use `get_node` for more.

## 2. Find the home

A text has one home. Never write a second text about the same thing somewhere else.

- **There is a `home`:** write there. When its `may_write` is false, do not change it. Tell the user, and keep the detail with `remember`.
- **There are `choices`:** ask the user once which page holds the text. Keep the answer with `set_home`.
- **There is neither:** propose to the user where a new note or page could go. `new_note_in` names the folder for a note when there is one. Do not create the note or page before the user agrees.

## 3. Write

- Write only what the reader needs to understand or use this one thing.
- Follow the template. Leave out a part that you know nothing about, or ask the user. Do not fill it with general words.
- Name another thing only where that helps the reader, as part of a sentence.
- Add no list of links or related items, no IDs such as `MEM-` or `NOTE-`, and nothing about Housedex, the graph or how you know something. The links stay in Housedex.
- Rework the passage that a new detail changes, so that the text stays one whole. Do not add a loose line, a date or an "update" at the end.
- Keep the parts that are right as they are, in the words of the person who wrote them.
- Use short sentences and the words that the reader uses. Say each thing once.

## 4. Check what is not proven

A loose memory is a remembered statement, not a fact. Before a text states one, ask the user whether it is true. Without an answer, leave it out.

## 5. Show the change, then write

1. Show the user the old and the new passage.
2. Write after the user agrees, and only what you showed.
3. After you changed a note, call `run_ingest` with its path in `paths`.
4. When the text now holds a loose memory, tell the user that the memory can be archived.

When the user cannot answer now, such as in a run on a schedule, never write. File a content update instead: `propose_change_set` with `content`, which takes the `target`, the `current` passage word for word, the `proposed` passage and the `memories` that it uses. The user sees both passages in the review queue.

## Write an accepted update in another app

A content update with status `accepted` waits for you to change the page.

1. Find them with `list_review_items` and `kind: "content"`. Skip one whose `may_write` is false.
2. Read the page with the tools of its app.
3. When the page still holds the `current` passage, replace only that passage with `proposed`. Then call `complete_content_update` with `outcome: "written"`.
4. When the passage is no longer there, change nothing and call it with `outcome: "changed"`.

An update with status `rework` needs a new passage: read the text again and file a new content update for the same thing. It replaces the old one.
