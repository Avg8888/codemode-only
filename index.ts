// @amp-agent-mode {"key":"codemode-only-opus","label":"codemode-only · Opus"}
// @amp-agent-mode {"key":"codemode-only-fable","label":"codemode-only · Fable"}
// @amp-agent-mode {"key":"codemode-only-astra","label":"codemode-only · Astra"}
// @amp-agent-mode {"key":"codemode-only-sol","label":"codemode-only · Sol"}
import type { DecisionInput, DecisionModel, DecisionQuestion, PluginAPI, PluginThread, PluginToolContext, ThreadAssistantMessage, ThreadID, ThreadMessage, ThreadMessageID } from '@ampcode/plugin'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const description =
	'Adds the codemode-only modes, one per model: they declare code mode and the tools scripts cannot reach, and reach every other Amp tool through deferred ws_* wrappers.'

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url))

/** One mode per model family. Only the model and its compaction threshold differ (TDD D1, D2). */
export const VARIANTS = [
	{ key: 'codemode-only-opus', family: 'Opus', model: 'anthropic/claude-opus-5-5', compactAt: 400_000 },
	{ key: 'codemode-only-fable', family: 'Fable', model: 'anthropic/claude-fable-5-2', compactAt: 400_000 },
	{ key: 'codemode-only-astra', family: 'Astra', model: 'openai/gpt-6.3-astra', compactAt: 272_000 },
	{ key: 'codemode-only-sol', family: 'Sol', model: 'openai/gpt-6.2-sol', compactAt: 272_000 },
] as const

/** The tools a mode declares; everything else is reached from code_exec (PRD D3). */
export const DECLARED_TOOLS = [
	'code_exec',
	'tool_search',
	'Task',
	'read_thread',
	'mac_sidecar',
	'manage_amp',
	'shell_command',
	'shell_command_status',
	'shell_command_kill',
]

const MAC = 'The Mac must already be running; a subagent without mac_sidecar asks its parent to start it.'

/** One row per built-in the modes reach through code mode (PRD D4). `rule` is the wrapper's key rule (PRD D10). */
export const WRAPPERS = [
	{ name: 'ws_shell', target: 'shell_command', rule: 'Runs a command and waits for it; timeout_ms stops it. For commands that keep running, use the declared shell_command.' },
	{ name: 'ws_read', target: 'Read', rule: 'Reads a file or lists a directory at an absolute path.' },
	{ name: 'ws_edit', target: 'edit_file', rule: 'Replaces exact text in an existing file at an absolute path.' },
	{ name: 'ws_create_file', target: 'create_file', rule: 'Creates a file or replaces a small one; change an existing file with ws_edit.' },
	{ name: 'ws_web_search', target: 'web_search', rule: 'Searches the web for an objective; put related queries in one call.' },
	{ name: 'ws_read_web_page', target: 'read_web_page', rule: 'Reads a web page as Markdown, or excerpts for an objective.' },
	{ name: 'ws_view_media', target: 'view_media', rule: 'Shows or describes an image, PDF, audio file or video from a path or URL.' },
	{ name: 'ws_painter', target: 'painter', rule: 'Generates or edits one image from a prompt and optional reference images.' },
	{ name: 'ws_skill', target: 'skill', rule: 'Loads an Amp skill by name, as /askill:<name> asks.' },
	{ name: 'ws_send_thread_message', target: 'send_thread_message', rule: 'Sends a message to another Amp thread by its exact URL or ID.' },
	{ name: 'ws_create_thread', target: 'create_thread', rule: 'Starts a new Amp thread with a first prompt, only for work that needs its own thread.' },
	{ name: 'ws_set_thread_status', target: 'set_thread_status', rule: "Sets this thread's short status line." },
	{ name: 'ws_artifact', target: 'artifact', rule: "Lists, reads, publishes, copies, shares or deletes this thread's artifacts." },
	{ name: 'ws_mac_shell', target: 'mac_shell', rule: `Runs a zsh command on this thread's Mac satellite. ${MAC}` },
	{ name: 'ws_mac_read_file', target: 'mac_read_file', rule: `Reads a file on this thread's Mac satellite. ${MAC}` },
	{ name: 'ws_mac_write_file', target: 'mac_write_file', rule: `Writes a file on this thread's Mac satellite. ${MAC}` },
	{ name: 'ws_mac_download', target: 'mac_download', rule: `Copies a file or directory from this thread's Mac satellite to this orb. ${MAC}` },
	{ name: 'ws_load_prompt', target: 'load_prompt', rule: 'Loads a prompt the user named and follows it.' },
	{ name: 'ws_subagent_stop', target: 'subagent_stop', rule: 'Stops a background Task subagent by its id; shell commands it started keep running.' },
	{ name: 'ws_app_store_connect', target: 'app_store_connect', rule: "Manages the user's App Store Connect apps, builds, TestFlight and submissions; needs a connected key." },
	{ name: 'ws_app_store_connect_subscriptions', target: 'app_store_connect_subscriptions', rule: 'Subscribes this thread to App Store Connect events, which arrive as messages; needs a connected key.' },
] as const

