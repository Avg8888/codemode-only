# codemode-only plugin for Amp

**What it is.** Four agent modes, "codemode-only · Opus", "· Fable", "· Astra" and "· Sol", one per model, that declare only code mode and the tools a script can't reach. Every other Amp tool is a deferred `ws_*` wrapper that scripts call from `code_exec`, so a thread starts small and one script can batch, chain and filter many tool calls. It emulates Pi's code mode `only` setting on Amp's own code mode.

**About this copy.** This is a public, read-only copy of the plugin as it runs in its author's Amp account, shared so the Amp team can see how it works. It is published from a private repository, so the paths and scripts below that mention `plugins/amp/`, `global-skills/` or `scripts/` refer to that repository. `skills.json` here holds two example skills instead of the author's own list. [PRD.md](PRD.md) and [TDD.md](TDD.md) are snapshots of the living product and technical design that the code's "PRD Dn" and "TDD Dn" comments refer to. To refresh this copy, copy the plugin folder over it without deleting `PRD.md` and `TDD.md`, and redo the same removals in the README and both documents.

**Why it exists.** A default Amp thread declares every tool, so it carries about 55k tokens on Opus (54,616 measured on 2026-12-13) before the first message, and the model makes one tool call per step. Amp has no `only` setting, so this plugin builds one.

## How it works

**The modes.** `VARIANTS` in `index.ts` holds one row per mode: its key, family, model and compaction threshold. Opus and Fable compact at 400,000 tokens; Astra and Sol at 272,000, because Amp caps GPT input there. Everything else is shared. Each mode declares exactly nine tools: `code_exec`, `tool_search`, `Task`, `read_thread`, `mac_sidecar`, `manage_amp`, `shell_command`, `shell_command_status` and `shell_command_kill`. A label names the family and the description the exact model, so a model bump is a one-line change to its row. Amp also needs a static `// @amp-agent-mode` comment per mode at the top of `index.ts`; the tests check that the comments match `VARIANTS`.

**The wrappers.** `WRAPPERS` lists the 21 built-ins the modes reach through code mode, such as `ws_shell` for `shell_command` and `ws_artifact` for `artifact`. Each wrapper forwards its input unchanged with `ctx.tools.call` and returns the tool's result, as text or JSON. Its schema is the real tool's saved schema with `additionalProperties: true`, so Amp passes every input through and the real tool checks it; an out-of-date schema can leave a new input undocumented but never drops it. A wrapper's description is its one-sentence rule, then Amp's own description, naming where that text came from.

**The plugin's own tools.**

- `ws_agent` starts a helper thread on the calling thread's own agent, so a helper gets the same mode, tools, instructions and compaction threshold. It waits for the answer by default, returns the thread ID at once with `mode: "async"`, continues a helper given `thread` and `prompt`, and given `thread` alone, returns the answer of the helper's current or last turn. A wait returns only the reply that ends the turn, read from the transcript, where a reply with a `tool_use` block means the turn goes on; it fails when the turn errors, is stopped, or runs past `timeout_seconds`. Stopping the script cancels the helper's turn.
- `ws_agent_stop` cancels a helper's turn.
- `ws_wait_threads` waits until every thread is idle, in error, awaiting approval or a question for its owner, or cancelled, polling every 15 seconds for up to 300 by default.
- `decide` asks `amp.ai.decide` typed questions about one state. It checks Amp's limits itself, 1 to 20 questions and a state of at most 50,000 characters, and names the one a call breaks.

`ws_agent` and `ws_agent_stop` work only on helpers this thread started. Amp tells a plugin a thread's parent only for the current thread, so the plugin records each helper's parent in its cache directory, which survives a plugin reload.

**The instructions.** The plugin builds them once at load, in three parts:

1. Which tool to pick: code mode for everything, Pi's rule for batching with `Promise.allSettled`, `Task` for a subagent to stop or continue, and the declared shell for commands that keep running.
2. The skills list from `skills.json`: every Global Skills skill without `disable-model-invocation: true`, and how to load one named with `/skill:<name>` or `/askill:<name>`.
3. The tool list: `ws_read`, `ws_edit` and `ws_create_file` with Amp's full description and every input, then one line per other own tool, cheapest first, within 3,000 tokens counted at Opus's rate (characters ÷ 2.5), so the cap holds on every model. Tools that don't fit are named on one last line.

