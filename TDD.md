# TDD: codemode-only rewrite

> **Snapshot of a living design.** This is a point-in-time copy of the codemode-only technical design, which keeps changing in the owner's private workspace. Decision numbers (D1, D2, ...) match the references in `index.ts` and the tests; "PRD" means [PRD.md](PRD.md). Links to private documents and threads were removed, "the owner" stands for the plugin's author, and paths such as `plugins/amp/`, `global-skills/` and `scripts/` refer to the private source repository.


One plugin registers four `codemode-only` modes, one per model, from a single agent setup. Everything the mode needs at load, the wrapper schemas and the skills list, is a file in the plugin folder, so loading reads two files and calls nothing.

This turns the [PRD](PRD.md) into a build plan. D1–D6 cover how the parts work together; D7–D10 cover the code and its tests. PRD decisions are cited as "PRD D10". Every point still open is listed under **Open questions** at the end, with the section it sits in.

## System Design

The model sees seven declared tools plus code mode. Everything else is a function a script calls. Only the model and its compaction threshold change between the four modes.

```mermaid
flowchart LR
  subgraph T["codemode-only thread (Opus, Fable, Astra or Sol)"]
    M[Model]
  end
  M -->|declared| D["Task, read_thread, mac_sidecar,<br/>manage_amp, shell_command (+ status, kill)"]
  M -->|declared| C[code_exec + tool_search]
  C -->|plugins.*| W["21 ws_* wrappers"]
  C -->|plugins.*| H["ws_agent, ws_agent_stop,<br/>ws_wait_threads, decide"]
  C -->|amp.*, executor.*, MCP| N[Amp functions, Executor, other plugins]
  W -->|ctx.tools.call| B[Amp built-in tools]
  H -->|caller's own agent| K[Helper threads]
  L[Plugin load] -->|reads| F["native-schemas.json, skills.json"]
  L -->|builds once| I[Mode instructions]
```

### D1. One agent setup becomes four modes; only the model and its compaction threshold differ

A four-row table in `index.ts` holds each variant's key, family, model and compaction threshold. The plugin builds the shared setup once and registers one mode per row. Changing a family's latest model is a one-line edit to that row.

```ts
// @amp-agent-mode {"key":"codemode-only-opus","label":"codemode-only · Opus"}
// @amp-agent-mode {"key":"codemode-only-fable","label":"codemode-only · Fable"}
// @amp-agent-mode {"key":"codemode-only-astra","label":"codemode-only · Astra"}
// @amp-agent-mode {"key":"codemode-only-sol","label":"codemode-only · Sol"}

export const VARIANTS = [
  { key: 'codemode-only-opus',  family: 'Opus',  model: 'anthropic/claude-opus-5-5', compactAt: 400_000 },
  { key: 'codemode-only-fable', family: 'Fable', model: 'anthropic/claude-fable-5-2', compactAt: 400_000 },
  { key: 'codemode-only-astra', family: 'Astra', model: 'openai/gpt-6.3-astra',      compactAt: 272_000 },
  { key: 'codemode-only-sol',   family: 'Sol',   model: 'openai/gpt-6.2-sol',        compactAt: 272_000 },
] as const

for (const v of VARIANTS) {
  const agent = amp.createAgent({ ...SHARED, model: v.model, compactionThresholdTokens: v.compactAt,
    display: { label: `codemode-only · ${v.family}`, color: '#4d7c0f' } })
  amp.registerAgentMode({ key: v.key, agent: agent.definition,
    description: `${MODE_DESCRIPTION} Runs ${v.model}.` })
}
```

- **Every key names its model family.** The owner: *"'codemode-only' name this with opus please."*
- **The old key goes away at the switch, with no transition mode.** The owner: *"Don't keep the old version, you can always just review what the old threads did if we need to check what work they have done"*. Every unarchived thread in today's mode is a test: 18 labelled "Codemode Only" and 13 "Native Only Full", all e2e runs, probes or amprpi checks from 2026-12-10 to 2026-12-12 (`amp threads export`, checked 2026-12-12). None holds work to continue.
- **Old threads may keep working anyway.** Each thread stores its own copy of the agent definition (model, tools, instructions, label) in its metadata, not only the mode key. Whether Amp still runs such a thread after its key disappears isn't checked: all of them are tests. The owner, on checking it in the e2e run: *"No"*.
- **Labels name the family, and the description names the exact model.** Amp needs a static `// @amp-agent-mode` comment per mode with its key and label, so a label that held the version would turn each model bump into three edits. Labels stay under Amp's 24-character limit.
- **The shared setup** (`SHARED`) holds the instructions (D5), the declared tools and no `reasoningEffort`, so each model runs at its default effort.
- **The declared tools, exactly:** `code_exec`, `tool_search`, `Task`, `read_thread`, `mac_sidecar`, `manage_amp`, `shell_command`, `shell_command_status` and `shell_command_kill` (PRD D3), as `tools: { include: [...] }`. Everything else, including `ask_user_choice` and `wait_for_threads`, stays out. The owner: *"Proceed"*.

### Alternatives and motivation (4)

The owner answered *"No"* to the first two and to a temporary fifth mode.

**The version in the label.** `codemode-only · Opus 5.5` is exactly 24 characters and shows the precise model, but a model bump then edits the row, the comment and the label, and the next longer version name won't fit.

**The Opus variant keeps the bare key,** `codemode-only`. Old threads keep working with no extra mode, but the key doesn't say Opus, which the owner rejected.

**Keep** **`codemode-only`** **as a fifth, temporary mode** with the Opus setup. It protects old threads, but all of them are tests.