/** Listed with Amp's whole description and every input, outside the catalog budget, as Pi lists its core tools (TDD D5). */
const FULL_TOOLS = ['ws_read', 'ws_edit', 'ws_create_file']

const CATALOG_BUDGET = 3_000

const MODE_DESCRIPTION =
	'Declares only code mode and the tools scripts cannot reach, so threads start small; scripts reach every other Amp tool through plugins.ws_* and batch calls. Use it for work with many tool calls.'

const TOOL_CHOICE = `You reach every workspace tool through code_exec. Import the functions below from "plugins", Amp's from "amp", and MCP and Executor modules by name; inside code_exec, tool_search(query) and tool_describe("module.function") find and describe the rest. Use code_exec to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls. A failed call rejects. Use the declared Task for a subagent you may need to stop, continue or run in the background. Use the declared shell_command for commands that keep running, such as servers and watchers, and ws_shell for commands that finish.`

export interface Schema {
	type?: string | string[]
	description?: string
	properties?: Record<string, Schema>
	required?: string[]
	items?: Schema
	enum?: unknown[]
	const?: unknown
	anyOf?: Schema[]
	additionalProperties?: boolean | Schema
	[key: string]: unknown
}

interface NativeTool {
	source: string
	description: string | null
	inputSchema: Schema
}

interface NativeSchemas {
	tools: Record<string, NativeTool>
}

/** A tool the catalog lists: its name, input schema and key rule, and its full declaration when it has one. */
export interface CatalogTool {
	name: string
	schema: Schema
	rule: string
	full?: string
}

function readNative(): NativeSchemas {
	const native: NativeSchemas = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'native-schemas.json'), 'utf8'))
	const missing = WRAPPERS.filter((w) => !native.tools[w.target]).map((w) => w.target)
	if (missing.length) {
		throw new Error(`native-schemas.json has no entry for ${missing.join(', ')}. Run plugins/amp/codemode-only/refresh-native-schemas.`)
	}
	return native
}

/** Lets every input through, so Amp hands it to the wrapper and the real tool validates it (TDD D3). */
export const passThrough = (saved: Schema): Schema => ({ ...saved, additionalProperties: true })

/** The key rule, then Amp's own description, naming where it came from (PRD S8). */
function describe(rule: string, target: string, native: NativeTool): string {
	return native.description === null ? rule : `${rule}\n\nAmp's ${target} description (${native.source}):\n${native.description}`
}

/** A schema as a TypeScript type, without comments: Pi's declaration format. */
export function typeOf(schema: Schema): string {
	if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(' | ')
	if ('const' in schema) return JSON.stringify(schema.const)
	if (schema.anyOf) return schema.anyOf.map(typeOf).join(' | ')
	if (Array.isArray(schema.type)) return schema.type.map((type) => typeOf({ ...schema, type })).join(' | ')
	switch (schema.type) {
		case 'array':
			return `${wrapUnion(schema.items ? typeOf(schema.items) : 'unknown')}[]`
		case 'integer':
			return 'number'
		case 'object': {
			if (schema.properties) {
				const required = new Set(schema.required ?? [])
				const fields = Object.entries(schema.properties).map(([name, field]) => `${name}${required.has(name) ? '' : '?'}: ${typeOf(field)}`)
				return `{ ${fields.join('; ')} }`
			}
			if (typeof schema.additionalProperties === 'object') return `Record<string, ${typeOf(schema.additionalProperties)}>`
			return 'object'
		}
		case undefined:
			return 'unknown'
		default:
			return schema.type
	}
}

