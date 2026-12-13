# PRD: codemode-only

> **Snapshot of a living design.** This is a point-in-time copy of the codemode-only PRD, which keeps changing in the owner's private workspace. Decision numbers (D1, D2, ...) and checks (S1, S2, ...) match the references in `index.ts` and the tests. Links to private documents and threads were removed, "the owner" stands for the plugin's author, and paths such as `plugins/amp/`, `global-skills/` and `scripts/` refer to the private source repository. The technical design is in [TDD.md](TDD.md).


## Problem to Solve

A default Amp thread declares every tool, so it carries about 38k tokens before the first message, and the model makes one tool call per step. Pi's codemode `only` setting fixes both: it declares a single script tool, keeps every other tool callable from scripts, and lets one script batch, filter and chain calls.

|  | Default Amp thread | Pi `only` | `codemode-only` today |
| --- | --- | --- | --- |
| Tools declared at start | All of them | One script tool | Code mode plus the tools code mode can't reach |
| Starting context | About 38k tokens | Small | 25,923 provider tokens (2026-12-10) |
| Calls per step | One | Many, in one script | Many, in one script |

Amp has no `only` setting. The owner's `codemode-only` agent mode (called `native-only-full` until 2026-12-10) emulates one on Amp's own code mode, in his personal plugins repo. It runs on one fixed model. **Current state (2026-12-11):** `codemode-only` is the only mode in the plugin, now a folder `codemode-only/` (`6d1d16d` deleted the sibling modes and `only-script.ts`; `65ccfce` made the folder).

The current plugin was deleted on 2026-12-12, before the new implementation is written from this PRD and a TDD. The owner: *"delete the old code of the plugin after we finish the tdd. All of it to start from scratch."* (Space, 2026-12-12). So the first build step, once the TDD is finished, removes all of `codemode-only/`, and the rewrite starts from an empty `plugins/amp/codemode-only/` folder in the source repository. Until then it kept changing and shipping under rule 5, and what it taught is recorded here.

Decisions below were made by the owner unless they say otherwise; where his exact words are recorded, they are quoted. The full history, including each shipped change and test, is in the decision log. Everything only Amp can fix is in the Amp requests batch. The text before this rewrite is frozen in the [rev 79 snapshot](PRD.md).

## Success

### Before TDD starts

All of the following must hold before technical design starts.

| # | Check |
| --- | --- |
| P1 | Every Open decision is an Owner decision, or the owner has explicitly deferred it |
| P2 | **Behavior decisions are explicit.** Each row in **Behavior decisions** has a stated decision on how the mode handles it: the system prompt, AGENTS.md, skills, subagents, compaction, hooks and permissions, the transcript, model selection, and anything else the change touches |
| P3 | New research answers the questions this PRD leaves open, and that research follows rule 3 (check Pi first) |

### Ready to replace the current plugin

All of the following must hold, in fresh threads, on the same day as a baseline run of the current `codemode-only`.

| # | Check | Passes when |
| --- | --- | --- |
| S1 | Parity | Every row in **Parity** is matched, or is an accepted gap backed by the owner's decision |
| S2 | Starting context | Each model variant starts no higher than the current mode on the same model, measured the same day the same way: the provider-reported input of the first turn, because Amp's displayed estimate can undercount (request #28). Any increase names the decision that pays for it |
| S3 | Tool coverage | Every tool in D3 and D4 works end to end in a thread started from the UI, in every model variant, with calls that also use its optional inputs. The schema-equality test (D10) passes. The two App Store Connect wrappers stay untested unless an Apple key is connected (the owner: *"proceed without"*) |
| S4 | Delegation | In every model variant: a background `Task`, and stopping it; `read_thread` with both `current` and `full`; `ws_wait_threads` matching native `wait_for_threads` on the same threads, including one waiting on input and one in error; `ws_agent` fan-out from a script. The end-to-end run spells out each of these as its own row (the owner: *"Proceed"*) |
| S5 | ~~Reference task~~ **Dropped** | No fixed reference task and no numeric or timing comparison with native Amp. The owner: *"idc about testing this with specific numbers."* (Space, 2026-12-12). It was: a fixed multi-step task is fully correct in every variant, and no slower than the current mode on the same day |
| S6 | Hooks | A `tool.call` hook fires for every wrapper call |
| S7 | Skills | The skills block lists the allowlist. `/skill:<name>` loads listed and unlisted skills from Executor's Global Skills app on the first call, without listing apps, and `/askill:<name>` loads listed and unlisted Amp skills, with no failed calls. The TypeSafe skill is listed and loads before `decide` is used |
| S8 | No hidden copies | The plugin keeps no copies of Amp's or Executor's skills. Text taken from Amp names its source |

**Where the current plugin stands (2026-12-11, one model):**

- **S2 baseline:** a fresh thread in the current mode started at 25,923 provider tokens on 2026-12-10, after the rename. Amp's display showed about 20,400. The S2 reader takes `usage.totalInputTokens` of the first assistant message in `amp threads export`.
- **S3:** 42 of 44 tools pass on the published plugin at `4e6fe94` (e2e proof). Only the two App Store Connect tools are untested, because no key is connected. Orb swap passes in full (D3). Earlier failures of web search, read web page and painter came from a deleted workspace's billing; they pass now.

**S2 is accepted with Opus's higher start; every other check passes on all four models, apart from the gaps listed below.** The owner: *"success is fine as it is."* (Space, 2026-12-13), answering whether S2 should accept Opus's start of 32,947 against 25,923 for the old mode. Source: the e2e proof, one fixed driver prompt per variant in fresh orb threads after the old plugin was deleted.

| Check | Opus | Astra | Sol | Fable |
| --- | --- | --- | --- | --- |
| S1 Parity | No row of its own in the proof | — | — | — |
| S2 Starting context (old mode: 25,923 on Opus, 2026-12-10) | **Accepted: 32,947** | 21,237 | 21,237 | 32,991 |
| S2 Declared tools: exactly the nine | Pass | Pass, plus OpenAI's `multi_tool_use.parallel` | Same as Astra | Pass |
| S3 Tool coverage (11 tools with optional inputs; Amp rejects a bad `artifact` action) | Pass | Pass | Pass | Pass with PNG |
| S4 Delegation | Pass | Pass, except `read_thread` on its own thread needed a message link | Pass | Pass |
| S6 Hooks: every wrapper call ran inside `code_exec` | Pass | Pass | Pass | Pass |
| S7 Skills | Pass | Pass | Pass | Pass |
| S8 No hidden copies | Pass | Pass | Marked gap in the proof | Pass |

- **The rewrite itself adds about 4,970 tokens on Opus, all of it from D11 and D12; the rest of the 7,024 gap is test setup.** Source: first-request size research, also in TDD D5 and the e2e proof. Evidence only. The gap from 25,923 to 32,947 breaks down as:

| Part | Opus tokens |
| --- | --- |
| New mode instructions (16,353 characters vs 1,773) | +5,300 |
| Skills list moved out of Global AGENTS.md | −330 |
| E2e driver prompt instead of "Reply with only the word ok." | +1,490 |
| Repository lines in the environment block | +700 |
| Project AGENTS.md | +100 |
| Amp's base prompt and tools | −236 |

  - **Opus and the GPT models differ only by tokenizer.** Opus counts about 1.55× the tokens of Astra and Sol for the same text, which is why they start at 21,237. Per part, Opus/GPT: tool-choice rules 201/132, skills block 1,704/1,075, full read/edit/create 1,599/1,093, the 22 short lines 2,454/1,504.
  - **D12's characters ÷ 4 budget undercounts on Opus:** it counts the short lines at 1,530, but Opus counts 2,454.
  - **Only cut 4 is applied: the 3,000-token budget is counted at Opus's rate.** The owner: *"Apply"* (Space, 2026-12-12), quoting only *"Count the 3,000-token budget at Opus's rate, so 3,000 means 3,000 on every model."* Shipped under rule 5 (the source repository `03c5ac6`, published `1b53a4b`): the budget now counts characters ÷ 2.5, and all 22 short lines fit at 2,448/3,000 on every variant, so the starting size didn't change. The other three cuts aren't approved: short lines for read, edit and create file (about −1,200); skill descriptions cut to their first sentence (about −800, recommended with cut 4 by the design thread); short lines with only the name and required inputs (about −1,000). **S2 accepts Opus's higher start (closed).** The owner: *"success is fine as it is."* (Space, 2026-12-13).
- **Fable 5.2 ran on the published plugin.** The rerun recorded 32,991 first-request tokens. The Fable follow-up confirmed the nine names, skills list, PNG and both self-reads. Fable passes every row; only the `.ico` input to `view_media` fails, as on every variant.
- **`view_media`** **rejects** **`.ico`** **files** (*"Unsupported media"*). That's Amp's tool; the wrapper passes the error through.
- **A background** **`Task`** **reported** **`cancelled`** **at launch in two variants**, so the stop row shows the end state, not that stop caused it.

## Solution

One plugin provides `codemode-only`, offered as one variant per model: the latest Astra, Sol, Opus and Fable. Every variant shares one tool setup and one set of instructions.

```text
Declared at thread start (D3)      code_exec, tool_search, Task, read_thread,
                                   mac_sidecar, manage_amp, shell_command (+ status, kill)
Inside code mode (D4, D7, D8)      ws_* wrappers for every other built-in,
                                   ws_wait_threads, ws_agent, decide,
                                   every other plugin's tools, Amp's amp.* functions
Mode instructions (D6, D11, D12)   which tool to pick, the skills list,
                                   then the tool list
```

The shared setup writes this exact declared list: `code_exec`, `tool_search`, `Task`, `read_thread`, `mac_sidecar`, `manage_amp`, `shell_command`, `shell_command_status` and `shell_command_kill`. The owner: *"Proceed"* (Space, 2026-12-12).

An allowlisted skills block, whose first two lines follow Pi's format (D11), tells the model which skills exist, including the TypeSafe skill that says when to use `decide`.

## Solution Details

### D1. The mode runs on Amp's own code mode

The mode declares `code_exec` and `tool_search` and runs no script runtime of its own. Amp's sandbox already isolates scripts the way Pi does: no `require`, `fetch`, timers or `process`, a fresh global scope on each run, and truncated output.

`tool_search` has to stay declared, because excluding it turns code mode off.

The owner set this with rule 1, on 2026-12-02.

### D2. One shared setup, offered as one variant per model, named codemode-only

The owner: *"Create mode with each latest astra, sol, opus, fable."* and *"rename the plugin/mode to codemode-only"*. The variants are a requirement for the rewrite, not a change to the current plugin; only the rename already applies to the current plugin.

| Mode key and label | Model (latest of each family in Amp today, from `list_agent_modes`) | Context window (`amp plugins show-agent-options --json`) |
| --- | --- | --- |
| `codemode-only-opus`, "codemode-only · Opus" | `anthropic/claude-opus-5-5` | 1M |
| `codemode-only-fable`, "codemode-only · Fable" | `anthropic/claude-fable-5-2` | 1M |
| `codemode-only-astra`, "codemode-only · Astra" | `openai/gpt-6.3-astra` | 400k, 128k output reported; input capped at 272,000 in practice |
| `codemode-only-sol`, "codemode-only · Sol" | `openai/gpt-6.2-sol` | 400k, 128k output reported; input capped at 272,000 in practice |

**Astra uses the 6.3 release.** The owner: *"update astra version to the recent 6.3 release."* (Space, 2026-12-12). It replaces `openai/gpt-6.2-astra` and reports the same window, output limit, efforts, vision and tool support, so nothing else changes.