**Four agent directories** (`agents/<name>/agent.ts` plus `instructions.md`, Amp's declarative agents). Each directory carries its own copy of the instructions, so the four can drift, and the catalog and skills list can't be built in code. Untested.

### D2. Opus and Fable compact at 400,000; Astra and Sol at 272,000, Amp's GPT input cap

Opus and Fable set `compactionThresholdTokens: 400_000`, and Astra and Sol `272_000`. The owner: *"Use 272 for the gpt models and 400 for the claude models"*, after the test below showed Amp stops GPT input at 272,000. It replaces his *"please just have it compact at 400k."* for all four. This replaces 383,616 (Pi's rule on a 400k window) and his earlier *"keep all models at 400k please"*, which set the window. His connection uses a ChatGPT subscription, which pays no long-context price above 272k ([Thibault Sottiaux, 2026-10-11](https://x.com/thsottiaux/status/2109430894604026039); [ChatGPT rate card](https://help.openai.com/en/articles/20001106-codex-rate-card)).

| Variant | Model | Input Amp accepts | Compacts at |
| --- | --- | --- | --- |
| Opus | `anthropic/claude-opus-5-5` | 1,000,000 | 400,000 |
| Fable | `anthropic/claude-fable-5-2` | 1,000,000 | 400,000 |
| Astra | `openai/gpt-6.3-astra` | 272,000 (tested; Amp's options report 400,000) | 272,000 |
| Sol | `openai/gpt-6.2-sol` | 272,000 (reported in usage) | 272,000 |

- **Tested 2026-12-12: Amp caps GPT input at 272,000, so 400k can't work on Astra or Sol.** The owner asked to test it now (*"test now e2e"*). A throwaway plugin agent on `openai/gpt-6.3-astra` with `compactionThresholdTokens: 400_000` was fed filler text. Every reply's usage in `amp threads export` reports `maxInputTokens: 272000`, for Sol too. Requests went through at 238,869 and 273,084 input tokens; the next one, at about 307k, failed with *"CONTEXT\_LIMIT\_REACHED: Context limit reached"* and the thread stopped in error, without compacting.
- **272,000 is safe.** The same test at `compactionThresholdTokens: 272_000` compacted between 204,671 and the next request (about 239k), dropped to 76,261, and went on through four more turns with no error.
- **The threshold lives in each** **`VARIANTS`** **row**, not in `SHARED`, since it now differs by family.
- **The cap went to the Amp team as** **request #33** on 2026-12-12, sent early at his request: *"lets do this request now"*. If Amp raises it, Astra and Sol can move up.
- **GPT-6.3 Astra fits the design.** Amp reports the same window, output limit, efforts, vision and tool support as GPT-6.2 Astra.

### Alternatives and motivation (3)

**383,616, Pi's rule on a 400k window** (400,000 − 16,384). Leaves Pi's reserve for the reply. Replaced by his choice of a round 400k.

**255,616, Pi's rule on the 272k price line.** What Pi's `openai` provider does by default; not needed on a subscription.

**Pi's rule per model** (983,616 for Claude). Puts Claude near 1M, which he ruled out.

### D3. Wrappers pass every input through, and Amp validates it; the saved schemas only document

Every wrapper's schema sets `additionalProperties: true`. The owner: *"sure."* Amp then hands the wrapper every input the script sends, the wrapper forwards it unchanged, and the real tool checks it. An out-of-date saved schema can no longer drop an input. It can only leave a new input undocumented.

```ts
// index.ts
const passThrough = (saved: Schema) => ({ ...saved, additionalProperties: true })
amp.registerTool({ name: w.name, description: describe(w),
  inputSchema: passThrough(NATIVE.tools[w.target].inputSchema),
  execute: async (input, ctx) => json(await ctx.tools.call(w.target, input)) })
```

**Tested 2026-12-12** with throwaway plugin tools, each called with `{ a: "x", b: 2, c: { d: true } }`:

| Wrapper schema | Inputs the tool received |
| --- | --- |
| `properties: { a }` (today's style) | `{ a }`: `b` and `c` dropped |
| `type: "object"`, no properties | all three |
| `properties: {}, additionalProperties: true` | all three |
| `properties: { a }, additionalProperties: true` | all three |

Forwarded to real server-side tools, Amp did the checking:

| Call through a pass-through wrapper | Result |
| --- | --- |
| `artifact` read with `artifact_id`, `start_line`, `end_line` | Worked; every input arrived |
| `artifact` with `action: "nope"` | Rejected by Amp: *"Invalid discriminator value. Expected 'list' \| 'read' \| 'delete' \| 'share' \| 'copy' \| 'publish'"* |
| `view_media` with `path: 5` | Rejected by Amp: *"path is required"* |
| `artifact`, `view_media`, `Read` with an unknown extra input | Worked; the extra input was ignored |

**Where the documentation comes from, refreshed daily without a model copying anything:**

| Tools | Source | Exact? |
| --- | --- | --- |
| 10 machine-side (shell, edit, create file, web search, read web page, skill, 4 Mac tools) | `amp tools show <t> --json` | Yes: description and schema |
| 5 server-side (`artifact`, `create_thread`, `send_thread_message`, both App Store Connect) | `tool_describe("amp.<t>")` in `code_exec`, in a default-mode thread | Yes: Amp's full description and signature, as text |
| 6 server-side (`painter`, `view_media`, `set_thread_status`, `subagent_stop`, `load_prompt`, `Read`) | None found; kept as saved | Inputs work regardless; their documentation can lag |

```text
Executor schedule, 00:01 local time: a fresh default-mode orb thread in the source repository
  message: /skill:maintain-amp-plugins; the skill holds every instruction
    codemode-only/refresh-native-schemas
      amp tools show --json for the 10 machine-side tools          exact
      code_exec: tool_describe("amp.<t>") for the 5 mirrored tools  exact, no copying by the model
    codemode-only's tests and tsc --strict type check                schema equality, drift, types
    scripts/typecheck-amp-plugins                                    every plugins/amp/*/index.ts, tsc --strict;
                                                                     fix failures, tell each plugin's owner thread
    if anything changed and the tests pass: commit, push, scripts/publish-amp-plugins
    if a test fails: publish nothing, notify the owner with the difference
```

- **How it runs: a scheduled run in the Executor Amp app** starts a fresh default-mode orb thread in the source repository each day, and that thread follows one skill. Every run starts a new thread; none is reused. The owner: *"keep. start a new amp thread every time."* the owner: *"would prefer it to live in executor."*, then approved it, at *"00:01 please"*. The app already has this: `amp.scheduledRuns.create({ name, cron, timeZone, thread: { message, project, agentMode } })` stores a run, and the app's own Executor schedule calls `amp.dispatchScheduledRuns` every minute to start the threads that came due. The run exists in the new Executor Amp app, paused until the build.

```text
amp.scheduledRuns.create({
  name: "maintain-amp-plugins",
  cron: "1 0 * * *", timeZone: "<owner's time zone>",              # 00:01 in the owner's time zone
  thread: { project: "<project-id>",   # Amp project the source repository
            message: "/skill:maintain-amp-plugins" } })   # agentMode omitted: default mode
```

- **The message only names the skill.** The owner: *"that skill should be in the repo and a non model invocable one. the executor launched amp thread prompt should then mention it by name to launch it. all instructions should be in the skill. prompt only references it with /skill:<name>."*
- **The nightly run refreshes only the schemas.** The skills list updates when a skill is added, not nightly (D6).
- **The thread follows a skill,** **`maintain-amp-plugins`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*, covering every Amp plugin in the source repository.\*\* the owner: *"would it need to launch an agent? if yes, lets package it in a skill. writing according to /skill:writing-for-agents."* and *"This skill essentially covers everything that AMP plugins currently needs, right? If so, please just rename it also that it's just about AMP plugins."* It lives in `global-skills/maintain-amp-plugins/`, marked `disable-model-invocation`, so it stays out of the mode's skills list and loads only by name. It covers:
  - **The nightly run:** the steps above, for every plugin under `plugins/amp/` that has a nightly script; today only codemode-only does. It runs only codemode-only's tests before publishing, because a schema refresh changes only codemode-only's saved schemas and never renames a wrapper amprpi's subagents call. The owner: *"great proceed"*. amprpi needs nothing nightly: sync regenerates its data files, and its tests run when it changes.
  - **Changing a plugin by hand:** edit under `plugins/amp/<name>/`, run its tests, commit, push, publish; never edit the plugins repo copy.
  - **Failure:** what to check when a test fails, and how to tell the owner.
- **Written during the build, by writing-for-agents** (`/skill:writing-for-agents`), once `refresh-native-schemas` exists. Each plugin's README says what the plugin is and how it works; the skill says only what an agent runs and when.
- **Why a thread and not the Executor job itself:** an Executor schedule can't run the Amp CLI or `tool_describe`, which the refresh needs, or push and publish. It can start the thread that does.
- **Setup, during the build** once the skill exists: test the paused run once with `amp.scheduledRuns.runNow({ name: "maintain-amp-plugins" })`, then turn it on with `amp.scheduledRuns.setEnabled({ name: "maintain-amp-plugins", enabled: true })`. The project is Amp's project ID: Amp answers 404 "Project not found" for the GitHub name `the private source repository`. The dispatch checks every minute, so the thread starts at 00:01.
- **The Executor Amp app is about to be rewritten from scratch through amprpi.** This daily refresh is a requirement of the new app: scheduled runs that start an Amp thread on a cron in a time zone, plus run-now. If the new app isn't ready when the plugin ships, the refresh is set up in it once it is.
- **Inputs are right for all 21, always.** That no longer depends on the refresh.
- **Documentation is exact and automatic for 15 of 21.** For the other 6, a new Amp input still works when a script passes it; the model just doesn't see it in `tool_describe` until someone updates the saved schema. The e2e run's calls with optional inputs (S3) catch that.
- **Routes that failed, tested 2026-12-12:**
  - The Amp CLI binary holds none of the 6 descriptions (searched 158 MB for each one's first sentence).
  - `amp threads export` holds no tool definitions; `amp threads raw` returns 403.
  - `amp tools show` answers *"No such tool"* for `Read`, `painter` and the rest.
  - `tool_describe` knows only `amp.*` functions; the 6 aren't mirrored into `amp` in any mode, and a plugin calling `tool_describe` gets *"Unknown tool"*.
  - The plugin API can call tools but not list or describe them.
  - An agent copying its own tool definitions works for inputs but not word-for-word descriptions, and needs a model in the loop.
- **The full fix is Amp's:** `amp tools show` for server-side tools (request #9).
- **Cost:** one short default-mode run a day, about 60k–80k input tokens, mostly cached.
- **This changes PRD D10's schema-equality test.** It now checks that each wrapper's properties match the saved file and that `additionalProperties` is `true`.

### Alternatives and motivation (3)

**Exact schemas with no pass-through.** Today's plugin. A stale schema silently drops new inputs until the file is refreshed.

**An agent copies the server-side definitions each day.** Tested: the inputs matched the saved file for 6 tools. It needs the model to copy text and can't reproduce long descriptions exactly; `tool_describe` gives 5 of them exactly with no model involved.

**Read from the CLI at every load.** 0.8 s per tool on a 2-CPU orb, 6.3 s in parallel for 12, at every new orb.

### D4. Helpers run on the calling thread's own agent, and start, wait and stop are separate calls

`ws_agent` asks Amp for the calling thread's agent with `ctx.thread.agent()` and creates the helper from it. A helper started from the Sol variant runs Sol with the same tools, instructions and skills list (PRD D7), with no variant table lookup. The calls mirror `Task`: wait by default, `async` to get the ID at once, and a separate stop.

```ts
ws_agent({ prompt?: string; thread?: string; mode?: "wait" | "async"; timeout_seconds?: number })
  // no thread: start a helper. thread + prompt: continue it. thread alone: wait for its answer.
  // wait (default) -> { threadID, text }      async -> { threadID }
ws_agent_stop({ thread: string }) -> { threadID, state }
```

```text
ws_agent(input, ctx)
  if thread
    helper = amp.threads.get(thread); fail unless helper.parentThreadID() == ctx.thread.id
  else
    helper = (await ctx.thread.agent()).createThread({ parentThreadID: ctx.thread.id })
  if prompt: helper.appendUserMessage({ content: prompt })
  if mode == async: return { threadID }
  if helper is idle and no prompt was sent: return its last assistant message
  text = helper.waitForResponse({ timeoutMs })      # the script's abort cancels the helper's turn
  return { threadID, text }
```

- **Tested 2026-12-12 with a throwaway plugin agent on GPT-6.3 Astra.** `ctx.thread.agent()` returned that agent: kind `agent-definition`, its model, label, instructions and tools. Called from a `Task` subagent inside that thread, it returned the same agent and the parent's thread ID, so a helper started from a subagent runs the caller's variant. Its `definition` has no `compactionThresholdTokens`; whether a helper created from it keeps the variant's threshold is checked in the first build slice, and if not, `ws_agent` adds it from `VARIANTS`.
- **`waitForResponse`** **doesn't resolve on an idle thread.** It timed out after 15 s with *"Timed out waiting for agent response"*, so the idle branch above reads the last assistant message instead of waiting.
- **Waiting:** `ws_wait_threads` keeps today's contract and code (PRD D7): settled means idle, error, awaiting approval or a question for the owner; polls every 15 s, 300 s default, 600 s cap.
- **Decisions:** `decide` keeps today's code (PRD D8).
- **Pi check (rule 3).** Pi's code mode has no subagent or wait tool. A subagent tool is an ordinary nested call, and its text result reaches the script ([Pi](https://github.com/earendil-works/pi/tree/8d3d0b452c1f4fabe4bdd277df1a5dc616523fc2) [`8d3d0b4`](https://github.com/earendil-works/pi/tree/8d3d0b452c1f4fabe4bdd277df1a5dc616523fc2), `execute.ts:517-528`). `ws_agent` does the same.
- **The catalog grows to 25 own tools**, one more than PRD D12's 24, because PRD D7 asks for stop as a second tool.

### Alternatives and motivation (2)

**Three tools: start, result, stop.**

```ts
ws_agent_start({ prompt }) -> { threadID }
ws_agent_result({ thread, timeout_seconds? }) -> { threadID, text }
ws_agent_stop({ thread }) -> { threadID, state }
```

Clearer names, but one more catalog line, and a one-shot helper takes two calls where `Task` takes one.

**A fixed variant for helpers.** Helpers always run one model from `VARIANTS`. Simpler, but a helper in a Sol thread would run another model, which PRD D2 rules out.

### D5. The mode instructions are built once at load: tool choice, the skills list, then a budgeted catalog

The instructions have three parts, in this order. The tool list comes last, where Pi puts its `codemode` section; the owner: *"yes"*. The plugin builds them once; running threads keep theirs (request #24).

```text
You reach every workspace tool through code_exec. Import the functions below from "plugins", Amp's from
"amp", and MCP and Executor modules by name; inside code_exec, tool_search(query) and
tool_describe("module.function") find and describe the rest. Use code_exec to batch independent tool calls
(Promise.allSettled), chain them, or filter large output, instead of many separate calls. A failed call rejects.
Use the declared Task for a subagent you may need to stop, continue or run in the background. Use the
declared shell_command for commands that keep running, such as servers and watchers, and ws_shell for
commands that finish.

The following skills provide specialized instructions for specific tasks.
... the PRD D11 block, one line per skills.json entry

Functions in "plugins":
- ws_shell({ command: string; workdir?: string; timeout_ms?: number }): Runs a command and waits for it; ...
- ws_artifact({ action: "publish" | "read" | ...; access?: "thread" | ...; ... }): ...
  ... ws_read, ws_edit, ws_create_file in full; one short line for each other own tool, cheapest first, within 3,000 tokens
Tools scripts can call: <names that did not fit, if any>
```

- **The batching line is Pi's rule,** with `code_exec` for `codemode`. The owner: *"Apply"*. Pi's: *"Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls."* With `allSettled`, one failed call doesn't lose the others' results.
- **Three core wrappers get Pi's full declaration.** The owner: *"Proceed"* (Space, 2026-12-12). `ws_read`, `ws_edit` and `ws_create_file` are listed with Amp's whole description and every input with its description, as Pi lists the `read`, `edit` and `write` tools that `only` mode hides. As in Pi, they sit outside the 3,000-token budget. Measured from `amp tools show` in Pi's format: `ws_edit` 439 tokens, `ws_create_file` 225, and `ws_read` about 100 for its inputs plus its description, which has no CLI source.
- **The shell wrapper gets a short line.** The declared `shell_command` already carries Amp's shell guidance. A full `ws_shell` declaration would add 391 tokens to repeat it, apart from one difference the short line states: its `timeout_ms` stops the command.
- **Line format for the rest.** The tool name, every input with its type and `?` when optional, then the wrapper's key rule (PRD D10). It is Pi's declaration without comments.
- **Budget.** Cut #4 shipped in `03c5ac6` (plugin `1b53a4b`). Keep Pi’s cheapest-first order for one group and name overflow tools. Instead of Pi’s characters ÷ 4, round each short line up at characters ÷ 2.5 on all four variants. This approximates Opus, the higher measured rate. All 22 lines cost 2,448 of 3,000, so no line disappears. Cuts 1–3 remain out of scope.
- **Pi check (rule 3).** At Pi `8d3d0b4`, the catalog sits in a system-prompt section named `codemode`, not in the code tool's description, and `inlineBudget` defaults to 0. The PRD's 3,000-token figure and description placement came from `7cf495d`, which GitHub no longer serves. Mode instructions are Amp's equivalent of that system-prompt section, so placement now matches Pi; 3,000 stays as the owner's choice.
- **What Pi lists by default.** With budget 0, Pi's `codemode` section names tools without a namespace and gives no instructions. Tools in a namespace, including deferred ones such as MCP tools, appear only as their namespace's line. In `only` mode, the four tools Pi hides from the model (`read`, `bash`, `edit`, `write`, the `defaultTools`) keep their full declarations there, whatever the budget. In Pi's default mode, `on`, those four are declared to the model as normal tools, so the section doesn't carry them.
- **How the model finds the rest.** Pi's `api()` is its `tool_search` and `tool_describe` in one: a script calls it to search tools, list a namespace, or see a tool's full signature and docs. Here the instructions point to `tool_search` and `tool_describe`.
- **Cost.** The short-line budget excludes the three full declarations and heading. It controls future growth. It cannot guarantee the exact count returned by a provider.
- **Measured on 2026-12-12** (research): the instructions take 5,969 provider tokens on Opus and 3,809 on GPT: tool choice 201/132, skills block 1,704/1,075, the three full declarations 1,599/1,093, 22 short lines 2,454/1,504.
- **Load cost.** Reading the schema file and building the lines took 0.6 ms (measured 2026-12-12 on today's 21 schemas). It runs once per plugin load, when the Amp CLI or a new orb starts, not per thread; threads then reuse the built text.
- **S2.** The catalog is the decision that pays for any rise in starting context (PRD D12).

### Alternatives and motivation (2)

**Required inputs typed, optional ones by name only.** About 1,160 tokens. Saves about 250 tokens but drops the enum values a script most often gets wrong, such as `artifact`'s `action`.

**Names only.** About 960 tokens; the model needs `tool_describe` before nearly every call.

### D6. The skills list ships inside the plugin, which moves into the source repository

The plugin source moves to `plugins/amp/codemode-only/` in the source repository, as amprpi did. The existing `scripts/publish-amp-plugins` then carries `skills.json` with the rest of the folder, and no second push script exists. The owner: *"yes"*, to this route.

```diff
  the source repository/
-   global-skills.yaml                 - gone: Executor serves every skill the repo has
    global-skills/                       the repo's only skills folder: every skill outside the archive
+     maintain-amp-plugins/            + the nightly schema refresh and plugin changes, for every plugin in plugins/amp/ (D3)
    plugins/amp/
      amprpi/
+     codemode-only/                   + index.ts, native-schemas.json, skills.json, tests,
+                                        build-skills-list, refresh-native-schemas, README.md
    scripts/
-     build-global-skills              - gone: the cut and the flattening move into scripts/sync
      sync                             ~ cuts and flattens for Executor, then runs the plugin's build-skills-list
      publish-amp-plugins                unchanged; copies every folder under plugins/amp
```

- **No allowlist and no separate build.** The owner, on `global-skills.yaml` and `scripts/build-global-skills`: *"Is this still needed considering executor is supposed to serve all the ones the repo actively has?"* `global-skills/` holds every non-archived skill, and the fixed cut and the metadata flattening happen inside `scripts/sync`.
- **The plugin's scripts live with the plugin.** The owner: *"arent these part of a skill? if yes, move to that skills dir. not to repo scripts dir."* They belong to the codemode-only plugin, not a skill, so `build-skills-list` and `refresh-native-schemas` sit in `plugins/amp/codemode-only/` beside its tests, and `scripts/sync` calls `build-skills-list` from there.
- **The skills list updates when a skill is added, not nightly.** The owner: *"This won't work because when I'm adding skills I need this to happen relatively quickly."* The repo skill for adding and maintaining skills, `manage-skills` (the source repository `04c8a6a`), ends by running `build-skills-list`, committing, pushing and publishing, so a new skill reaches the mode's list in minutes.
- **At load**, the plugin reads `skills.json` and renders each entry as `- <name> (Executor app global-skills): <description>` (PRD D11). A file that won't parse fails the plugin load, so the error shows at reload.
- **The list script** reads every `global-skills/<name>/SKILL.md`, the same folder Executor serves, and leaves out skills with `disable-model-invocation: true`. `global-skills/` is replacing `skills/` as the repo's only skills folder, serving every skill outside the archive (Global Skills from GitHub), so the list grows with it. Flagged skills, such as a personal skill and a personal skill today, stay loadable by `/skill:` but unlisted.
- **Publishing is a manual step.** No CI workflow or Git hook in the source repository runs `scripts/publish-amp-plugins`; the only hook is `prepare-commit-msg`. Every "Publish Amp plugins" commit in the plugins repo comes from an agent session that ran the script. The daily schema refresh (D3) runs it too.
- **The cost:** every later plugin change goes through the source repository and a publish. Nobody edits `codemode-only/` in the plugins repo directly after the switch, because the next publish overwrites it.

**Global Skills reads its skills from GitHub, so a skill change needs no Executor deploy.** The owner: *"Executor has an intended way of doing this for skills. please check it. it should be able to sync with a repo dir or something."*, then *"yes"*. This is live since 2026-12-12 (Global Skills from GitHub, Executor app commit `551b731a`).

```text
agent session changes a listed skill
  scripts/sync                          copies every non-archived skill to global-skills/,
                                        with the fixed cut and flattened metadata;
                                        then runs plugins/amp/codemode-only/build-skills-list
                                          global-skills/ -> plugins/amp/codemode-only/skills.json
  commit, push to GitHub, scripts/publish-amp-plugins
Global Skills app (Executor)            reads global-skills/ from main with githubSkills
                                        serves the change within minutes, with no deploy
```

- **The app uses Executor's** **`githubSkills`****\*\***\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*\*, with a fixed cut.\*\* the owner: *"would prefer this."* `scripts/sync` leaves out binary files and diagram-design's 238 `assets/example-*.html` pages, and fails above 1,000 files or about 14 MB of text, Executor's in-memory cap. That leaves 993 files and 11.65 MB, and keeps every file a SKILL.md points to. Diagram-design's Markdown has 231 links to 213 of those pages; they break in Executor but work from a local install.
- **The cut touches only vendor skills.** All 243 files it leaves out belong to last30days and diagram-design, which sync regenerates from their vendor repos on every run, so nobody edits them in place.
- **15 of 45 skills fail Executor's parser until they're fixed** (checked at Executor v2 `e655f5d`). 14 have nested metadata (`requires`, `install`), and a personal skill lists `allowed-tools` as a YAML list; Executor accepts only strings and a space-separated `allowed-tools`, and one invalid skill fails the whole read. Reported upstream as [UsefulSoftwareCo/executor#2678](https://github.com/UsefulSoftwareCo/executor/issues/2678); the nested-metadata part was already [#2512](https://github.com/UsefulSoftwareCo/executor/issues/2512). Sync converts both for vendor skills. The four hand-maintained ones, a personal skill, mac-maintenance, maintain-personalized-vendor-skills and skillspector, get flattened once by hand, and sync keeps them valid. With these fixes, Executor's own parser accepts all 45 skills.
- **The GitHub account is reconnected with all four hosts.** It keeps only the hosts it was connected with, so its provider declares `api.github.com` and `api.githubcopilot.com` for Executor's GitHub app plus `github.com` and `raw.githubusercontent.com` for `githubSkills`. Declaring only the new two would likely break the GitHub app. All four are GitHub's own servers, so the token gains no rights. Done: Global Skills serves all 46 skills through `githubSkills`, verified end to end (proof), and the REST loader is gone.
- **Freshness, measured on the earlier REST loader:** a pushed change showed in Executor after 3 min 30 s, and its revert after about 5 min. A cold read after a new commit took about 4 s; later reads about 0.6 s.
- **It runs unattended.** The GitHub account is linked to the app once; nobody signs in again.
- **Real copies.** `scripts/sync` follows the repo's symlinked skill folders and checks Executor's limits (1,000 files, about 14 MB of text, names, descriptions up to 1,024 characters).
- **Gap outside this TDD:** CI doesn't yet rebuild `global-skills/` on a skill change; the workflow trigger needs a token with `workflows` permission. Until then, the agent session or the daily sync pull request runs sync. The owner: *"Agreed"*, to leaving it outside this TDD.

**The PRD's deploy step is dropped: no loader, no Executor deploy program, no** **`deploy-global-skills`** **skill.** The owner: *"Yes"*. Executor reads `global-skills/` from GitHub itself, and `manage-skills` builds and publishes the list.

### Alternatives and motivation (3)

**The PRD's loader and Executor deploy program.** Needs a deploy on every change, plus its own manifest mapping and symlink handling. The GitHub loader needs none of that.

**Keep the REST loader.** It worked on the full catalog, but it was our own code, and its largest-first cut drops 5 files a SKILL.md points to, among them autoreview's and last30days' main scripts. With the same fixed cut it would serve them, but Executor maintains `githubSkills`.

**The source stays in the plugins repo.**

```diff
  plugins repo/
    codemode-only/                     index.ts, native-schemas.json, skills.json, tests
  the source repository/scripts/
+   sync-skills-list.sh              + amp clone user-plugins, write skills.json, commit, push if changed
```

Plugin edits skip the publish step, but a second script would need to clone and push the plugins repo. The publish can't carry the file today, because it copies only folders under `plugins/amp/`.

## Program Design

### D7. The rewrite is one plugin file and two data files, with its scripts and tests in the same folder

```diff
  plugins/amp/codemode-only/
+ ├── index.ts                    + VARIANTS, WRAPPERS, helpers, instructions builder, registration
+ ├── native-schemas.json         + per target tool: source, Amp's description, input schema
+ ├── skills.json                 + generated: [{ name, description }], sorted by name
+ ├── build-skills-list           + writes skills.json from global-skills/; scripts/sync runs it (D6)
+ ├── refresh-native-schemas      + the daily schema refresh, replacing today's sync-native-schemas.sh (D3)
+ ├── README.md                   + what the plugin is and how it works, as amprpi's README does
+ └── tests/
+     ├── codemode-only.test.ts   + unit and drift tests; replaces schemas.test.ts (D10)
+     └── e2e/                    + driver prompts, the S2 reader, and the hook probe plugin
```

- **Tests live with the plugin.** The owner: *"keet tests for the plugin in that plugins folder please."* Unlike amprpi, whose tests sit in `scripts/`, every codemode-only test is under `plugins/amp/codemode-only/tests/`, and `node --test plugins/amp/codemode-only/tests/` runs them.
- **Nothing in** **`tests/`** **loads as part of the plugin.** Amp loads a directory plugin from its `index.ts`. The e2e run copies the hook probe into `~/.config/amp/plugins/` only for the S6 check. The publish copies `tests/` into the plugins repo with the rest of the folder.

`index.ts` stays one file because every part reads the same two tables. The current plugin is 180 lines; the rewrite adds the variant loop, the instructions builder and the helper split.

### D8. One wrapper table drives registration, descriptions, catalog lines and the schema test

Each row names the wrapper, its target and its key rule. Everything else comes from `native-schemas.json`.

```ts
export const WRAPPERS = [
  { name: 'ws_shell', target: 'shell_command',
    rule: 'Runs a command and waits for it; for background commands use the declared shell_command.' },
  { name: 'ws_artifact', target: 'artifact',
    rule: "Lists, reads, publishes, copies, shares or deletes this thread's artifacts." },
  // ... 21 rows, the PRD D4 list
] as const

const describe = (w) => {
  const n = NATIVE.tools[w.target]
  return `${w.rule}\n\nAmp's ${w.target} description (${n.source}):\n${n.description}`
}
amp.registerTool({ name: w.name, description: describe(w), inputSchema: passThrough(NATIVE.tools[w.target].inputSchema),
  execute: async (input, ctx) => json(await ctx.tools.call(w.target, input)) })
```

- **S8.** The description names where Amp's text came from, and nothing else of Amp's is copied.
- **Errors.** A failed `ctx.tools.call` throws, so the script's `await` rejects with Amp's error text. Pi does the same (`execute.ts:517-528`).

### D9. Loading reads two files, then registers tools and modes

```text
plugin(amp)
  NATIVE = read native-schemas.json
  SKILLS = read skills.json
  register decide, ws_wait_threads, ws_agent, ws_agent_stop
  for each WRAPPERS row: register wrapper (D8)
  instructions = toolChoiceText + skillsBlock(SKILLS) + catalog(OWN_TOOLS, 3000)
  for each VARIANTS row: createAgent({ ...SHARED, model }) -> registerAgentMode (D1)
```

`catalog` and `skillsBlock` are exported pure functions, so the test calls them directly.

### D10. Tests: unit and drift checks run on every change; a fixed e2e run proves the PRD's success checks, without S5

The suite in `plugins/amp/codemode-only/tests/` follows [tear's principles](https://github.com/anomalyco/tear/blob/74fd1de97271/PRINCIPLES.md) and [Executor's verification rules](https://github.com/UsefulSoftwareCo/executor/blob/39fbe4c1bf87/AGENTS.md#verification--testing). It runs the plugin's own code. Only Amp is faked, because it is the plugin's one external boundary. `tests/amp.ts` follows the documented `PluginThread` contract, and the test decides every event and its order. Each file is one of tear's layers, plus Executor's planted bugs:

| File | Layer | Fails when |
| --- | --- | --- |
| `unit.test.ts` | Fixed examples | A wrapper schema differs from `native-schemas.json` (PRD D10), `additionalProperties` isn't `true`, or a machine-side entry differs from `amp tools show --json` (skipped without the CLI). Also when forwarding drops an input, a `// @amp-agent-mode` comment disagrees with `VARIANTS`, or variants differ in more than model, threshold, label and description. Also when the instructions or skills block differ from PRD D11, `build-skills-list` lists a flagged skill, `ws_wait_threads` misreads a status, or `decide` breaks a limit |
| `properties.test.ts` | Generated inputs for pure rules | A catalog over a random budget exceeds it, isn't cheapest first, leaves out a tool that fits, or shows a tool other than once. Or a random status is settled differently from PRD D7's rule |
| `helpers.test.ts` | Action sequences | An invariant below breaks in a fixed trace from the table or in any of 150 generated traces. Or the generated traces miss a listed case |
| `breaks.test.ts` | Planted bugs | A named test still passes in a plugin copy with one `tests/breaks/*.json` bug planted |

A failure prints what replays it. `LAB_SEED` reruns one seed, `LAB_RUNS` runs more seeds and `LAB_TRACE` replays the shrunk trace.

### A helper must belong to its caller and finish the requested turn

Callers A and B start, continue, wait for and stop helpers. The test plays the model and Amp: progress, tool calls and results, a moment of idle after a tool call, approval pauses, errors, time and plugin reloads. After every step, two invariants hold:

- **Ownership.** A call on another thread's helper, or one whose owner record was lost, is refused. A second look then shows the call changed nothing: no prompt was sent and nothing was cancelled. This is Executor's re-list after a refused command. Own helpers are never refused.
- **Completion.** A wait returns only the first reply after its prompt that ends the turn, as the transcript shows it. A stopped turn, an error or the timeout fails it. A wait on a finished turn returns within one poll and sends no prompt. No wait outlives `timeout_seconds` by more than one poll.

The generated traces must reach 15 cases, including refusals of each operation, answers after a tool call and failed waits. They run 150 seeds, and 2,000 passed when the suite was written. Repeat the ownership and completion cases through real code mode in S4. A fake cannot prove what Amp allows across threads.

| Sequence | What the caller must observe |
| --- | --- |
| A and B each start a helper. B tries to wait for, continue and stop A’s helper in separate runs. | B receives no private answer and each operation fails. A sees no extra prompt or cancellation and gets its original answer. B can still operate on its own helper. Repeat with ownership unknown. |
| Finish turn one with `OLD`. Continue with progress text, a tool call, result `DATA`, another call, then final text `NEW`. Hold the last reply until the test releases it. | The wait stays pending at each intermediate event. It returns `NEW` once on the same ID. Repeat with a fresh helper and with async completion before the caller waits. An already finished answer requires no extra turn. |
| Replace completion with an approval pause, question, error, timeout or cancellation. | A pause may settle `ws_wait_threads` without answering the prompt. After approval, only the eventual final reply counts. A failed or interrupted wait never returns `OLD`, progress or tool output as success. |

Require both allowed and denied operations and both completion orders. Record the seed, ordered actions and observed replies with synthetic markers. Reduce failures to the shortest trace that preserves the symptom. Each of the 15 planted bugs names the tests that must fail and, where it has one, the symptom. They include a skipped ownership check, a refused stop that still cancels, a tool call treated as completion, a stopped turn treated as success and a wait past its timeout. Add a break with each new check. Record an unavailable live case as unverified.

**The sequences found three gaps in the first build, now fixed.** A wait that started while a helper was idle mid-turn returned early. A turn that went idle after a tool call could be waited on past `timeout_seconds`. A stopped turn's partial text came back as the answer. A fourth trace showed a prompt sent right after a turn ended could replace that turn's answer, because the end was read from the state once a second. It is now read from the transcript. A live probe on 2026-12-13 showed that `messages()` returns pages oldest first and counts `offset` back from the end, as the fake does. It also left `stopReason` out of every assistant reply. So a reply with a `tool_use` block now counts as a tool call too, and the fake omits end-turn and tool-call reasons on even seeds.

Research §§13–14 explains the tear and Executor examples. Treat D4’s parent check as an assumption: Amp documents it only for the current thread. Compare fresh synchronous answers with native `Agent.run` and in-flight turns with `waitForResponse`. Neither comparison proves ownership. These are review risks, with no reported runtime conflict.

**Type check before every push.** `tsc --strict --noEmit` over the plugin against the latest `@ampcode/plugin` types (`npm pack @ampcode/plugin`, types at `package/index.d.ts`), with no pinned version: the plugin only uses `import type`, and Amp's runtime supplies the API. Only errors in our files count; the library's own `Symbol.observable` error doesn't. The owner, via the amprpi thread: *"send this request to the codemode space too for that plugin. add it to the skill if its instructions."* It runs in the build before every publish, is written into the plugin's README and the `maintain-amp-plugins` skill's steps, and the Software Update Tracker runs it daily at 09:00 local time, fixing failures and telling this thread. The nightly 00:01 run also type-checks every plugin in `plugins/amp/` the same way with `scripts/typecheck-amp-plugins`, fixes failures, and tells each plugin's owner thread (codemode-only: this thread; amprpi:). The owner: *"also run at 00:01"*.

The e2e run happens in fresh threads started from the UI, one per variant plus a same-day baseline in today's mode:

- **S2:** a script reads `amp threads export <id>` and prints the first assistant message's `usage.totalInputTokens`, the provider-reported input including cache reads and writes (checked 2026-12-12; `usage` also has `inputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens`, `outputTokens` and `maxInputTokens`).
- **S3–S7:** a fixed driver prompt replays the e2e proof matrix with optional inputs, adds `ws_agent` async, continue and stop rows, and adds a fresh-thread AGENTS.md check. A probe plugin's `tool.call` hook logs every wrapper call for S6. App Store Connect stays untested without a key; the owner: *"proceed without"*.
- **S5 is dropped: no fixed reference task, and no timing or numeric comparison with native Amp.** The owner: *"idc about testing this with specific numbers."* Multi-step correctness is covered by the S3, S4 and S7 rows.
- **S4, spelled out** (the owner: *"Proceed"*): start a background `Task` and stop it; `read_thread` with `current` and with `full`; `ws_wait_threads` and native `wait_for_threads` on the same threads, one waiting for input and one in error, with matching results; `ws_agent` fan-out from one script.
- **Checked before the build (2026-12-12):** `ctx.thread.agent()` in a plugin agent's thread and in its `Task` subagent, `waitForResponse` on an idle thread (D4), the export's usage fields (S2), and GPT compaction (D2). The owner: *"can we test now beforehand?"*. Still to check in the first build slice: whether a helper keeps the variant's compaction threshold (D4).

## Patterns to Follow

- **Fake plugin API tests:** `plugins/amp/codemode-only/tests/amp.ts`, whose `FakeThread` follows the documented `waitForResponse`, `messages`, `appendUserMessage` and `cancel`. It replaced the first build's port of `scripts/amprpi-plugin.test.mjs`.
- **Child-thread guard and Executor skill reads:** `plugins/amp/amprpi/index.ts`, which checks that a continued thread is its own child and reads `global-skills` through `ctx.tools.call('executor.skills', …)`.
- **Publishing:** `scripts/publish-amp-plugins`, and `scripts/test-amp-rpi-plugin` for testing a publish against a local checkout (`AMP_PLUGINS_CHECKOUT`).

## Scope

- **First build step: delete today's plugin code, all of it, before the next amprpi phase.** The owner: *"delete the old code of the plugin after we finish the tdd. All of it to start from scratch."* and *"Delete the old plugin code before going to the next amprpi phase after tdd."* The step removes `codemode-only/` (index.ts, native-schemas.json, schemas.test.ts, sync-native-schemas.sh) and the rewrite starts from an empty folder in the source repository (D6).
- **Deleted first, and no agent can read it.** The owner: *"please delete the old code now"* and *"the agents should in no way be able to look up the old code."* On 2026-12-12 the plugins repo's `codemode-only/` was removed and published (`da0b8c1`), and every copy in this orb (clones, the plugin cache, scratch files) was deleted. The rewrite comes only from the PRD and this TDD. Its builders are not given the plugins repo, its history, or the threads that worked on the old code.
- **Gap until the first publish:** amprpi's subagents have no `plugins.ws_*` tools, so the build runs in default-mode threads and this thread's own tools, not amprpi's subagents.
- **Git history and other orbs' caches still hold the old code, so rewrite agents never run where they could reach them.**
  - **History:** Amp refuses force pushes to the plugins repo (*"force push denied by policy"*), so commits before `da0b8c1` keep the old code. The build orb's global Git config rewrites the plugins repo URL to an unreachable host (`url.<blocked>.insteadOf`), so `amp clone user-plugins`, `git clone` and `git fetch` of that repo fail for every agent and subagent in the orb (checked: *"Could not resolve host"*). The slice 4 publish lifts the block for that one command and fetches only the newest commit (`--depth 1`), so no history reaches the disk.
  - **Other orbs:** an orb that loaded the old plugin keeps it in `~/.cache/amp/global-plugins/ampcode.com/user/codemode-only@<hash>/` until it reloads. Rewrite agents run only in the build orb, as subagents of the build thread, whose cache was deleted and now holds only amprpi. The e2e threads in slice 5 start fresh orbs after the deletion, so they never download the old plugin; their first step applies the same Git block and fails if any `codemode-only@` folder older than the first publish exists.
- **In:** the plugin, its four modes, its tests and README, the skills list file and the script that builds it, the daily schema refresh, the `maintain-amp-plugins` skill and its nightly run, and the e2e driver.
- **Rollout touches only the plugin's lines in Global AGENTS.md.** Today it still lists two skills (typesafe-ai, writing-for-agents) under the two skills-list lines from Pi. When the rewrite ships, those two lines, "Available skills:" and its entries go, because the mode lists skills itself (PRD D11). The `/skill:` and `/askill:` lines stay, and nothing unrelated to the plugin changes, such as the line with his name. The owner: *"dont touch instructions that have nothing got to do with the plugin like the sentence mentioning my name."*
- **Out:** any message to the Amp team before the end of the project (PRD rule 4); telling the threads working on today's plugin about this rewrite (PRD rule 5).

## Open questions

None. Every point is decided; the first build slice checks whether a helper keeps its variant's compaction threshold (D4).