const wrapUnion = (type: string): string => (type.includes(' | ') ? `(${type})` : type)

/** A full declaration: the description and every input with its description, in tool_describe's format. */
function declaration(name: string, description: string, schema: Schema): string {
	const required = new Set(schema.required ?? [])
	const fields = Object.entries(schema.properties ?? {}).flatMap(([field, value]) => [
		...(value.description ? [`\t/** ${value.description} */`] : []),
		`\t${field}${required.has(field) ? '' : '?'}: ${typeOf(value)}`,
	])
	return [`/**\n${description.split('\n').map((line) => ` * ${line}`.trimEnd()).join('\n')}\n */`, `${name}(input: {`, ...fields, '}): Promise<unknown>'].join('\n')
}

/**
 * Characters per token on Opus, the model that counts most for the same text: the 22 short lines measured 2,454
 * Opus tokens for about 6,120 characters on 2026-12-12 (TDD D5). Pi divides by 4, which undercounts on Opus, so
 * counting at Opus's rate keeps the 3,000-token budget true on every variant.
 */
const CHARS_PER_TOKEN = 2.5

/** A line's cost in Opus tokens: characters ÷ 2.5, rounded up. */
export const cost = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN)

/**
 * The tool list: full declarations first, outside the budget, then one short line per other tool, cheapest
 * first, while the lines fit the budget; tools that did not fit are named on one line (TDD D5).
 */
export function catalog(tools: CatalogTool[], budget = CATALOG_BUDGET): string {
	const full = tools.filter((tool) => tool.full).map((tool) => tool.full as string)
	const lines = tools
		.filter((tool) => !tool.full)
		.map((tool) => ({ name: tool.name, line: `- ${tool.name}(${typeOf(tool.schema)}): ${tool.rule}` }))
		.sort((a, b) => cost(a.line) - cost(b.line))
	const listed: string[] = []
	const dropped: string[] = []
	let spent = 0
	for (const { name, line } of lines) {
		if (dropped.length === 0 && spent + cost(line) <= budget) {
			listed.push(line)
			spent += cost(line)
		} else {
			dropped.push(name)
		}
	}
	return [
		'Functions in "plugins":',
		...full,
		...listed,
		...(dropped.length ? [`Tools scripts can call: ${dropped.join(', ')}`] : []),
	].join('\n')
}

/** A model-invocable Global Skills skill, as build-skills-list writes it to skills.json. */
export interface Skill {
	name: string
	description: string
}

/** Reads skills.json; a file that won't parse fails the plugin load, so the error shows at reload. */
function readSkills(): Skill[] {
	const skills: unknown = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'skills.json'), 'utf8'))
	const valid = (skill: unknown): skill is Skill =>
		typeof skill === 'object' && skill !== null && typeof (skill as Skill).name === 'string' && typeof (skill as Skill).description === 'string'
	if (!Array.isArray(skills) || !skills.every(valid)) {
		throw new Error('skills.json must be a list of { name, description }. Run plugins/amp/codemode-only/build-skills-list.')
	}
	return skills
}

/** PRD D11's skills block: Pi's two lines, how to load a named skill, then one line per Global Skills skill. */
export function skillsBlock(skills: Skill[]): string {
	return [
		'The following skills provide specialized instructions for specific tasks.',
		"Load a skill's file when the task matches its description.",
		'When the user writes /skill:<name>, load that skill from Executor before acting with executor.skills({ app: "global-skills", name }).',
		'When the user writes /askill:<name>, load that Amp skill before acting with plugins.ws_skill({ name }).',
		'',
		'Available skills:',
		...skills.map((skill) => `- ${skill.name} (Executor app global-skills): ${skill.description}`),
	].join('\n')
}

