// The fake Amp the tests load the plugin against. Amp is the plugin's only external boundary, so this is the only
// stand-in (tear: "reduce mocking to external boundaries"): the plugin's own code runs as shipped. FakeThread
// follows the documented PluginThread contract in @ampcode/plugin, plus one behavior amprpi observed live: a turn
// can go idle for a moment after a tool call and then continue. The test decides every event and its order.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CreateAgentConfig, PluginAgentModeDefinition, PluginAPI, PluginToolContext, PluginToolDefinition, ThreadState } from '@ampcode/plugin'
import plugin, { type Schema } from '../index.ts'

export type Tool = PluginToolDefinition & { inputSchema: Schema }

/** Lets microtasks and setImmediate callbacks run until the plugin has nothing left to do without time passing. */
export async function quiet(): Promise<void> {
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

export interface AssistantMessage {
	id: number
	role: 'assistant'
	createdAt: string
	stopReason?: 'end_turn' | 'tool_use' | 'cancelled'
	content: ({ type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> })[]
}
type Message = AssistantMessage | { id: number; role: 'user'; createdAt: string; content: { type: 'text' | 'tool_result'; text: string }[] }

/** Message times follow the test's clock. */
const now = () => new Date().toISOString()

interface Waiter {
	active: boolean
	resolve: (message: AssistantMessage) => void
	reject: (error: Error) => void
	timer: ReturnType<typeof setTimeout>
}

/** A thread as Amp exposes it to a plugin. Its state changes only when the test or the plugin acts on it. */
export class FakeThread {
	readonly id: string
	state: ThreadState = 'idle'
	transcript: Message[] = []
	prompts: string[] = []
	cancels = 0
	private waiters: Waiter[] = []

	/**
	 * Whether reads include end_turn and tool_use stop reasons. Live messages() reads left them out (2026-12-13), so
	 * the plugin must also tell a tool call by its tool_use block. A cancelled reply keeps its documented reason.
	 */
	readonly stopReasons: boolean

	constructor(id: string, { stopReasons = false }: { stopReasons?: boolean } = {}) {
		this.id = id
		this.stopReasons = stopReasons
	}

	/** A message as Amp returns it to the plugin. */
	private read<M extends Message>(message: M): M {
		if (this.stopReasons || message.role !== 'assistant' || message.stopReason === 'cancelled') return message
		const { stopReason, ...rest } = message
		return rest as M
	}

	readonly stateStream = { get: async () => this.state }

	/**
	 * Amp: waits for the current or next turn to finish, that is until the thread has been running (or awaiting
	 * approval) and returns to idle; rejects on error or timeout.
	 */
	waitForResponse({ timeoutMs = 600_000 }: { timeoutMs?: number } = {}): Promise<AssistantMessage> {
		return new Promise((resolve, reject) => {
			const waiter: Waiter = {
				active: this.state === 'running' || this.state === 'awaiting-approval',
				resolve,
				reject,
				timer: setTimeout(() => this.settle(waiter, () => reject(new Error(`waitForResponse timed out after ${timeoutMs} ms`))), timeoutMs),
			}
			this.waiters.push(waiter)
		})
	}

	async appendUserMessage(message: { content: string }): Promise<void> {
		this.prompts.push(message.content)
		this.transcript.push({ id: this.transcript.length, role: 'user', createdAt: now(), content: [{ type: 'text', text: message.content }] })
		this.set('running')
	}

	/** Amp: stops the current turn. A running turn ends with a cancelled message; an idle thread is unchanged. */
	async cancel(): Promise<void> {
		this.cancels++
		if (this.state === 'running' || this.state === 'awaiting-approval') {
			this.transcript.push({ id: this.transcript.length, role: 'assistant', createdAt: now(), stopReason: 'cancelled', content: [{ type: 'text', text: 'CANCELLED' }] })
			this.set('idle')
		}
	}

	/** Amp: up to 20 messages, oldest first, counted back from the end by `offset`. */
	async messages({ offset = 0, limit = 10 }: { from?: 'end'; offset?: number; limit?: number } = {}): Promise<Message[]> {
		const end = this.transcript.length - offset
		return this.transcript.slice(Math.max(0, end - Math.min(limit, 20)), Math.max(0, end)).map((message) => this.read(message))
	}

	// Events the test drives, standing in for the model and Amp.

	/** The model writes text and ends its message, either calling a tool or ending the turn. */
	say(text: string, stopReason: 'tool_use' | 'end_turn'): void {
		const call = { type: 'tool_use' as const, id: `call-${this.transcript.length}`, name: 'shell_command', input: {} }
		this.transcript.push({ id: this.transcript.length, role: 'assistant', createdAt: now(), stopReason, content: [{ type: 'text', text }, ...(stopReason === 'tool_use' ? [call] : [])] })
		if (stopReason === 'end_turn') this.set('idle')
	}
	/** A tool result arrives in the turn. */
	toolResult(text: string): void {
		this.transcript.push({ id: this.transcript.length, role: 'user', createdAt: now(), content: [{ type: 'tool_result', text }] })
	}
	set(state: ThreadState): void {
		this.state = state
		for (const waiter of [...this.waiters]) {
			if (state === 'running' || state === 'awaiting-approval') waiter.active = true
			else if (state === 'error') this.settle(waiter, () => waiter.reject(new Error(`thread ${this.id} entered error`)))
			else if (state === 'idle' && waiter.active) {
				const last = [...this.transcript].reverse().find((m): m is AssistantMessage => m.role === 'assistant')
				if (last) this.settle(waiter, () => waiter.resolve(this.read(last)))
			}
		}
	}

	private settle(waiter: Waiter, done: () => void): void {
		if (!this.waiters.includes(waiter)) return
		this.waiters = this.waiters.filter((w) => w !== waiter)
		clearTimeout(waiter.timer)
		done()
	}
}

/** The plugin's view of a FakeThread: `state` is the stream, as in PluginThread. */
const asPluginThread = (thread: FakeThread) =>
	new Proxy(thread, {
		get: (target, key) => {
			if (key === 'state') return target.stateStream
			const value = Reflect.get(target, key, target)
			return typeof value === 'function' ? value.bind(target) : value
		},
	})

export interface Amp {
	tools: Map<string, Tool>
	tool: (name: string) => Tool
	agents: CreateAgentConfig[]
	modes: PluginAgentModeDefinition[]
	instructions: string
	cacheDirectory: string
	threads: Map<string, FakeThread>
}

/** Loads the plugin against a fake PluginAPI. Pass the same cache directory and threads to simulate a reload. */
export function load({
	cacheDirectory = mkdtempSync(path.join(os.tmpdir(), 'codemode-only-')),
	threads = new Map<string, FakeThread>(),
	decide,
}: { cacheDirectory?: string; threads?: Map<string, FakeThread>; decide?: (request: unknown) => Promise<unknown> } = {}): Amp {
	const tools = new Map<string, Tool>()
	const agents: CreateAgentConfig[] = []
	const modes: PluginAgentModeDefinition[] = []
	const amp = {
		system: { cacheDirectory },
		threads: {
			get: (id: string) => {
				const thread = threads.get(id)
				assert.ok(thread, `Amp has no thread ${id}`)
				return asPluginThread(thread)
			},
		},
		ai: { decide },
		registerTool: (definition: Tool) => (tools.set(definition.name, definition), { unsubscribe() {} }),
		createAgent: (config: CreateAgentConfig) => (agents.push(config), { definition: { kind: 'agent-definition', ...config } }),
		registerAgentMode: (definition: PluginAgentModeDefinition) => (modes.push(definition), { unsubscribe() {} }),
	}
	plugin(amp as unknown as PluginAPI)
	const tool = (name: string) => {
		const found = tools.get(name)
		assert.ok(found, `no tool ${name}`)
		return found
	}
	return { tools, tool, agents, modes, instructions: agents[0]?.instructions ?? '', cacheDirectory, threads }
}

/** A tool context whose tools.call records each call and answers with `reply`. */
export function toolsContext(reply: (name: string, input: Record<string, unknown>) => unknown) {
	const calls: { name: string; input: Record<string, unknown> }[] = []
	const tools = { call: async (name: string, input: Record<string, unknown>) => (calls.push({ name, input }), reply(name, input)) }
	return { calls, ctx: { tools, signal: new AbortController().signal } as unknown as PluginToolContext }
}

/**
 * The context of a code_exec call in thread `caller`. Its agent creates helper threads into `threads`, numbered
 * T-helper-1, 2, ...; `created` records the options each was created with.
 */
export function callerContext(threads: Map<string, FakeThread>, caller: string, { stopReasons = false } = {}) {
	const controller = new AbortController()
	const created: unknown[] = []
	const thread = {
		id: caller,
		agent: async () => ({
			createThread: async (options: unknown) => {
				created.push(options)
				const helper = new FakeThread(`T-helper-${threads.size + 1}`, { stopReasons })
				threads.set(helper.id, helper)
				return asPluginThread(helper)
			},
		}),
	}
	return { controller, created, ctx: { thread, signal: controller.signal } as unknown as PluginToolContext }
}

export const parse = (result: unknown) => JSON.parse(result as string)