Running threads keep the instructions they started with; new threads get the current ones.

## Data files

- `native-schemas.json` holds each wrapped tool's description and input schema, with its source and the Amp version it was read from. 10 come from `amp tools show --json`, 5 from `tool_describe("amp.<tool>")`, and 6 (`painter`, `view_media`, `set_thread_status`, `subagent_stop`, `load_prompt`, `Read`) have no source and stay as saved.
- `skills.json` is the skills list, `[{ name, description }]` sorted by name.

Loading reads both files and calls nothing; a file that won't parse fails the load, so the error shows at reload.

## Scripts

- `refresh-native-schemas [--describe <file>]` rewrites the 10 machine-side entries from the Amp CLI and, with `--describe`, the 5 `amp.*` entries from a file a `code_exec` snippet writes. The snippet sits in the script's header comment; it runs in a default-mode thread, where `amp.*` has those five functions. The script prints `changed` or `unchanged` and exits non-zero on any failure, leaving the file as it was.
- `build-skills-list` rewrites `skills.json` from `global-skills/*/SKILL.md`. It fails without writing when a listed skill has no name or description, and prints `changed` or `unchanged`. It reads frontmatter with PyYAML, through `uv` when `python3` lacks it. `scripts/sync` runs it after validating skills, and the `manage-skills` skill runs it before publishing.
- `typecheck` runs `tsc --strict --noEmit` over `index.ts` and the tests against the latest `@ampcode/plugin` types, fetched with `npm pack` into a temporary directory. No version is pinned and nothing is installed in the repository. Only errors in our files count; the library's own `Symbol.observable` error doesn't.

## Test it

Before every push that touches this folder, run both from this folder:

```bash
node --test tests/
./typecheck
```

The tests follow [tear's](https://github.com/anomalyco/tear/blob/74fd1de97271/PRINCIPLES.md) and Executor's testing principles. They run the plugin's own code, and only Amp, its one external boundary, is faked: `tests/amp.ts` follows the documented `PluginThread` contract, and the test decides every event and its order.

- `unit.test.ts` holds fixed examples: each wrapper's schema against `native-schemas.json`, and the 10 machine-side entries against `amp tools show --json` when the Amp CLI is present. It also covers forwarding, the four modes, the instructions, the skills block and `build-skills-list`, `ws_wait_threads` and `decide`.
- `properties.test.ts` checks the pure rules over generated inputs: the tool list's budget and order, and when `ws_wait_threads` counts a thread as settled.
- `helpers.test.ts` drives `ws_agent` and `ws_agent_stop` through action sequences. Two calling threads start, continue, wait for and stop helpers, while the test plays the model: progress, tool calls, a moment of idle after a tool call, approval pauses, errors, time and plugin reloads. After every step it checks two rules. Another thread's helper is refused, and a second look shows the refused call changed nothing. A wait returns only the reply that ends the turn it asked for, and ends by its timeout. Fixed traces cover TDD D10's table. Generated traces run 150 seeds and must reach every listed case.
- `breaks.test.ts` plants each bug in `tests/breaks/*.json` in a copy of the plugin and requires the named tests to fail. A check that passes with its bug planted checks nothing. Add a break with each new check.

A failure prints what replays it. `LAB_SEED=<n>` reruns one seed, `LAB_RUNS=<n>` runs more seeds, and `LAB_TRACE='<trace>'` replays the shrunk sequence the failure printed.

To try a change in a live thread, load a scratch file under the workspace's `.amp/plugins/` that re-exports `index.ts` and repeats its four `// @amp-agent-mode` comments, with `amp.load_plugin`. Delete it afterwards.

## Keeping it current

A nightly scheduled thread refreshes `native-schemas.json`, runs both checks, and publishes when something changed. Adding or changing a skill ends with `build-skills-list` and a publish.

## How it is published

A script copies the plugin into the author's Amp personal plugin repository, commits and pushes. New threads and orbs load the published version; a running thread needs **Reload Configuration**.