/** The mode instructions: which tool to pick, the skills list, then the tool list. */
export function instructions(tools: CatalogTool[], skills: Skill[]): string {
	return [TOOL_CHOICE, skillsBlock(skills), catalog(tools)].join('\n\n')
}

export default function (amp: PluginAPI) {
	const native = readNative()
	const skills = readSkills()
	const tools: CatalogTool[] = []

	for (const w of WRAPPERS) {
		const saved = native.tools[w.target]
		const text = describe(w.rule, w.target, saved)
		amp.registerTool({
			name: w.name,
			defer: true,
			description: text,
			inputSchema: passThrough(saved.inputSchema) as { type: 'object' },
			// Forwards the input unchanged; a failed call rejects with Amp's error.
			execute: async (input, ctx) => json(await ctx.tools.call(w.target, input)),
		})
		tools.push({
			name: w.name,
			schema: saved.inputSchema,
			rule: w.rule,
			full: FULL_TOOLS.includes(w.name) ? declaration(w.name, text, saved.inputSchema) : undefined,
		})
	}

	for (const own of ownTools(amp)) {
		amp.registerTool({
			name: own.name,
			defer: true,
			description: `${own.rule}\n\n${own.details}`,
			inputSchema: own.schema as { type: 'object' },
			execute: async (input, ctx) => json(await own.execute(input, ctx)),
		})
		tools.push({ name: own.name, schema: own.schema, rule: own.rule })
	}

	const shared = { instructions: instructions(tools, skills), tools: { include: DECLARED_TOOLS } }
	for (const v of VARIANTS) {
		const agent = amp.createAgent({
			...shared,
			model: v.model,
			compactionThresholdTokens: v.compactAt,
			display: { label: `codemode-only · ${v.family}`, color: '#4d7c0f' },
		})
		amp.registerAgentMode({ key: v.key, agent: agent.definition, description: `${MODE_DESCRIPTION} Runs ${v.model}.` })
	}
}

const json = (result: unknown): string => (typeof result === 'string' ? result : JSON.stringify(result))

/** A tool the plugin defines itself: its key rule (the description's first sentence), the rest of its description, and its code. */
interface OwnTool {
	name: string
	rule: string
	details: string
	schema: Schema
	execute: (input: Record<string, unknown>, ctx: PluginToolContext) => Promise<unknown>
}

const HELPER_TIMEOUT_SECONDS = 600
const WAIT = { defaultSeconds: 300, maxSeconds: 600, pollSeconds: 15, minPollSeconds: 5 }
const DECIDE = { maxQuestions: 20, maxStateCharacters: 50_000 }
// How often a reply that ended on a tool call is checked for the message that ends the turn.
const FINAL_POLL_MS = 1_000
// Amp returns at most 20 messages per read.
const MESSAGE_PAGE = 20