**Astra and Sol compact at 272,000; Opus and Fable at 400,000.** The owner: *"Use 272 for the gpt models and 400 for the claude models"* (Space, 2026-12-12), after the test below showed Amp caps GPT input at 272,000. This replaces his same-day *"please just have it compact at 400k."* for all four, which followed *"My [provider] connectoin uses the subscription. keep all models at 400k please."*, *"set it how ever pi does it please."* and *"No, I want to use the 400k or whatever it is for all of the models, not each model its own window. I do not want the Claude models to be at 800k or a million."* Those had already replaced 383,616, 255,616, 240k, *"use their window for all the models we listed."* and *"keep 372k for all"*. The Opus 5.5 and Fable 5.2 variants set `compactionThresholdTokens: 400_000`; the GPT-6.3 Astra and GPT-6.2 Sol variants set `272_000`.

- **The earlier 383,616** was Pi's rule on a 400k window: Pi compacts when the context goes over the window minus `reserveTokens`, which defaults to 16,384 (`shouldCompact`, compaction.ts:267). Opus and Fable still compact well before their default of about 440k, as he asked.
- **Why the 272k price line didn't decide it.** OpenAI's API charges more above 272k input tokens but waives that for ChatGPT subscription usage ([Thibault Sottiaux, 2026-10-11](https://x.com/thsottiaux/status/2109430894604026039), and the ChatGPT rate card), and his connection uses the subscription. The 272,000 that applies is Amp's input cap, not the price line.
- **Tested: 400,000 fails for Astra and Sol (2026-12-12, throwaway probe plugin, since removed).** Run after the owner's *"can we test now beforehand?"* and *"test now e2e"*. Every GPT-6.3 Astra and GPT-6.2 Sol reply reports `maxInputTokens` 272000, so Amp caps GPT input at 272,000 whatever the displayed window. With a 400,000 threshold, a request at 273,084 passed, the next at about 307k failed with `CONTEXT_LIMIT_REACHED`, and the thread stopped without compacting. At 272,000 it compacted cleanly (204,671 → 76,261) and kept going.
- **Settled by his decision above:** the open risk and the 383,616 fallback no longer apply. The cap went to the Amp team as request #33 on 2026-12-12, sent early at his request (*"lets do this request now"*), an exception to rule 4. The TDD's D1 and D2 put each threshold in its variant row.
- The current plugin stays at 375k until the rewrite. Details are in the [TDD's D2](TDD.md).
- **One definition.** Tools, instructions and the skills list come from one source. Variants differ only in model.
- **Helpers follow the variant.** `ws_agent` helpers run on the model of the variant that started them.
- **"Latest" is a setting.** Changing a family's latest model is a one-line change, and moving to a newer model is a reviewed edit.
- **Each label names its model.** A plugin mode's model overrides a Space's Thread Model without a warning (request #23), so the label shows which model runs.

**The old** **`codemode-only`** **key is dropped at the switch, with no temporary fifth mode.** The owner: *"Don't keep the old version, you can always just review what the old threads did if we need to check what work they have done"* (Space, 2026-12-12). Labels name the family only, "codemode-only · <Family>". On the alternatives he answered *"No"* to the Opus variant keeping the bare key, *"No"* to putting the version in the label (such as "codemode-only · Opus 5.5"), and *"Yes"* to "Drop the old key at once."

- **Evidence:** all 31 unarchived threads in the old mode are tests: 18 "Codemode Only" and 13 "Native Only Full", from 2026-12-10 to 2026-12-12.
- **Not checked:** each thread stores its own agent definition, so old threads may still run after the switch. The end-to-end run doesn't test it: asked whether it should message one old-mode thread, the owner answered *"No"*.

### Alternatives and motivation (1)

**Earlier names.** The mode was called "Native Only Full" (`native-only-full`), then "Code Mode First" (2026-12-04), before the owner renamed it to `codemode-only` on 2026-12-10. The current plugin already uses the new name: `d94f504` renamed the file to `codemode-only.ts` with mode key `codemode-only`, and `65ccfce` later made it the folder `codemode-only/`. Threads created as `native-only-full` keep a mode key that no longer exists.

### D3. The mode declares only what code mode can't reach without losing features

Everything else lives behind code mode. These are declared, because a plugin can't call them in full:

| Declared | Why it can't be behind code mode |
| --- | --- |
| `code_exec`, `tool_search` | They are code mode (D1) |
| `Task` | Plugins can't call it. A plugin stand-in loses the subagent prompt and skills, background mode, stop, continue, and the transcript row |
| `read_thread` | Plugins can't call it. A stand-in adds a child thread and still calls `read_thread` itself |
| `mac_sidecar` | A plugin call reaches only its orb half, so start and stop fail |
| `manage_amp` | A plugin call reaches only its orb half, so every settings topic fails. It also swaps orbs |
| `shell_command`, `shell_command_status`, `shell_command_kill` | A plugin call never returns a process ID, so background commands need the declared tools. Commands that finish run through `ws_shell` inside code mode |

The owner set these on 2026-12-02 (Mac and settings) and 2026-12-03 (`Task`, `read_thread` under rule 2, and the three shell tools).

**Orb swap comes with** **`manage_amp`****\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***; there is no\*\* \*\*\*\***`swap_orb`\*\***\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\* \*\*declaration.\*\* the owner: *"If it means that the functionality is still there without it, yes."* This replaces his earlier *"Yes, obviously??"* to declaring `swap_orb`. `swap_orb` is not a tool in current Amp. Orb swap is `manage_amp` topic `orbs`, operation `swap`.

**Every plugin tool is allowed by default, behind code mode.** The owner: *"I'd rather just automatically have all tools included and then just have them part of code mode and not within the 3000 token budget."* The mode allows every plugin tool, including other plugins' tools and future ones such as `rpi_subagent`, without naming it. They are reached only through `tool_search` and `code_exec`.

**Every Amp tool, including future ones, should reach code mode on its own, natively through** **`amp.*`** **where possible, without growing the starting context.** The owner: *"I'd rather just automatically have all tools included and then just have them part of code mode and not within the 3000 token budget"*; on the `amp` module: *"Isn't the AMP module already under code mode? By default, therefore why would we even touch it?"* and *"Doesn't the mode autolist every tool AMP adds, so we always stay up to date."* This is his direction for D3 and D4. A plugin mode can't do it today (D4); it likely needs Amp request #30. Until then the `ws_*` wrappers cover the gap, and each new Amp tool needs a new wrapper. How to get there is being tested in the current plugin.

### Alternatives and motivation (2)

**Declare** **`swap_orb`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*.\*\* Chosen first, then dropped: it matched no tool. The current plugin added it (`c49f655`) and removed it again (`4e6fe94`); the mode's description now says `manage_amp` swaps orbs, and the schema test passes.

**Reach** **`mac_sidecar`** **and** **`manage_amp`** **from code mode.** No route exists (below), and a plugin helper given them only partly works, so declaring them in the main thread stays.

### Evidence

- **Orb swap works end to end** (2026-12-11, `4e6fe94`). In `codemode-only`, `manage_amp`'s `orbs` help lists `swap`, and a real swap moved a throwaway thread from a1.small to a1.medium: 2 to 4 CPUs, about 3 to 7 GB. The thread kept working, and a marker file in its backup folder survived.
- **Before that,** calling `swap_orb` from a plugin returned "Unknown tool: swap\_orb"; `code_exec` couldn't reach it, and Amp didn't offer it to his account (`c49f655`).
- **No route was missed for** **`mac_sidecar`** **or** **`manage_amp`** (2026-12-11, Amp CLI 0.0.1796961643; research, questions). From `code_exec`, Mac start and every `manage_amp` topic reach only the orb half ("Unknown mac\_sidecar executor action.", "Unknown manage\_amp executor call."); Amp's servers route these calls by name. None of these fill the gap:
  - the `amp` module (54 functions in built-in modes, none for Macs, settings or orbs)
  - the 21 built-ins a plugin agent can be given
  - `amp.configuration` (local CLI settings only)
  - any thread, UI or command API
  - the Amp CLI (some `manage_amp` topics, but no Mac start or stop, settings, orb expiry or swap)
  - the External API (42 paths, none for orbs, Macs, settings or secrets; it takes personal access tokens or M2M clients, not the orb's identity)
- **A plugin helper with** **`tools: 'all'`** **or an explicit include does get both, but only partly works** (research round 2). `manage_amp` settings `get` worked. Its `mac_sidecar` start failed with "permission-denied", while a declared start in a normal thread worked. The helper can't see the parent's Mac and can't swap its own orb ("This thread's orb cannot be changed"); swapping another thread through `thread` wasn't tried.
- **Pi has no split tools (rule 3).** Pi runs script calls in its own process through the same pipeline as model calls, and keeps tools that orchestrate other tools or ask the user out of scripts with `model-only` exposure (earendil-works/pi@7cf495dd7a90, docs/extensions.md:2780). Declaring Amp's split tools is the closest match.
- **A mode can't hide a plugin tool, but the plugin can block it there (tested 2026-12-10).**
  - Not hidden: every deferred plugin tool is reachable from `code_exec` and `tool_search` whether or not the mode names it. The mode's `exclude` has no effect; an excluded test tool stayed reachable.
  - Blocked, two ways: the tool checks the thread's mode with `amp.threads.get(ctx.thread.id).agent()` and refuses, which works only for the plugin's own tools; or a `tool.call` hook returns `reject-and-continue` in that mode, which blocks any plugin tool, including calls from `code_exec`. A blocked call stops the whole script, and `try`/`catch` doesn't catch it.
  - Not blockable: Amp's server-side deferred tools, such as `find_thread` and `get_current_time`, don't fire `tool.call`.
  - A `plugin__*` include wildcard would also declare non-deferred plugin tools at thread start, so the mode doesn't use one.
  - Hiding a tool per mode needs Amp (request #29).
- **The nine declared tools cost 10,240 tokens on Opus; the delegation and Mac tools cost the most** (2026-12-12, TDD D5 and the e2e proof). Measured with one thread per tool against a thread with none. Evidence only.

| Tool | Opus tokens |
| --- | --- |
| `Task` | 2,628 |
| `read_thread` | 2,118 |
| `mac_sidecar` | 2,107 |
| `shell_command` | 1,352 |
| `manage_amp` | 1,084 |
| `shell_command_status` | 451 |
| `shell_command_kill` | 423 |
| `code_exec` and `tool_search` together | about 80 |

### D4. Every other built-in is a code-mode wrapper

Each `ws_*` wrapper is a deferred plugin tool. It forwards its input to the built-in unchanged and returns JSON, which code mode turns into an object for the script. Wrappers follow from D1.

```text
Files and shell       ws_shell, ws_read, ws_edit, ws_create_file
Web and media         ws_web_search, ws_read_web_page, ws_view_media, ws_painter
Skills and threads    ws_skill, ws_send_thread_message, ws_create_thread,
                      ws_set_thread_status, ws_artifact
Mac satellite         ws_mac_shell, ws_mac_read_file, ws_mac_write_file, ws_mac_download
Prompts               ws_load_prompt
Background Task       ws_subagent_stop
App Store Connect     ws_app_store_connect, ws_app_store_connect_subscriptions
```

The App Store Connect wrappers manage the user's apps through their connected team API key (builds, TestFlight groups, testers and install links, tester feedback and crash logs, App Store versions, and submissions for review), and subscribe the thread to App Store Connect events (new feedback or crash reports, build processing, beta review, App Store version state) so those events arrive as messages. Both descriptions come from the built-in tools' own. They are useful only when App Store Connect is connected.

**No wrappers for** **`mac_sidecar`****\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***\*\***,\*\* \*\*\*\***`manage_amp`\*\***\*\***\*\***\*\***\*\***\*\***\*\* \*\*or\*\* \*\*\*\***`swap_orb`****\*\***\*\*\*\*\*\*\*\*\*\* \*\*(evidence, 2026-12-10).\*\* A plugin reaches only the orb half of `mac_sidecar` (no start or stop) and of `manage_amp` (only orb provider tokens and secret uploads), and calling `swap_orb` from a plugin returns "Unknown tool: swap\_orb" (found on 2026-12-11 to be because `swap_orb` isn't a tool). The current plugin removed all three wrappers (`65ccfce`). `mac_sidecar` and `manage_amp` are declared instead, and orb swap comes with `manage_amp` (D3).

**`ws_subagent_stop`** **stays;** **`ws_shell_status`** **and** **`ws_shell_kill`** **go.** The owner: *"proceed with the revision."* The current plugin keeps its status and kill wrappers until the rewrite.

Evidence only, not a decision: the current plugin shipped `6528f57`, so the Mac wrappers say the Mac must already be running and that a subagent without `mac_sidecar` asks its parent to start it.

### Alternatives and motivation (1)

**Use Amp's own** **`amp.*`** **functions instead of wrappers.** Rule 1 favors them, but a `codemode-only` thread doesn't get them (evidence below). The wrappers stay until Amp ships request #30 or request #1.

### Evidence

- **`ws_subagent_stop`** **matches native stop.** In a fresh `native-only-full` thread it stopped a running background `Task` in 735 ms. The `Task` ended with status "cancelled" and sent no result afterwards, the same as native `subagent_stop`. Neither stops shell commands the subagent already started: in both cases the child's shell loop kept running with the same process IDs.
- **`ws_shell_status`** **and** **`ws_shell_kill`** **add nothing.** They follow only processes started by the declared `shell_command`, which the declared status and kill tools already do. For a process started through `ws_shell` they return "No tracked shell command for PID".
- **The Mac wording was tested** on the published plugin: a subagent with no Mac read the new text, reasoned correctly, and failed cleanly without retries. Amp's own error still tells the caller to start the Mac with `mac_sidecar`, which a subagent can't do (request #31).
- **Amp's** **`amp`** **module doesn't replace the wrappers in this mode** (2026-12-11).
  - In a thread outside `codemode-only`, the `amp` module grew from 45 functions (2026-12-03) to 54, including `artifact`, `create_thread`, `send_thread_message`, `web_search`, `read_web_page`, `app_store_connect`, `app_store_connect_subscriptions`, `git_push` and `reload_configuration`. `artifact` list, `web_search` and `read_web_page` worked, and `app_store_connect` reached the tool. These calls leave `amp_builtin_call` records, which `ws_*` calls don't (request #2).
  - A `codemode-only` thread has only 45: `artifact`, `create_thread`, `send_thread_message`, `web_search`, `read_web_page` and `app_store_connect` are missing, so the wrappers stay the only route.
  - The tool list doesn't control it (child-agent tests). Every plugin-mode agent got the same 45 functions with the codemode list, that list plus `artifact`, no list, `'all'`, or an `exclude`. Listing `artifact` declared it at thread start (about 2.7k more starting tokens) without adding `amp.artifact`. Amp's own modes get 54; the extra 9 are `artifact`, `create_thread`, `send_thread_message`, `web_search`, `read_web_page`, `app_store_connect`, `app_store_connect_subscriptions`, `git_push` and `read_thread`.
  - **Confirmed cause** (research round 2, sections 8–12): the `amp` module depends on the kind of agent, not its tool list. Every agent defined through the plugin API, including a real `codemode-only` thread, gets the same 45 functions with include, add, exclude, `'all'`, omitted tools, or the unknown fields `tools.deferred` / `deferredTools` (ignored without an error). Built-in-mode threads get 54, and so does a plugin-created child of `amp.getBuiltinAgent('medium')`. The CLI's built-in mode table gives each mode `includeTools` plus a separate `deferredTools` list; the 45 match that deferred list minus integrations that aren't connected. The plugin agent schema has only include, add and exclude. Built-in modes also mirror nine server tools into `amp` from a curated server-side list: `painter`, `view_media`, `manage_amp` and `mac_sidecar` are declared but not mirrored, and `git_push` is mirrored without being declared.
  - So no plugin-mode setting today puts built-ins into `amp.*` without declaring them, and nothing adds future tools automatically. Seven wrappers (`artifact`, `create_thread`, `send_thread_message`, `web_search`, `read_web_page`, both App Store Connect tools) have native `amp` equivalents only in built-in modes.
- **Pi (rule 3):** `_getCallableTools` (agent-session.ts:1685) builds the callable set from every registered tool on each call, so tools added later are callable at once. In `only` mode, active direct tools stay callable from scripts while their declarations are dropped. Only `excludeTools`, inactive direct tools, `model-only` and `hidden` remove a tool. Amp gives plugin modes no equivalent.

### D5. Questions go to the thread as messages; there are no choice dialogs

The owner: *"Questions go to the agent thread, not UI dialogs."* `ask_user_choice` is left out. This is an accepted parity gap.

### D6. The mode keeps Amp's base system prompt, and its own instructions stay short

Replacing the base prompt would drop Amp's guidance on verification, Git, orbs and portals. The owner set this on 2026-12-03, with one mode and no lean variant.

For the rewrite, the mode instructions keep only what decides which tool to pick: code mode for everything, `Task` for stoppable subagents, and the declared shell for background commands. Per-tool details, such as the `ws_wait_threads` and `ws_agent` signatures and the `decide` note, move into each tool's own description, where `tool_describe` shows them on demand. The owner: *"Apply"*.

```text
Mode instructions, in this order
  1. which tool to pick   code-mode usage, the delegation rules (Task for stoppable
                          subagents), the declared shell for background commands
  2. skills list          D11
  3. tool list            D12, last, where Pi puts its codemode section
```

**The tool list comes last.** The owner: *"yes."* (Space, 2026-12-12), to *"Put the tool list after the skills list, the way Pi orders them."* He asked only how the draft compares with Pi: *"I want you to know how it compares, I didn't ask you to redraft it."* So the instruction text itself is not redrafted.

**Batching follows Pi's rule.** The owner: *"Apply"* (Space, 2026-12-12), to *"allSettled needs no new tool. It's one word in the mode's instruction text that tells the model how to write its scripts."* The line reads: "Use code\_exec to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls." It replaces the draft's "Batch independent calls with Promise.all and filter large results in the script". Pi's original is *"Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls."*; the only change is `code_exec` in place of `codemode`. With `allSettled`, one failed call doesn't lose the other calls' results. This is the one wording change to the instruction text; the rest stays as drafted. Details are in the [TDD's D5](TDD.md).

Pi's guidance is always loaded too, in its code-mode tool description.

### D7. `Task` and `read_thread` are declared; waiting and fan-out run in code mode

Rule 2 keeps `Task` and `read_thread` declared (D3) and moves waiting into code mode. The mode instructions tell the model to use `Task` whenever it needs background mode, stop or continue.

| Need | Tool | What it returns | What reaches the main context |
| --- | --- | --- | --- |
| A subagent with background mode, stop or continue | `Task` (declared) | Its result, to the model | Every result |
| Wait for threads to settle | `ws_wait_threads` in code mode | Each thread's state, any pending question, any error, to the script | Only what the script prints |
| One-shot helpers fanned out from a script | `ws_agent` in code mode | The helpers' final answers, to the script | Only what the script prints |
| Start threads and wait | `ws_create_thread` + `ws_wait_threads` | States but not answers, to the script | Only what the script prints |

**`ws_wait_threads`** **replaces** **`wait_for_threads`** **with the same behavior.** A thread counts as settled when it is idle, in error, awaiting approval, or blocked on a question for its owner. It polls every 15 s, times out after 300 s by default, and never waits more than 600 s.

**`ws_agent`** **stays, as an extra for scripts, not a replacement for** **`Task`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*.\*\* the owner: *"keep it"*. It runs one-shot helpers in child threads, each with its own tools, and the script uses their final answers.

**A helper gets the same setup as a** **`codemode-only`** **thread:** the same declared tools, wrappers, instructions and skills list, on the variant's model. The owner: *"When I mean the same tools as the normal thread, I'm talking about the normal code mode only thread so we have the same setup everywhere."* This replaced a small-tool-set draft. Each helper a script starts pays that starting context.

**A script can stop a helper.** The owner: *"make it be able to stop a helper"*. Like `Task`'s stop, cancelling ends the helper's turn but doesn't kill shell commands it already started.

```text
ws_agent start        createAgent(...).createThread({ parentThreadID }), then append(prompt)
                      -> returns the helper's thread ID at once
stop (a second deferred tool)  amp.threads.get(id).cancel()
ws_agent wait         polls until the helper is idle, then reads its last message
```

### Evidence

- **Starting context of a helper:** a fresh `native-only-full` thread, the setup a helper would get, started at 25,503 provider tokens, while a default Opus 5.5 thread with every tool started at 55,102.
- **Cancel (tested 2026-12-10):** both the stored handle and `amp.threads.get(id).cancel()` worked. The helper went from running to idle within 6 s, and the cancel call took 0.4–0.5 s. The helper's shell loop kept running on the orb, as with native `subagent_stop`. `ws_agent` today uses `run()`, which blocks until the answer, so it needs this start-then-wait split.
- **Waiting (tested 2026-12-12):** `waitForResponse` never resolves on a helper that is already idle (it timed out), so `ws_agent` reads the helper's last message instead.
- **Helpers and the threshold (tested 2026-12-12):** `ctx.thread.agent()` returns the plugin agent (model, label, instructions, tools) in its own thread, and from a `Task` subagent it returns the same agent and the parent's thread ID. Its definition carries no `compactionThresholdTokens`, so whether a helper keeps the threshold is checked in the first build slice.
- **Build findings (first publish, 2026-12-12):** a helper keeps its variant's compaction threshold (a Sol helper stored 272000). Amp refuses `parentThreadID()` on other threads, so `ws_agent` records each helper's parent in the plugin cache, as amprpi does. Helpers can't start helpers: Amp excludes `ws_agent` from them.
- **`ws_agent`** **now waits for a helper's real final reply (shipped under rule 5, 2026-12-12).** Action-sequence tests and a live probe found five faults, all fixed: a wait that started while a helper was idle mid-turn returned early; a turn that went idle after a tool call could outlive `timeout_seconds`; a stopped turn's partial text came back as the answer. The end of a turn is now read from the transcript, and a reply with a `tool_use` block counts as a tool call, because Amp's `messages()` omits `stopReason`. A live run on Opus passed: ownership refusals with no side effects, final replies after two tool calls, stop and timeout. The source repository `0776948` and `8e2339d`, plugins `d088d2a` and `56b5b71`; TDD D10 (rev 40) and the e2e proof (rev 7). Evidence only.

### D8. Decision models through a code-mode `decide` tool

The owner: add `decide` (2026-12-03).

- `decide` calls `amp.ai.decide`, which defaults to TypeSafe Jev.
- It checks Amp's limits itself, 1–20 questions and a 50,000-character state, and names the limit that failed.
- It bills the thread and returns the model version that answered.

### D9. TypeSafe guidance comes from the skill's description in Executor

The owner: *"Proceed with D9b."* The TypeSafe skill's description, listed by the skills list (D11), tells the model when to use `decide`. Nothing else ships: no hardcoded note in the instructions or in `decide`'s description, no copy of the skill in the plugin, and no gate on `decide`. This is done.

- **Where the skill lives:** `typesafe-ai` in the owner's Executor app **Global Skills** (slug `global-skills`). Amp names it `executor/global-skills/typesafe-ai`, and a script reads it with `executor.skills({ app: "global-skills", name: "typesafe-ai" })`.
- **What changed from upstream:** only the description. It now says to load the skill once per thread, before the first decision-model call (`plugins.decide`, `amp.ai.decide` and its helpers, or any TypeSafe call), and not to reload it later. The body is unchanged, with the MIT license and attribution kept.

### Evidence

- **End to end** in a fresh `native-only-full` thread: fetching the skill took 1.6 s, `decide` then answered in 0.5 s, and the agent followed the skill's advice on the companion question and the thresholds.
- **Gap until D11 ships:** nothing in that thread named the skill, and `tool_search` didn't find it. The model finds it on its own only once the skills list names it.

### D10. Wrappers copy their real tool's full schema and Amp's guidance

The owner: *"agreed"*, to schemas from `amp tools show --json` for machine-side tools and hand-written ones for server-side tools. Every wrapper takes its real tool's complete input schema, because Amp drops any input a plugin tool's schema doesn't declare; that full-schema fix is shipped evidence (`65ccfce`), not a separate decision of his.

```text
Machine-side tools    schema and description from `amp tools show <name> --json`, read when the plugin loads
                      (shell incl. status and kill, create and edit file, web search, read web page,
                       skill, Mac file, shell and download tools)
Server-side tools     no CLI schema ("No such tool"): copied from the definitions Amp gives the model,
                      naming the description each is based on
                      (painter, view media, artifact, the thread tools, Task, read_thread, App Store Connect)
```

For `mac_sidecar` and `manage_amp` the CLI returns only the orb half. The plugin API can call tools but can't list or describe them, so there is no in-process way to read a schema. The fully native option needs Amp (requests #1 and #9).

**Guidance placement.** The owner: *"Agreed"*. The key rule goes in the wrapper description's first sentence, so `tool_search` and the short tool lines (D12) show it. Amp's per-parameter guidance goes into the parameter descriptions, so `tool_describe` shows it next to each parameter. The rest of Amp's text stays in the full description. A description may shorten Amp's text; inputs it leaves out still pass through.

**Every wrapper passes all inputs through.** The owner: *"sure."* (Space, 2026-12-12), to *"Should wrappers let all inputs through? It's recommended, because nothing can be silently dropped."* Every `ws_*` schema sets `additionalProperties: true`, so Amp passes every input to the wrapper, the wrapper forwards it unchanged, and the real tool validates it. The saved schemas now only document inputs, so a stale schema can no longer drop one. Request #9 remains the full fix.

- **Tested 2026-12-12:** a tool whose schema declares only `a` drops `b` and `c`; with `additionalProperties: true` all three arrive. Amp itself rejected a bad `artifact` action and a missing `view_media` path.
- **Docs refresh:** a daily run refreshes the docs exactly for 15 of the 21 wrappers: 10 from `amp tools show` and 5 from `tool_describe("amp.<t>")` in a default-mode thread. The other 6 have no source found (painter, view\_media, set\_thread\_status, subagent\_stop, load\_prompt, Read); their inputs still work, but their docs can lag. Since the old plugin was deleted, those 6 come from agents describing their own tool definitions, not from the old file.
- **How the daily run starts: the Executor Amp app, at 00:01.** The owner asked for it there (*"add the daily refresh required for the codemode plugin"*, replying about the Executor Amp app) and set the time: *"Do it at 00:01 please"* (Space, 2026-12-12), to the plan *"The daily refresh fits in the Executor Amp app, which can already start Amp threads on a schedule."* A scheduled run named `codemode-only-schema-refresh` uses cron `1 0 * * *` in <owner's time zone> (his time zone; he didn't name one). It starts a fresh default-mode orb thread in the source repository, named by its Amp project ID `<project-id>` because Amp rejects the name `the private source repository` with 404 "Project not found". The thread's message is in the `maintain-amp-plugins` item below. The app checks for due runs every minute, so the thread starts at 00:01. The script updates 10 schemas from `amp tools show` and 5 from `tool_describe("amp.<t>")`, runs the schema test, and runs `scripts/publish-amp-plugins` only when something changed. Executor can't run the refresh itself, because it needs the Amp CLI and `tool_describe`. **Done (2026-12-12): the first run passed** (refresh of 21 schemas, 26 tests and the type check, then commit, push and publish of `b2783c1`), and the TDD thread reports the run is enabled at 00:01 local time. Its CI alert couldn't be created: only a workspace subscription can watch the organization's repo.
  - **The nightly run refreshes the schemas, runs the plugins' tests and publishes; it no longer rebuilds the skills list.** It first did both scripts (the owner: *"i assume so. any reason not to?"*), but a nightly list lags up to a day. The owner: *"This won't work because when I'm adding skills I need this to happen relatively quickly. What we can do is just Create a skill for the repo itself of how to add or maintain skills and then at the very end it says to always push it to execute or whatever, always update the code mode, only plug in instructions shit."* (Space, 2026-12-12).
  - **It tests only** **`codemode-only`** **before publishing, and starts a new Amp thread every time.** The test is a safety check that the plugin still loads and every wrapper still matches Amp before the refreshed copy reaches every thread. The owner: *"graet proceed"*, and *"keep. start a new amp thread every time."* (Space, 2026-12-12). Before publishing it also runs the type check against Amp's latest plugin types (D10).
  - **The skills list updates when a skill is added.** A repo skill for adding and maintaining skills, now `manage-skills` in the source repository (`04c8a6a`; first named `maintain-skills`), ends by pushing (Executor picks the skill up within about 5 minutes), then running `build-skills-list` and `scripts/publish-amp-plugins`. The fast update is his request; doing it through `build-skills-list` and dropping it from the nightly run is the coordinator's plan, which he hasn't confirmed.
  - **The thread's message is only "/skill:maintain-amp-plugins"; every instruction lives in the skill.** The owner: *"that skill should be in the repo and a non model invocable one. the executor launched amp thread prompt should then mention it by name to launch it. all instructions should be in the skill. prompt only references it with /skill:<name>."* (Space, 2026-12-12), refining his earlier *"would it need ot launch an agent? if yes, lets package it in a skill. writting according to /skill:writing-for-agent."* and *"This skill essentially covers everything that AMP plugins currently needs, right? If so, please just rename it also that it's just about AMP plugins."* `maintain-amp-plugins` covers every Amp plugin in the source repository (the nightly run, changing a plugin by hand, and failures), lives in `global-skills/` in the repo with `disable-model-invocation: true`, and is written during the build with writing-for-agents.
  - **Depends on the new Executor Amp app.** That app is about to be rewritten from scratch through amprpi, and this refresh is one of its requirements: scheduled runs that start an Amp thread on a cron in a time zone, plus a run-now action.

**A schema test is required for the rewrite.** It loads the plugin and fails when a wrapper's properties differ from the saved file, or when its `additionalProperties` isn't true. It no longer requires the schema to equal the real tool's.

**The plugin's tests follow tear's and Executor's testing principles: 42 tests (shipped under rule 5, 2026-12-12).** They combine fixed examples; generated properties for the tool list and settled rules; seeded, shrinking and replayable action sequences for helpers, covering ownership (with a second look after each refusal) and turn completion; and 15 planted bugs, each of which must make a named test fail. Same commits as the `ws_agent` fixes in D7. Evidence only.

**Before every push, the plugin type-checks against Amp's latest plugin types.** The owner, in the amprpi thread: *"send this request to the codemode space too for that plugin. add it to the smkill if its instructions."* (2026-12-12), to *"the PRD has the new plugin type-check against Amp's latest plugin types before every push, without pinning a version"*. The check runs `tsc --strict --noEmit` against the types in the latest `@ampcode/plugin` (`npm pack @ampcode/plugin`, `package/index.d.ts`), with no pinned version. Only errors in our own files count, not the library's own `Symbol.observable` error.

- **Where it's written:** the codemode-only README and the `maintain-amp-plugins` skill's nightly steps, so it also runs before every publish.
- **Daily check:** the Software Update Tracker runs it every day at 09:00 in the owner's time zone and notifies the TDD thread as codemode-only's owner.
- **The 00:01 nightly run also type-checks every plugin in** **`plugins/amp/`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*, fixes what breaks and tells each plugin's owner (shipped under rule 5, 2026-12-12).\*\* the owner, in the TDD thread: *"also run at 00:01"*. The `maintain-amp-plugins` run calls `scripts/typecheck-amp-plugins` (the same `tsc --strict` check against the latest `@ampcode/plugin` types as the 09:00 run). It fixes a failure with the smallest change that fits the new API and notifies the plugin's owner thread: the TDD thread for codemode-only, the amprpi thread for amprpi. The source repository `3bc6859`; TDD D10 updated. It hasn't run on a schedule yet.
- **Passes:** the type-check script passes against `@ampcode/plugin` 0.0.0-20261212001311 (first publish, 2026-12-12).

### Alternatives and motivation (1)

**Hand-written schemas that declare only some inputs.** Server-side wrappers stay hand-written, as the owner agreed: write them by hand and record which description each one is based on. What failed was cutting their schemas short, which lost inputs (evidence below), so each hand-written wrapper now copies its real tool's full schema from the definitions Amp gives the model.

### Evidence

- **Hand-written schemas dropped inputs** (2026-12-10). A probe tool declaring only `a` received `{a}` when called with `{a, b, c}`. Eight wrapper schemas were cut short, so those inputs never reached the real tool: `ws_artifact` (every field but `action`, so every publish failed), `ws_create_thread`, `ws_app_store_connect`, `ws_app_store_connect_subscriptions`, `ws_send_thread_message`, `ws_painter`, `ws_read_web_page` and `ws_view_media`.
- **The fix shipped** in the current plugin (`65ccfce`): every wrapper uses its real tool's full schema. The schema test covers 35 checks (each wrapper plus the CLI comparison) and passes 35 of 35; on the old plugin it fails with the dropped inputs above (e2e proof).
- **What** **`amp tools show`** **returns:** a tool's name, its full description including Amp's own guidance, and its input schema, for example `shell_command`'s rules on `workdir` and timeouts.

### D11. The mode instructions end with a plain list of Global Skills' model-invocable skills

The list tells the model which skills exist, so it loads the right one without being asked. Users can also name a skill: `/skill:<name>` for a skill in Executor's Global Skills app, `/askill:<name>` for an Amp skill. In the CLI, a message that starts with `/skill:` opens the command palette and is discarded, so there the reference goes after other text.

```text
The following skills provide specialized instructions for specific tasks.
Load a skill's file when the task matches its description.
When the user writes /skill:<name>, load that skill from Executor before acting with executor.skills({ app: "global-skills", name }).
When the user writes /askill:<name>, load that Amp skill before acting with plugins.ws_skill({ name }).

Available skills:
- typesafe-ai (Executor app global-skills): {description from Executor}
- writing-for-agents (Executor app global-skills): {description from Executor}
```

| Part | What we'll do | The owner |
| --- | --- | --- |
| Source | The plugin appends the list through `createAgent`: only the skills we choose, not every skill the native skill tool or Executor offers | *"Use creatagent and append dynamiccaly the skill list we decide to append to it. Not all the skills that are available to native amp skill tool or executor."* |
| Which skills | Every Global Skills skill without `disable-model-invocation: true`. When decided: typesafe-ai, writing-for-agents and a personal skill. At the first publish (2026-12-12), 10 of the 46 Global Skills skills are model-invocable and listed, and the skills block adds about 1,254 tokens | *"model invocable ones that come from the global skills app"* |
| Wording | The block above: Pi's first two lines, each loader on its reference line. Applied to his Global AGENTS.md on 2026-12-10 | *"Apply"* |
| Format | A plain list, not Pi's `<available_skills>` XML | *"use a plain list."* |
| `skill:` | Names a skill in Executor's Global Skills app, loaded with `executor.skills({ app: "global-skills", name })`, so the model never searches other apps; `askill:` names an Amp skill (the owner's earlier rule). Tested 2026-12-11 in a fresh `codemode-only` thread: `skill:a personal skill`, which isn't listed, loaded on the first call with no list call | *"Shouldn't this be changed to specifically the Executor global skills app considering i would only refer to those manually?"* (Space, 2026-12-11), then his exact line: *"When the user writes skill:<name>, load that skill from Executor before acting with executor.skills(\{ app: "global-skills", name \})."* (*"why bloat this again?"*). The app is named only in the call. This replaces the "load that Executor skill" wording he approved with *"update It."* |
| Slash forms | `/skill:<name>` and `/askill:<name>`, replacing `skill:` and `askill:`. Tested 2026-12-12: the web composer sends a message starting with `/skill:` as text, with no palette, and `/skill:` partway through a message sends in both the web composer and the CLI. **Limit:** in the CLI, a message that starts with `/skill:` opens the command palette, the rest goes into its filter, Enter sends nothing and Escape discards the text. In a fresh `codemode-only` thread, `/skill:a personal skill` and `/askill:building-schedules` both loaded on the first call, with no list call | *"also it should be /skill: not just skill. or /askill: not just askill:"*, then *"keep without the /"*, *"actually keep the /"*, and after the CLI result: *"with slash."* (Space, 2026-12-11 and 2026-12-12) |
| Where it lives | In the mode instructions, so default threads don't list Executor skills twice. When the rewrite ships, Global AGENTS.md loses only the plugin's lines: Pi's two skills-list lines, "Available skills:" and its entries. The `/skill:` and `/askill:` lines and everything else stay | *"Apply"*, then *"dont touch instructions that have noting got to do writh the plugin liken the sentence mentioning my name."* (Space, 2026-12-12) |
| Allowlist rule | Lives in the plugin. A separate file would be read at the same moment, so it adds no freshness | *"Agreed"* |
| Relative-paths line | None. Executor skills are read by name and `file` | *"Agreed"* |
| Skill-name autocomplete in the composer | None | *"No."* |

- **Rollout.** The current plugin has no skills list, so Global AGENTS.md keeps its list (today typesafe-ai and writing-for-agents) until the rewrite ships. The same step then removes only Pi's two skills-list lines ("The following skills provide…" and "Load a skill's file…"), "Available skills:" and its entries, so `codemode-only` threads never lose the list. The `/skill:` and `/askill:` lines, his name and every other line stay. **Done (2026-12-12):** Global AGENTS.md now holds only his name line and the `/skill:` and `/askill:` lines. Pi's two skills-list lines went last; the owner: *"apply revision"* (Space, 2026-12-12), to *"In AGENTS.md they'd introduce a list that's no longer there. The recommendation is to remove them."* The design thread removed them.
- **No file-reading sentence** (a finding from testing, not an owner decision) **and no slash command** (a worker proposal, dropped after the owner's question; see the alternatives below). The `/skill:` and `/askill:` reference forms are not commands: the model reads them as text (see the slash-forms row). The `ws_skill` result gives the skill's folder and `executor.skills` takes `file`. In Amp, `/` opens the command palette, so users name skills in plain words or with `skill:` / `askill:`.
- **Requirement** (not an owner decision). The model loads either form without failed calls and without a separate fallback sentence.
- **List edits reach new threads only.** Adding, removing or describing a skill changes the mode instructions. Running threads keep theirs, though they can still load any skill by name (request #24).
- **When the plugin loads.** When its plugin host starts: when the Amp CLI starts, and when a new orb starts, which happens for every new orb thread. A new thread in an already-running CLI or orb doesn't reload it. A push to the plugins repo reaches new orbs; a running orb needs **Reload Configuration**, either `thread: reload configuration` in the command palette or asking the agent. New orb threads ran the renamed mode right after `d94f504` was pushed.

### The list is rebuilt whenever a skill is added or changed, and published with the plugin

The owner: *"9-15s delay is waaaaaaay too long"*, so nothing is fetched when the plugin loads. His reason: a skill's name, description or flag can only change through the the source repository repo and a deploy, so the deploy refreshes the list. There is no timer and no manual refresh tool. The owner: *"rebuild on deploy using executor amp connection"*, then *"then remove the manula tool"*. If a push fails, rerunning the deploy fixes it.

The agent session that changed the skills runs the deploy itself, with nobody present. The owner: *"All changes in that repository will be done from an agent session anyway. … You're having an agent, you're launching the script and then the script should launch whatever it requires to get the fucking job done."* and *"mcp is easier if i dont need to be present"*.

```text
agent session in the source repository adds or changes a skill in global-skills/
  follows the manage-skills skill (the source repository 04c8a6a)
    validate-skills, commit and push to main     -> Executor serves it within about 5 minutes, no deploy
    plugins/amp/codemode-only/build-skills-list  -> writes plugins/amp/codemode-only/skills.json
    commit, push, scripts/publish-amp-plugins    -> carries the plugin and its list to his plugins repo
  new threads load the new list
```

**No deploy step.** The owner: *"Yes"* (Space, 2026-12-12), to *"Drop the old deploy step, since the new skill for adding skills does that job."* Pushing to main already releases the skills, so there is no loader, no Executor deploy program and no `deploy-global-skills` skill. The skill for adding and maintaining skills is `manage-skills` (it was `maintain-skills`); it ends by running `build-skills-list`, committing, pushing and publishing.

**Global Skills reads all 46 skills straight from GitHub through Executor's own** **`githubSkills`** **loader; pushing to main is the whole release (shipped under rule 5, 2026-12-12;** **proof****).** The app serves every skill in `global-skills/` on the source repository' main branch (app version dpl\_fc4ea516…, through a new GitHub account acc\_b0e98fe1… with all four hosts). `global-skills/` is now the repo's only skills folder. The first switch, earlier the same day, used GitHub's REST API for 6 skills (69 files; the source repository `22ac302`, `559e441`, `09f6482`): a pushed edit appeared in 3 min 30 s, its revert in 5 min, and reads failed for about 2 minutes during the switch.

- **Every file matches main.** All 828 files of the 46 skills read through `executor.skills` and matched main byte for byte (fingerprints and per-skill file counts).
- **No deploy.** A marker pushed to a personal skill (`f215784`, 13:30:31 UTC) went live by 13:34:39, and its revert (`09f6224`, 13:34:50) by 13:40:35, back to the earlier revision.
- **Skill references still work:** `/skill:maintain-skills` (now `manage-skills`) loaded in a fresh `codemode-only` thread.
- **Limits the folder keeps,** enforced by `validate-skills`: text only, at most 1,000 files and about 14 MB in total, at most 1.9 MB of JSON per skill (Executor's 2,000,000-byte cache entry), and string metadata. diagram-design drops its example pages; last30days drops `scripts/lib`, so its script can't run from the Executor copy.
- **Open: user-only skills reach the model.** Executor has no `disable-model-invocation` field, so skills marked that way, such as `maintain-amp-plugins`, are still offered to the model through `executor.skills`. The codemode-only list (D11) still leaves them out.
- **The REST-API stage differed from the TDD's D6:** it read through GitHub's REST API because the old GitHub account was connected for `api.github.com` only, and Executor refused `githubSkills`' hosts for it. Resolved by the 4-host account above.
- **Executor's** **`githubSkills`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*, with a fixed cut (now live).\*\* the owner: *"would prefer this."* (Space, 2026-12-12), to *"Executor's documented route. Executor maintains it. You'd reconnect your GitHub account once in the browser, adding github.com and raw.githubusercontent.com."* Sync leaves out binaries and diagram-design's 238 `assets/example-*.html` pages, flattens nested metadata to strings, and fails above 1,000 files or about 14 MB of text, Executor's in-memory cap. The owner reconnects the existing GitHub account with github.com and raw.githubusercontent.com added; until `githubSkills` is verified, the REST loader stays live. He also asked *"but what is cut and why?"*
- **Corrections from the TDD (evidence, not his words).** 15 of 45 skills fail Executor's parser (checked at Executor v2 `e655f5d`): 14 with nested metadata, plus a personal skill's `allowed-tools` list. Reported upstream as UsefulSoftwareCo/executor#2678; the nested-metadata part was already #2512. Diagram-design's Markdown has 231 links to 213 of its 238 cut example pages, which break in Executor's copy. Sync fixes the vendor skills, and four hand-maintained ones get flattened once by hand. The cut touches only vendor skills (last30days and diagram-design). The GitHub account is reconnected with all four hosts (api.github.com, api.githubcopilot.com, github.com and raw.githubusercontent.com), so Executor's GitHub app keeps working. The owner asked *"What are the fixes that need to happen in those skills that you just mentioned?"* and *"lets do the gh token thing now."*
- **`global-skills/`** **holds every non-archived skill, so** **`global-skills.yaml`** **and** **`scripts/build-global-skills`** **go away;** the cut and flattening happen inside `scripts/sync`. This answers his question *"Is this still needed considering executor is supposed to serve all the ones the repo actively has?"*; he didn't explicitly order the removal.
- **`build-skills-list`** **and** **`refresh-native-schemas`** **live in** **`plugins/amp/codemode-only/`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*, beside its tests,\*\* not in the repo's `scripts/`; The skill-adding skill calls `build-skills-list` from there. The owner: *"arent these part of a skill? if yes, move to that skills dir. not to repo scripts dir."* They belong to the plugin, not a skill, so the plugin folder is the coordinator's reading of his rule, not his explicit choice.
- **Still open:** the Generate items workflow is still red, for a reason that predates this change (`test-package-ownership` needs dotfiles).

**List script (planned, not built)**

|  |  |
| --- | --- |
| Kind | Plain code, no MCP and no network. It reads files and writes one file |
| Inputs | The Global Skills source folder in the source repository (one folder per skill, each with `SKILL.md`), and the path of the list file, `plugins/amp/codemode-only/skills.json` in the same repo |
| Does | Reads each `SKILL.md` frontmatter, drops skills with `disable-model-invocation: true`, and fails without writing if a skill lacks `name` or `description` |
| Output | The list file: a JSON array of `{ "name", "description" }`, sorted by name, with the app fixed as `global-skills`. The plugin renders each entry as `- <name> (Executor app global-skills): <description>`. Prints `changed` or `unchanged` and exits 0; any error exits non-zero |
| List file | `plugins/amp/codemode-only/skills.json` in the source repository, which the existing publish copies to `codemode-only/skills.json` in his plugins repo. The rewrite's plugin is a `codemode-only/` folder with `index.ts` and `skills.json`, as `amprpi/` already is (the PRD first planned this as a change from the single file `codemode-only.ts`; the current plugin became a folder in `65ccfce`) |

**The plugin's source moves into the source repository, and the existing publish carries the list.** The owner answered *"yes"* (Space, 2026-12-12) to: *"should the plugin's source move into the source repository, the way amprpi did? Then its existing publish carries the skills list, and the separate push script isn't needed."* The plugin source becomes `plugins/amp/codemode-only/` in the source repository, as amprpi is. `scripts/publish-amp-plugins` copies only folders under `plugins/amp/`, so it now carries `skills.json` with the folder. The separate push script (`sync-skills-list.sh` and the `amp clone user-plugins` clone-and-push) goes away. Nothing runs `scripts/publish-amp-plugins` automatically: no CI job or hook, so a person or an agent runs it by hand.

**TDD checks for this path**

- The plugin loads `skills.json` at startup and renders the block exactly as above.
- A test skill flagged `disable-model-invocation: true` is left out of the list, and an unflagged one is included.

### Alternatives and motivation for the deploy step (5)

**A deploy step of two fixed scripts (dropped).** The owner: *"wouldnt adding a sync script to the skill do that deterministically and therefore more reliably?"* (Space, 2026-12-11). The plan was for the skill's prose to shrink to "push, then run these two commands with this commit, and stop on any non-zero result". Every decision about which files to send, what to remove and when to deploy lives in code. **Planned only, not built.** The hard part is getting Global Skills' files into Executor without the agent carrying them. Executor already reads his GitHub: its GitHub account reads the private `the private source repository` repo (whole tree in one call, checked 2026-12-11). So the deploy program runs inside Executor and fetches the files itself; only a commit hash passes through the agent.

```text
code_exec (fixed loader, ~10 lines, copied from the skill unchanged)
  executor.call github getContent  scripts/deploy-global-skills.js @ <commit>
  executor.execute(that program, with commit = <commit>)
     inside Executor: read the tree at <commit>, map it by a manifest, appManagement.source,
     appManagement.commit (expected = that revision), appManagement.deploy, then check the skills list
```

A model-invocable `deploy-global-skills` skill in the source repository would have run it after every Global Skills change. The instructions are a skill written with writing-for-agents, and the list build is a plain script. The owner: *"have it cerate a skill according to /skill:writing-for-agents"*, then *"add it to the prd please. don't yet write the skill"*. **Both are planned here only and not built;** nobody is writing them now. A skill was chosen over a single line in the source repository' AGENTS.md. Its TDD checks were: the loader deploys a known commit unattended and a second run reports "unchanged"; the program stays within Executor's per-run limits; a manifest resolves `skills/` and `.generated/skills/`, including symlinks such as `skills/typesafe-ai`; and the session's Executor grant covers all apps. Dropped once Executor's `githubSkills` served the repo directly (above), so pushing to main is the release.

**The agent passes the files to** **`appManagement.commit`** **from** **`code_exec`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*.\*\* `code_exec` has no filesystem, so the file contents would have to pass through the model as program text. Global Skills is 71 files and about 185 KB today (checked 2026-12-11), too large for one program (a 64K inline limit, not checked here), so one deploy would take several `execute` runs, each copied by the model. Copying 185 KB by hand is the least deterministic step of all, so this was the original plan and is replaced.

**Executor's CLI from a shell script.** Fully scripted, but it needs a device login, so it works on his Mac and not unattended in an orb.

**Plain** **`git push`** **to the app's Git URL, then deploy the commit.** `appManagement.git` returns `https://executor.sh/git/<org>/global-skills.git` with no credentials in it, and the push needs its own Executor sign-in, which has the same problem as the CLI. Untested.

**A plain script with its own MCP client and OAuth.** It would need an MCP client library and its own OAuth sign-in and token storage, duplicating the grant Amp already holds. Untested.

### Alternatives and motivation (9)

**Pi's XML format.** Pi's `formatSkillsForPrompt` uses `<available_skills>` XML with `<name>`, `<description>` and `<location>` tags. The plain list saves about 40 tokens per skill.

**Other reference forms.** An `executor/<app>/<name>` form was withdrawn on 2026-12-03, and a `/skill:` hook proposed by a worker was dropped after the owner's question, because `/` opens Amp's command palette. The owner later chose `/skill:` and `/askill:` as plain reference forms anyway (*"with slash."*); testing showed only a CLI message that starts with `/skill:` is caught by the palette.

**Build the list from Executor when the plugin loads.** The owner asked whether the list could come from the Executor skills that are model-invocable, as Pi filters out `disable-model-invocation` skills. It works but is too slow, and it can't run at thread start (evidence below). The recommendation then was to build it on plugin load and on Reload Configuration, filtered to apps the owner chooses (Global Skills today), keeping the last good list when Executor fails; new threads get the fresh list, and running threads keep theirs. Exposing the flag in Executor's list call (an Executor-side change) would cut it to one call. Replaced by building at deploy.

**Other ways to fill the list at load:** list names only from the list call (one call, but descriptions and the flag are missing), or fetch in the background and re-register the mode when it arrives (untested; threads started before then get no list). A cache doesn't help in orbs, because each new orb starts empty.

**A 30-minute timer plus a manual refresh.** The owner first asked for it. It can work, as long as the list lives in the plugins repo: every new orb loads the plugin from the repo, so it starts with the latest list and no Executor calls, while Executor storage would need an Executor call at plugin load, which brings back the delay. A scheduled orb thread would read Global Skills, drop user-only skills, write the list into the plugins repo, and push only on change; a deferred `refresh_skills` tool would run the same script and reload configuration. Threads that are already running keep their instructions (request #24). It costs 48 agent runs a day at about 26k starting tokens each, roughly 1.2M input tokens a day, plus 15–50 s of Executor calls and an orb per run, and most runs find no change. When Executor is down a run pushes nothing, so the last list stays. Baking the list in at publish costs nothing ongoing but goes stale if a skill changes and nobody reruns it; the timer stays at most 30 minutes behind, at the cost above. Not chosen.

**A manual** **`refresh_skills`** **tool.** The owner first asked for one, then: *"then remove the manula tool"*, because every change goes through the repo and a deploy anyway. Where it could have lived:

| Option | Who could call it | Trade-off |
| --- | --- | --- |
| Code-mode tool in the `codemode-only` plugin | Agents in `codemode-only` threads, from `code_exec`. Not Pi, not a terminal. Default threads only where the plugin's tools load | A second implementation next to the deploy step; Amp-only |
| Tool in the Executor Amp app | Anything connected to Executor: `codemode-only` (`executor` module), default threads (Executor MCP), Pi with Executor's MCP, and him through Executor's CLI | One implementation, the same call the deploy step makes; depends on the app being finished |
| Tool in the Global Skills app | Same callers as the Executor Amp app | Sits with the skills it refreshes, but Executor's app docs show no way for one app to call another app's tool, so it would hold its own copy of the Amp token and call Amp's API itself |
| Script in the source repository | Him from a terminal, and the deploy step. Agents only by running it in a checkout of that repo | Needs the token or an Executor sign-in wherever it runs |
| Plugin tool that calls the Executor app | Same as the plugin row | Wraps a call `code_exec` can already make |

The recommendation then was the Executor Amp app, dropped with the tool: `refresh_skills` would be a tool in that app, starting the publish thread in the source repository, whose instructions live in that repo. The deploy step and every harness would use the same call, and the plugin would need no tool of its own: `codemode-only` agents reach it through the `executor` module. After a push, a running orb still needs Reload Configuration; new threads get the list on their own.

**A publish script that starts a separate Amp thread.** The owner chose it first (*"Actually just have the script start in amp thread, it makes it easier."*), replacing a plan to run `amp` and its Git credential helper on the publishing machine. The script would send `POST https://ampcode.com/api/v2/threads` with `Authorization: Bearer <token>`, `project`, `message` and optionally `agentMode` and `title`; it needs only `curl` and the token, so it works from any harness. The token: an Amp personal access token with the single scope `amp.api:threads:write`, stored in the owner's password manager. It's the token the Executor Amp app thread already asked him to create; only the owner can create it, in Amp's access token settings. The thread runs as him, with his access and credits, so the token needs no Git scope. It runs in project `the source repository`, so skill changes must be pushed to GitHub first; it runs `amp clone user-plugins`, writes the list, commits and pushes, with no orb setup change. Estimated cost per publish, not measured: one orb and a few agent turns, about 100k–200k input tokens in `codemode-only`, where each turn starts at about 26k input tokens and grows a little per turn, mostly cached, plus Executor's 15–50 s if it reads Global Skills; about twice that in default mode. The owner then chose to send it through his Executor Amp app instead of the API directly (*"lets finish the app first"*): the app would need a create-thread tool wrapping `POST /api/v2/threads` and the same token linked as its account (the token's creation is where its build thread stopped; its brief already covers all of Amp's API, so create-thread would be part of it), keeping the token inside Executor but making the script depend on a signed-in Executor connection (its CLI or MCP), which was untested from a plain script and which TDD would have had to test, on Executor being up, and on the unfinished app. The app was being built in the "Build Executor Amp app" thread, which also creates the token; until then it had only an `actor` tool and no linked account, so publishing waited on it. Calling the API directly needed only `curl`, `op` and the token. The deploy-skill decision replaced both.

**Executor's CLI instead of its MCP.** The owner asked: *"why executor's cli and not its mcp?"* The CLI exists and deploys (`executor apps commit`, `executor apps deploy`; npm `executor@beta`, 2.0.0-beta.86), but hosted Executor signs it in only with `executor login`, a device code he approves in a browser, and every fresh orb starts signed out. Executor documents `EXECUTOR_API_KEY` only for a local or self-hosted server, so an orb secret or a 1Password read has nothing to hold. The CLI suits his Mac, not an orb. A plain script calling MCP without an agent would need an MCP client library and Executor's OAuth sign-in; it's untested and saves nothing.

**An Executor app that deploys from GitHub.** Ruled out: Executor's docs say app-to-app calls are deferred, and the app would need its own GitHub access.

### Evidence

- **Both reference forms work.** Five fresh `native-only-full` threads tested the block: `askill:` with listed and unlisted Amp skills loaded through `ws_skill` on the first call; `skill:` with listed Executor skills loaded on the first call; `skill:` with unlisted Executor skills found the app with `executor.skills({})`, then loaded the skill, with no failed calls; a `skill:` name that doesn't exist was reported missing and the task went on. In 5 of 5 tests, threads found a skill's other files without a file-reading sentence.
- **His wording was tested** in an agent whose only instructions were that wording plus the list: a listed skill loaded on its own with `executor.skills`, and `skill:` and `askill:` loaded the right skill, with no failed calls. It saves 29 characters, about 8 tokens.
- **A list in Global AGENTS.md** (tested 2026-12-10 with five Executor skills) works in main threads: `native-only-full` and default threads loaded the right skill on their own and by `skill:<name>`. It costs about 500 provider tokens per thread (Amp shows 302), lists Executor skills twice in default threads, and doesn't reach `Task` subagents. His Global AGENTS.md first listed typesafe-ai, writing-for-agents and a personal skill (617 provider tokens; a personal skill and a personal skill left out as user-only), then dropped a personal skill (513, the owner: *"Yes"*), then took the plain list with the new `skill:` line (420).
- **Reading Executor at load is slow.** From a plugin through `ctx.tools.call('executor.skills', …)`, `executor.skills({})` listed all 20 Executor skills; one read per skill finds the flag, giving 18 model-invocable and 2 user-only (a personal skill, a personal skill). The list took 2.4–7.9 s and reading every skill 8.9–14.9 s. For Global Skills alone (3 runs) the list took 5.2–10.8 s and five parallel reads 9.4–40.7 s, 14.6–50.8 s in total, so Global Skills alone is no faster than the whole catalog. Each call is a round trip from the orb to Amp, to Executor's MCP server, to the Executor app and back, so a parallel script doesn't help: the list call alone takes seconds, and the reads wait on it. The list doesn't carry the flag. The list also includes the 13 tool skills of Executor's connected apps (github, cloudflare and others), not only Global Skills. When Executor is down or an app is missing, the call fails in under a second, so the list would be empty.
- **It can't run at thread start.** `createAgent` takes fixed instructions, and Amp keeps a running thread's instructions (request #24). A plugin's `agent.start` hook can only append text to the user's message, not to the system prompt (per the plugin API types; untested). If the plugin waits for Executor before registering, the mode and its wrappers aren't available until it finishes; if it registers first, its instructions are already fixed.
- **Executor's MCP can deploy app source.** Per Executor's app docs, `appManagement.commit` saves the complete file list and `appManagement.deploy` deploys it, with an MCP connection granted all apps. A program holds at most 65,536 characters of source written into it.
- **The orb's Executor MCP needs no sign-in in the orb.** It's a personal remote MCP server in his Amp settings (`https://mcp.executor.sh/mcp`, OAuth, scopes `mcp` and `offline_access`). Amp keeps and refreshes the grant and calls Executor for the thread, so the token never reaches the orb. Whether that grant covers all apps, which deploying needs, is unchecked.
- **Amp access tokens can't push to plugin repos,** per Amp's docs, while every orb has the Amp CLI and its Git credential helper; a push to the plugins repo from an orb authenticated. His Executor Amp app was a placeholder with one `actor` tool and no linked account.

### D12. The mode instructions list every one of the mode's own code-mode tools: read, edit and create file in full, the rest as one short line

Keep Pi’s inline signatures and name the tools that do not fit. Pi at `8d3d0b4` defaults to zero inline budget. We keep the chosen 3,000. The owner: *"Does pi do this? If not, don't."*, then, on Pi's budget and labels: *"lets emulate this."* Each line is the tool's signature plus one sentence: the key rule from D10.

**All four modes count short lines at Opus’s rate.** Only cut #4 shipped in 03c5ac6, plugin `1b53a4b`. Round each line up at 2.5 characters per token. All 22 fit at 2,448 of 3,000 estimated tokens. Pi’s divisor of four left too much room for growth.

**Read, edit and create file are listed in full, outside the budget.** The owner: *"Proceed"* (Space, 2026-12-12), to: *"The recommendation is that read, edit and create file get Amp's full instructions here instead of a short line, the way Pi treats its core tools. That costs about 850 extra tokens, and the model then never has to look those three up."* `ws_read`, `ws_edit` and `ws_create_file` appear with Amp's full description and every input with its description. This copies Pi, which keeps full declarations for the `read`, `edit` and `write` tools its `only` mode hides, and, as in Pi, they don't count toward the 3,000-token budget. Every other own tool keeps its short line within the budget, `ws_shell` included, because the declared `shell_command` already carries Amp's shell guidance.

| Measured section | Opus tokens |
| --- | --- |
| Three full declarations outside the budget | 1,599 |
| 22 short lines including heading | 2,454 |
| Sum of sections | 4,053 |

Under S2, D12 pays for this increase. Details are in the [TDD's D5](TDD.md).

- **What's listed:** every code-mode tool the mode adds, including `ws_wait_threads`, `ws_agent` and `decide`. The owner: *"Proceed will the 29"*, then *"yes"* when asked whether to list all 29 at about 1,750 tokens instead of the shell tool alone. That was 29 tools when decided and is 25 including `decide` in the rewrite, after removing `ws_mac_sidecar`, `ws_manage_amp` and `ws_swap_orb` and leaving out `ws_shell_status` and `ws_shell_kill` (D4).
- **What isn't:** other plugins' tools, Amp's own `amp` functions, and Executor and MCP tools. They stay search-only, outside the budget (D3).
- **Finding the rest:** the instructions say how: `tool_search(query)` and `tool_describe("module.function")` inside `code_exec`, Amp's equivalents of Pi's `searchTools` and `describeTool`. `tool_describe` is Amp's own built-in; the plugin adds nothing there.
- **Cost:** about 1,750 tokens for 29 lines, so somewhat less for 24; re-measure in TDD. Lines cost 38–62 tokens each; the largest are `ws_agent` at 82, `ws_wait_threads` at 144 and `decide` at 187. The list replaces the bare name list in today's mode instructions. Under S2, D12 is the decision that pays for this increase in the starting context.
- **Where it goes:** at the end of the mode instructions after the skills list, like Pi’s system prompt section at `8d3d0b4`. Amp controls the code-mode tool descriptions and module summary.

### Alternatives and motivation (2)

**Only the shell tool.** The owner chose it first (*"only add the shell tools"*), on the 20-thread test where the shell appeared in 14 of 20 threads and no other tool in more than 2. Replaced the same day by the full list.

**Amp's full descriptions for every tool.** `amp tools show` descriptions are much longer, for example `shell_command` 396 tokens, `edit_file` 473, `web_search` 434 and `read_web_page` 708; with those only 6–8 tools fit in 3,000. Only read, edit and create file get them, outside the budget, as Pi does for its core tools.

### Evidence

- **What Pi lists.** Pi's code-mode description lists tools as TypeScript declarations with each tool's prompt guidelines, within `codemode.inlineBudget` (3,000 tokens). In `only` mode those declarations replace the hidden tools' own, and tools that don't fit are found with `searchTools()` and `describeTool()`. By default it lists every callable tool that isn't `deferred`: `read`, `bash`, `edit` and `write` plus extension tools. MCP tools are deferred and never listed. Each tool costs its section's length ÷ 4. Tools without a namespace form one group and each namespace another; each round every group adds its cheapest remaining tool, and a group whose next tool doesn't fit drops out, so every namespace gets a tool before any is complete. `selectCatalog` charges only each tool's own section: the intro, the globals, "Nested tools:" and the `## <namespace> (tools not listed)` headings sit outside the budget.
- **Amp's code-mode description lists only module names,** so the mode adds the equivalent.
- **Signatures carry guidance.** A signature is a tool's parameter names and types from its input schema. Each parameter's schema description shows as a JSDoc comment in `tool_describe`; `decide` shows this today. `tool_search` shows only the first sentence and a compact signature.
- **What search and describe return (tested).** For a `ws_*` wrapper, the plugin's own one-line description and signature; for `ws_shell` that is one sentence, against about 396 tokens of Amp guidance for `shell_command`. For Amp's own `amp.*` functions, such as `find_thread`, `tool_describe` returns Amp's full description. Wrappers get Amp's guidance on demand only once D10 builds their descriptions from `amp tools show`.
- **Modules.** `code_exec` exposes `amp`, `plugins` (every plugin's code-mode tools in one module), `executor`, and each connected MCP server by name. `registerTool` has no namespace field, so the mode's own tools can't be grouped apart from other plugins'; the `ws_` prefix tells them apart.
- **Usage in the owner's threads:** top-level calls in his 53 most recent non-test threads, mostly Space worker threads. Inside `code_exec` the most common calls were `ws_read` (49), `ws_shell` (25) and `decide` (21), mostly from tests.

| Tool | Calls |
| --- | --- |
| `shell_command` | 4,891 |
| `set_thread_status` | 1,728 |
| `send_thread_message` | 807 |
| `artifact` | 495 |
| `view_media` | 424 |
| `create_file` | 204 |
| `edit_file` | 181 |
| `create_thread` | 164 |
| `skill` | 119 |
| `read_web_page` | 94 |
| `web_search` | 74 |

- **Usage test: 20 fresh** **`codemode-only`** **threads on everyday tasks** (2026-12-10). Seven never used `code_exec`. Six ran ordinary commands through the declared `shell_command` despite the instructions. Nobody used `decide` or `ws_web_search`: the triage task was answered without tools, and the research task used `ws_read_web_page`. The chart task drew an SVG with the shell instead of an artifact. The thread tools went untested, because test threads can't create threads.

| Tool | Threads | Calls |
| --- | --- | --- |
| Shell: `ws_shell` / declared `shell_command` | 8 / 6 | 9 / 12 |
| `ws_create_file` | 2 | 3 |
| `ws_read_web_page` | 2 | 2 |
| `ws_view_media` | 2 | 3 |
| `tool_describe` / `tool_search` | 2 / 1 | 3 / 1 |
| `ws_edit` | 1 | 4 |
| `ws_artifact` | 1 | 5 |
| `ws_read`, `ws_skill`, `ws_set_thread_status`, `ws_send_thread_message`, `amp.find_thread`, `read_thread`, `Task`, `shell_command_kill` | 1 each | 1–2 |

### D13. No thread-scoped store between scripts

The owner: *"agreed"*. The rewrite leaves out a `store`/`load` pair and keeps request #3. Amp has no equivalent and neither does a default Amp thread, so this is not a parity gap.

### Alternatives and motivation (1)

**Pi's** **`store(key, value)`** **and** **`load(key)`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*.\*\* They keep small JSON values, such as IDs, cursors or summaries, from one codemode call to the next, so a script picks up where an earlier one stopped without printing that state into the model's context, and without the model copying it back in. Writes are kept only when the script succeeds, and are saved as session entries, so they survive a resume and follow branches. Limits: 256 KB per value, 1 MB in total. A plugin store could only be a file, which can't follow forks, and a plugin tool can't tell whether the script that called it later failed.

## Every tool and what the mode does with it

"Runs on" is where the tool executes: Amp's servers, the thread's machine (the orb or runner), or both halves.

| Tool | What it does | Runs on | In the mode |
| --- | --- | --- | --- |
| `code_exec` | Runs a short JavaScript script that can call other tools and return only what it prints | Amp | Declared (D1) |
| `tool_search` | Finds the tools a script can call and shows their signatures | Amp | Declared (D1) |
| `Task` | Starts a subagent for a piece of work, in the foreground or background, and returns its answer | Amp servers | Declared (D3) |
| `read_thread` | Reads another Amp thread and answers a question about it | Amp servers | Declared (D3) |
| `shell_command`, `shell_command_status`, `shell_command_kill` | Run a shell command; check on or stop one still running in the background | Thread's machine | Declared (D3). Finished commands also run through `ws_shell`. No status or kill wrappers (D4) |
| `mac_sidecar` | Starts, stops and syncs the thread's cloud Mac | Both | Declared (D3); no wrapper, since a plugin reaches only the orb half |
| `manage_amp` | Changes Amp settings, secrets, projects and orbs, including orb swap (topic `orbs`, operation `swap`), which moves the thread to another orb of another size or provider | Both; orb swap itself runs on Amp servers | Declared (D3); no wrapper, since a plugin reaches only the orb half. No separate `swap_orb` |
| Read, edit and create file | Read and change files in the workspace | Thread's machine | Code-mode wrappers |
| `web_search`, `read_web_page` | Search the web; read a page as text | Thread's machine | Code-mode wrappers |
| `view_media` | Looks at an image, PDF, audio file or video and describes it or answers a question about it | Amp servers | Code-mode wrapper |
| `painter` | Generates or edits images, such as icons, illustrations and logos, from a text prompt and optional reference images | Amp servers | Code-mode wrapper |
| `skill` | Loads an Amp skill's instructions into the thread | Thread's machine | Code-mode wrapper `ws_skill` |
| `send_thread_message`, `create_thread`, `set_thread_status` | Message another thread; start a new thread; set this thread's status line | Amp servers | Code-mode wrappers |
| `artifact` | Creates, reads and updates the documents and visuals attached to a thread | Amp servers | Code-mode wrapper |
| Mac shell, read file, write file, download | Run commands and move files on the cloud Mac | Thread's machine | Code-mode wrappers |
| `app_store_connect`, `app_store_connect_subscriptions` | Manage the user's iOS apps, builds and TestFlight; subscribe the thread to App Store Connect events | Amp servers | Code-mode wrappers |
| `load_prompt` | Loads a saved prompt | Amp servers | Code-mode wrapper |
| `subagent_stop` | Stops a background `Task` | Not checked | Code-mode wrapper `ws_subagent_stop` (D4) |
| `wait_for_threads` | Waits until other threads finish or need input | Not checked | Left out; `ws_wait_threads` does the same (D7) |
| `ask_user_choice` | Shows the user a multiple-choice dialog | Not checked | Left out (D5) |
| `ws_agent` | Runs one-shot helpers in child threads and gives their final answers to the script | Plugin | Added by the plugin (D7) |
| `decide` | Asks a decision model typed questions and returns calibrated answers | Plugin | Added by the plugin (D8) |

## Behavior decisions

How the mode handles each area (P2). The owner decided every row except Permissions, which a review closed as not applicable (2026-12-10).

| Area | Current mode | What we'll do |
| --- | --- | --- |
| System prompt | Amp's base prompt plus the mode instructions | Keep the base prompt (D6). The owner: *"Apply"*, for the rewrite: move per-tool details (the `ws_wait_threads` and `ws_agent` signatures, the `decide` note) into each tool's own description, where `tool_describe` shows them on demand. Keep only what decides which tool to pick: code mode for everything, `Task` for stoppable subagents, and the declared shell for background commands. Pi's guidance is always loaded too, in its code-mode tool description. The instructions are short: code-mode usage, the delegation rules, the background shell, signatures (D12), and the skills block (D11) |
| AGENTS.md | Delivered as in default Amp; a `Task` subagent also receives the global AGENTS.md | No change. Check that guidance files still reach the model in every variant. The owner: *"agreed"* |
| Skills list | None. Tested on 2026-12-10 with a five-skill Executor list in the owner's Global AGENTS.md: `native-only-full` and default threads loaded the right skill on their own and by `skill:<name>`. The list costs about 500 provider tokens per thread (Amp shows 302). Default threads then list Executor skills twice, because their `skill` tool already lists them. `Task` subagents don't receive it | The list in the mode instructions (D11); Global AGENTS.md keeps only the `/skill:`/`/askill:` lines once the rewrite ships. The owner: *"Apply"* |
| Subagents (`Task`) | Native prompt and the full official skill list, whatever the mode | Accept, because Amp can't filter them (request #15). The owner: *"accepted"* |
| `ws_agent` helpers | Normal thread prompt, all tools, the main agent's skills | The same setup as a `codemode-only` thread, and a script can stop a helper (D7) |
| Compaction | Automatic only, at 375k tokens, set by the plugin | Accept automatic compaction and track a manual trigger (request #25). The owner: *"accepted"*. Astra and Sol compact at **272,000**, Opus and Fable at **400,000** (D2). The owner: *"Use 272 for the gpt models and 400 for the claude models"* (2026-12-12), replacing *"please just have it compact at 400k."* for all four, 383,616, 255,616, 240k, the per-model default from *"use their window for all the models we listed."*, *"keep 372k for all"* and *"use 372k for compaction"*. Tested 2026-12-12: Amp caps GPT input at 272,000, and at a 400,000 threshold a GPT thread failed with `CONTEXT_LIMIT_REACHED` at about 307k without compacting. The cap went to Amp as request #33. The current mode stays at 375k until the rewrite |
| Transcript and Changes view | Wrapper calls appear only inside the `code_exec` row | Accept until request #2. The owner: *"agreed"* |
| Hooks | A wrapper call fires extra events | Accept the extra wrapper events, and verify (S6). The owner: *"im ok with extra wrapper events"* |
| Permissions | Unknown whether `amp permissions` rules apply to wrapper calls (request #10) | Not applicable: no permission rules are set anywhere checkable. Reopen only if he adds rules |
| Model selection | One fixed model; the Space Thread Model is overridden without warning | One variant per model (D2) |
| Questions to the user | No `ask_user_choice` | Questions go to the thread as messages (D5) |
| Thread status, artifacts, App Store Connect | Through wrappers | No change: deferred wrappers (D4) |

### Evidence

- **Subagents.** The subagent lists the 18 official skills and no Executor skills, and doesn't get the mode instructions or a skill the parent loaded. It can still read an Executor skill with `executor.skills` in its own `code_exec`; its `skill` tool can't load one. The owner's Global AGENTS.md setting doesn't reach it either (tested; Amp's docs say the same). Only the orb's own `~/.config/amp/AGENTS.md` file reached it.
- **Compaction.** Neither the user, the agent nor a plugin can trigger it manually; a plugin can only set the automatic threshold (`compactionThresholdTokens`). Wrapper calls aren't tracked, and it's unknown whether skills loaded through `ws_skill` survive compaction. Pi has `/compact [instructions]` plus triggers from extensions and RPC.
  - At the owner's request, the current mode sets automatic compaction at 375k (2026-12-03). It shipped and the plugin reloaded without errors, and a separate probe with a low threshold confirmed Amp honors a threshold set by a plugin.
  - Six fresh threads (2026-12-04 and 2026-12-09) each compacted exactly once, after the provider-reported input reached 362k–371k tokens, just before the next request would cross 375k. None reached Opus 5.5's default of about 440k. The first run compacted at 366,902 and dropped to 25,270.
  - Amp's server-side thread runner decides; the thread showed "compacting", and neither the model nor the plugin takes part. It counts the provider's real tokens. This is an inference from the data: compaction lined up with the provider count in all six threads, while the displayed count at that moment read 153k–238k.
  - The display is lower because `amp threads context` and `analyze_thread_context` show the same estimate, which appears to assume about 3.6 characters per token. The model's tokenizer counted 1.56–1.71× more for word filler and 2.4× more for hex filler, and `code_exec` and declared-shell output were undercounted the same way (request #28). The provider's input limit was not changed.
- **Hooks (tested).** A wrapper call fires `tool.call` and `tool.result` for the wrapper (`ws_shell`). A wrapper for a machine-side tool fires a second pair for the inner tool (`shell_command`), with its own id. A native call fires one pair. Wrappers for server-side tools fire only the wrapper's pair, while the native call fires none. `code_exec` and `amp.*` calls fire nothing. No event carries a parent id.
- **Permissions.** `amp permissions list` is empty in the orb. Rules live in each machine's local CLI settings; his Mac couldn't be checked.

## Parity

The input for S1.

| Native Amp behavior | In this mode |
| --- | --- |
| Every built-in tool | Matched: declared (D3) or wrapped (D4) |
| `Task`, `read_thread`, `wait_for_threads` | Matched (D7) |
| Stopping a background `Task` | Matched through deferred `ws_subagent_stop` (D4) |
| Manual compaction | Same as default Amp: neither has a manual trigger (request #25) |
| Background shell, Mac start and stop, settings | Matched: declared (D3) |
| A subagent using the parent's Mac | Matched. A `Task` subagent runs commands and reads and writes files on the Mac its parent started, the same as in default mode. In both modes it can't start, stop or check the Mac, and it reaches the Mac through the plugin's Mac functions, which load in every thread (proof row M7, 2026-12-11) |
| `ask_user_choice` | Accepted gap (D5) |
| Skill list | Replaced by the allowlist (D11) |
| Per-tool guidance | Kept through D10 and D12 |
| Wrapper calls in the transcript, Changes view and compaction | Gap; needs Amp (request #2) |
| Sequential tool calls | Slower through wrappers; batched calls are faster |

## Scope

- **In scope:** the plugin and its mode variants. The rewritten plugin gets a README like amprpi's (a TDD recommendation; the owner didn't ask for it). The README also states the type-check rule (D10).
- **Out of scope:** other plugins in the repo; Amp-side changes, which go to the Amp requests batch; sending those requests before the end of the project, when they all go together (rule 4). This replaces the earlier scope line "sending feature requests (only when the owner asks)". A CI token with workflows permission (for the Generate items workflow) also stays outside the TDD (the owner: *"Agreed"*).
- **Deleting the current plugin is approved** as the first build step after the TDD is finished: all of `codemode-only/` goes, and the rewrite starts from an empty folder under `plugins/amp/` in the source repository. The owner: *"delete the old code of the plugin after we finish the tdd. All of it to start from scratch."* This replaces the earlier line "Not approved by this document: deleting the current plugin, or starting the rewrite." Timing: *"Delete the old plugin code before going to the next amprpi phase after tdd."* (Space, 2026-12-12). amprpi's subagents keep working meanwhile, because deleting the source doesn't unpublish the copy already loaded; the rewrite's first publish replaces it, and nothing is published until the rewrite's tests pass.
- **Done: the old plugin was deleted on 2026-12-12, before the build** (shipped under rule 5). The owner: *"please delte the old code no"*, *"Nothing can read that code."* and *"the agents should in no way be able to look up the old code"* (Space, 2026-12-12); he didn't mind the published copy staying loaded meanwhile. Plugins repo commit `da0b8c1` removes `codemode-only/`, and every copy in the TDD thread's orb (clones, Amp's plugin cache, scratch files) was deleted. This PRD thread's orb also deleted its own plugins clone, its cached copies of the plugin and the thread exports that quoted its code. Known gaps:
- **Done: the rewrite's first publish is live (2026-12-12, shipped under rule 5).** Plugins repo `2e4b6dd`, published from the source repository `f9b8f28` (slices `9b2859a`, `0d3985b`, `64aae55`, `5467987` → `f9b8f28`). The four modes `codemode-only-opus`, `-fable`, `-astra` and `-sol` load. The publish used a depth-1 checkout, so the old code in the plugins repo's history never reached disk. The e2e proof is recorded under **Success**.
  - **Closed by the first publish:** until then there were no `plugins.ws_*` tools, so amprpi's subagents couldn't read, edit or run commands through them and the build used default-mode tools. The rewrite's first publish brought them back.
  - **The plugins repo's Git history still holds the old code.** Amp refuses force pushes ("force push denied by policy"), so removing it needs Amp; builders never clone that repo.
  - **The 6 schemas with no CLI source** (painter, view\_media, set\_thread\_status, subagent\_stop, load\_prompt, Read) now come from agents describing their own tool definitions, not from the old file (D10).

## Rules

The owner set every rule; each decision is checked against them.

1. **Stay Amp-native.** *"With everything we do in this plugin, we want to stay as AMP native as possible."*
2. **Feature parity first.** *"I want feature parity with native Amp. I'm not trying to lose features from native Amp. I just want it to be as much behind code mode as possible, as long as it makes sense."* When parity and a smaller starting context conflict, parity wins.
3. **Check Pi first.** Before implementing any new code-mode behavior, check how Pi does it, and write down what we copy and what we change.
4. **Keep this document and the Amp requests current, and send them only at the end.** *"We should always maintain the PRD and the feature requests to amp as we go along."* Every round that changes, tests or decides something updates the affected decision, the decision log and the Amp requests batch in that same round. *"We will report all of the things at once, at the very end."* Every request and bug goes to Amp together then, and nothing goes out before. One exception so far: request #33 went on 2026-12-12 because the owner asked (*"lets do this request now"*).
5. **Ship the current plugin freely, and record everything here.** *"please just auto ship everything to test it end to end and to always then document in the PRD because we will end up rewriting the entire plugin by deleting the code and then based on the PRD and TDD rewriting it from scratch."* Changes to the current plugin ship without asking, so they can be tested end to end on the published plugin. Every shipped change and its result goes into this PRD in the same round, as evidence and, where it settles something, as a decision for the rewrite. Nothing learned from the current code may live only in that code. Threads working on the current plugin are not told about the rewrite. The owner: *"don't tell this to the agent thread that is right now writing and testing the plugin"*.
6. **Write every addition the amprpi way.** *"Please always write any new additions to the PRD according to guidance in /skill:amprpi"*. Each decision says what we'll do under a header that states it, with alternatives under it, short prose next to the smallest view that makes the point, and plain words before code names. Existing sections change only when the owner asks. He asked for this whole document to be rewritten this way, with a review that no meaning was lost: *"Yes, but then run a new thread to revise the old and new version to check that there was no meaning lost"* (Space, 2026-12-11).

## Deferred to TDD

The [technical design](TDD.md) covers each item below.

- How the wrappers are generated from Amp at load time, and the fallback when the CLI is missing (D10).
- The format and budget of the short tool lines (D12).
- How the shared definition produces the four variants from the keys and labels in D2, and where the "latest model" values live.
- How the allowlist is stored and rendered (D11), and moving the plugin source into the source repository' `plugins/amp/` so the existing publish carries the list.
- A repeatable measurement script for S2 and a fixed end-to-end script for S3–S7.