/** ws_agent, ws_agent_stop, ws_wait_threads and decide (TDD D4, PRD D7–D8). */
function ownTools(amp: PluginAPI): OwnTool[] {
	// Helper thread ID -> the thread that started it, kept on disk so a plugin reload keeps them. Amp answers
	// parentThreadID() only for the current thread, so the plugin records parents itself, as amprpi does.
	const parentsFile = path.join(amp.system.cacheDirectory, 'helpers.json')
	const parents = readParents(parentsFile)

	/** A helper thread this thread started; any other thread fails. */
	function ownHelper(id: string, ctx: PluginToolContext): PluginThread {
		if (parents[id] !== ctx.thread.id) throw new Error(`Thread ${id} is not a helper this thread started with ws_agent.`)
		return amp.threads.get(id as ThreadID)
	}

	async function startHelper(ctx: PluginToolContext): Promise<PluginThread> {
		const helper = await (await ctx.thread.agent()).createThread({ parentThreadID: ctx.thread.id })
		parents[helper.id] = ctx.thread.id
		mkdirSync(path.dirname(parentsFile), { recursive: true })
		writeFileSync(parentsFile, JSON.stringify(parents))
		return helper
	}

	return [
		{
			name: 'ws_agent',
			rule: "Runs a one-shot helper on this thread's own mode and returns its answer; mode async returns its thread ID at once.",
			details: [
				'Without thread, starts a helper with prompt. With thread and prompt, continues a helper this thread started; with thread alone, waits for its answer, or returns its last answer when it is idle.',
				`Returns { threadID, text } after waiting up to timeout_seconds (default ${HELPER_TIMEOUT_SECONDS}), or { threadID } with mode "async". Stopping the script stops the helper's turn. Stop a helper with ws_agent_stop; wait for several with ws_wait_threads.`,
				"A helper gets this thread's tools, instructions and model. Use the declared Task instead for a subagent the model itself steers.",
			].join(' '),
			schema: {
				type: 'object',
				properties: {
					prompt: { type: 'string', description: 'What the helper should do, with the context it needs. Required to start a helper.' },
					thread: { type: 'string', description: 'A helper thread ID ws_agent returned, to continue or wait for.' },
					mode: { type: 'string', enum: ['wait', 'async'], description: 'wait (default) returns the answer; async returns the thread ID at once.' },
					timeout_seconds: { type: 'number', description: `How long to wait for the answer. Default ${HELPER_TIMEOUT_SECONDS}.` },
				},
			},
			async execute(input, ctx) {
				const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
				const thread = typeof input.thread === 'string' ? input.thread.trim() : ''
				if (!prompt && !thread) throw new Error('Pass prompt to start a helper, or thread to continue or wait for one.')
				const timeoutMs = 1_000 * (typeof input.timeout_seconds === 'number' && input.timeout_seconds > 0 ? input.timeout_seconds : HELPER_TIMEOUT_SECONDS)
				ctx.signal.throwIfAborted()

				const helper = thread ? ownHelper(thread, ctx) : await startHelper(ctx)
				if (input.mode === 'async') {
					if (prompt) await helper.appendUserMessage({ type: 'user-message', content: prompt })
					return { threadID: helper.id }
				}

				const deadline = Date.now() + timeoutMs
				const cancel = (): void => void helper.cancel().catch(() => {})
				ctx.signal.addEventListener('abort', cancel, { once: true })
				try {
					// waitForResponse never resolves on a thread that is already idle (TDD D4), so an idle helper's
					// last reply is read instead; finalReply waits on when that reply ended on a tool call.
					const idle = !prompt && (await helper.state.get()) === 'idle'
					// Listen before sending, so a fast reply isn't missed.
					const response = idle ? undefined : helper.waitForResponse({ timeoutMs })
					response?.catch(() => {})
					if (prompt) await helper.appendUserMessage({ type: 'user-message', content: prompt })
					const reply = await finalReply(helper, response ? { reply: await response } : await lastReply(helper), deadline, ctx)
					ctx.signal.throwIfAborted()
					return { threadID: helper.id, text: textOf(reply) }
				} finally {
					ctx.signal.removeEventListener('abort', cancel)
				}
			},
		},
		{
			name: 'ws_agent_stop',
			rule: "Stops a helper's current turn; shell commands it started keep running.",
			details: 'Takes a helper thread ID ws_agent returned and returns { threadID, state }. The helper can be continued later with ws_agent.',
			schema: {
				type: 'object',
				properties: { thread: { type: 'string', description: 'The helper thread ID ws_agent returned.' } },
				required: ['thread'],
			},
			async execute(input, ctx) {
				const helper = ownHelper(String(input.thread ?? '').trim(), ctx)
				await helper.cancel()
				return { threadID: helper.id, state: await helper.state.get() }
			},
		},
		{
			name: 'ws_wait_threads',
			rule: 'Waits until every thread is idle, in error, awaiting approval or a question for its owner, or cancelled.',
			details: [
				`Checks each thread's status every poll_interval_seconds (default ${WAIT.pollSeconds}, at least ${WAIT.minPollSeconds}) for up to timeout_seconds (default ${WAIT.defaultSeconds}, at most ${WAIT.maxSeconds}).`,
				'Returns { allSettled, threads: [{ threadID, settled, state, awaitingUserInput?, agentError? }] }, so the script reads pending questions and errors without the full status.',
			].join(' '),
			schema: {
				type: 'object',
				properties: {
					threads: { type: 'array', items: { type: 'string' }, description: 'Thread URLs or IDs to wait for.' },
					timeout_seconds: { type: 'number', description: `Default ${WAIT.defaultSeconds}, at most ${WAIT.maxSeconds}.` },
					poll_interval_seconds: { type: 'number', description: `Default ${WAIT.pollSeconds}, at least ${WAIT.minPollSeconds}.` },
				},
				required: ['threads'],
			},
			async execute(input, ctx) {
				const threads = Array.isArray(input.threads) ? input.threads.filter((t): t is string => typeof t === 'string' && t.trim() !== '') : []
				if (threads.length === 0) throw new Error('Pass threads: one or more thread URLs or IDs.')
				const seconds = (value: unknown, fallback: number) => (typeof value === 'number' && value > 0 ? value : fallback)
				const timeoutMs = 1_000 * Math.min(seconds(input.timeout_seconds, WAIT.defaultSeconds), WAIT.maxSeconds)
				const pollMs = 1_000 * Math.max(seconds(input.poll_interval_seconds, WAIT.pollSeconds), WAIT.minPollSeconds)
				const deadline = Date.now() + timeoutMs
				for (;;) {
					ctx.signal.throwIfAborted()
					const statuses = await Promise.all(threads.map(async (thread) => summary(thread, await ctx.tools.call('get_thread_status', { thread }))))
					const allSettled = statuses.every((status) => status.settled)
					const left = deadline - Date.now()
					if (allSettled || left <= 0) return { allSettled, threads: statuses }
					await sleep(Math.min(pollMs, left), ctx.signal)
				}
			},
		},
		{
			name: 'decide',
			rule: 'Asks a decision model 1–20 typed questions (choice, score or noul) about one state, and returns calibrated answers.',
			details: [
				`Calls amp.ai.decide for this thread: TypeSafe's Jev unless model names another. state is text or JSON, at most ${DECIDE.maxStateCharacters.toLocaleString('en-US')} characters.`,
				'Each question is { type: "choice", instructions, criteria: { <option>: description | null } }, { type: "score", instructions, criteria: [levels, lowest first] } or { type: "noul", instructions, criteria?: { true?, false? } }.',
				'Returns { model, answers }: model is the exact version that answered; record it when tuning thresholds. Charges the thread for input tokens.',
			].join(' '),
			schema: {
				type: 'object',
				properties: {
					state: { description: 'The situation to judge: text, or JSON the model reads as-is.' },
					questions: { type: 'object', additionalProperties: { type: 'object' }, description: '1–20 named questions, each answered on its own against state.' },
					model: { type: 'string', enum: ['typesafe/jev', 'openai/gpt-6-luna'], description: 'Default typesafe/jev.' },
				},
				required: ['state', 'questions'],
			},
			async execute(input, ctx) {
				const questions = input.questions
				const count = questions && typeof questions === 'object' && !Array.isArray(questions) ? Object.keys(questions).length : 0
				if (count < 1 || count > DECIDE.maxQuestions) {
					throw new Error(`decide takes 1–${DECIDE.maxQuestions} questions as an object of named questions; got ${count}.`)
				}
				const state = input.state
				if (typeof state !== 'string' && (typeof state !== 'object' || state === null)) throw new Error('decide needs state: text or JSON.')
				const length = typeof state === 'string' ? state.length : JSON.stringify(state).length
				if (length > DECIDE.maxStateCharacters) {
					throw new Error(`decide's state is ${length.toLocaleString('en-US')} characters; the limit is ${DECIDE.maxStateCharacters.toLocaleString('en-US')}.`)
				}
				const { model, answers } = await amp.ai.decide({
					threadID: ctx.thread.id,
					state: state as DecisionInput,
					questions: questions as Record<string, DecisionQuestion>,
					...(input.model === undefined ? {} : { model: input.model as DecisionModel }),
				})
				return { model, answers }
			},
		},
	]
}

function readParents(file: string): Record<string, string> {
	try {
		return JSON.parse(readFileSync(file, 'utf8'))
	} catch {
		return {}
	}
}

/** What a script needs from get_thread_status: whether the thread settled, and why. */
function summary(threadID: string, status: unknown) {
	const s = (status ?? {}) as { agentState?: { state?: string; agentError?: unknown }; awaitingUserInput?: unknown }
	const state = s.agentState?.state ?? 'unknown'
	const settled = Boolean(s.awaitingUserInput) || ['idle', 'error', 'cancelled'].includes(state) || state.includes('approval')
	return {
		threadID,
		settled,
		state,
		...(s.awaitingUserInput ? { awaitingUserInput: s.awaitingUserInput } : {}),
		...(s.agentState?.agentError ? { agentError: s.agentState.agentError } : {}),
	}
}

/**
 * Whether a reply calls a tool, so the turn goes on. Amp's messages() leaves stopReason out (seen 2026-12-13), so
 * the tool_use block decides too.
 */
const callsTool = (message: ThreadAssistantMessage): boolean => message.stopReason === 'tool_use' || message.content.some((block) => block.type === 'tool_use')

const textOf = (message: ThreadAssistantMessage): string => message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')

/** The thread's last message when it is an assistant reply, and its newest message either way. */
async function lastReply(thread: PluginThread): Promise<{ reply?: ThreadAssistantMessage; newest?: ThreadMessageID }> {
	const [last] = await thread.messages({ from: 'end', limit: 1 })
	return { reply: last?.role === 'assistant' ? last : undefined, newest: last?.id }
}

/** The messages after `anchor`, oldest first, read back from the end 20 at a time; none when the anchor is gone. */
async function messagesAfter(thread: PluginThread, anchor: ThreadMessageID | undefined): Promise<ThreadMessage[]> {
	const newer: ThreadMessage[] = []
	for (let offset = 0; ; offset += MESSAGE_PAGE) {
		const page = await thread.messages({ from: 'end', offset, limit: MESSAGE_PAGE })
		const at = page.findIndex((message) => message.id === anchor)
		if (at !== -1) return [...page.slice(at + 1), ...newer]
		if (page.length < MESSAGE_PAGE) return []
		newer.unshift(...page)
	}
}

/**
 * Returns the message that ends the helper's turn, by the deadline. waitForResponse resolves the first time the
 * thread goes idle, which can come after a tool call while the turn goes on, as amprpi found. The turn's end is
 * the first reply after that point that doesn't call a tool, read from the transcript, so a prompt sent right after
 * the turn ends can't replace its answer. A stopped turn fails, so its partial text never passes as the answer.
 */
async function finalReply(
	thread: PluginThread,
	first: { reply?: ThreadAssistantMessage; newest?: ThreadMessageID },
	deadline: number,
	ctx: PluginToolContext,
): Promise<ThreadAssistantMessage> {
	let reply = first.reply
	const anchor = reply?.id ?? first.newest
	while (!reply || callsTool(reply)) {
		const left = deadline - Date.now()
		if (left <= 0) throw new Error(`Helper thread ${thread.id} did not finish its turn within timeout_seconds.`)
		await sleep(Math.min(FINAL_POLL_MS, left), ctx.signal)
		if ((await thread.state.get()) === 'error') throw new Error(`Helper thread ${thread.id} ended in an error.`)
		const end = (await messagesAfter(thread, anchor)).find((m): m is ThreadAssistantMessage => m.role === 'assistant' && !callsTool(m))
		if (end) reply = end
	}
	if (reply.stopReason === 'cancelled') throw new Error(`Helper thread ${thread.id}'s turn was stopped before it finished.`)
	return reply
}

/** Waits `ms`, or rejects when the script is stopped. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const done = () => {
			signal.removeEventListener('abort', stop)
			resolve()
		}
		const timer = setTimeout(done, ms)
		const stop = () => {
			clearTimeout(timer)
			reject(signal.reason)
		}
		if (signal.aborted) return stop()
		signal.addEventListener('abort', stop, { once: true })
	})
}
