// Action sequences against the helper tools (tear's layer 1; TDD D10 "A helper must belong to its caller and finish
// the requested turn"). Two calling threads, A and B, start, continue, wait for and stop helpers while the test plays
// the model and Amp: progress, tool calls and results, a brief idle after a tool call, approval pauses, errors, time
// and plugin reloads. After every step the invariants below are checked against what the fake Amp shows, including
// a second look after each refused call. Fixed traces cover the TDD's table; generated traces cover the rest. A
// failure prints LAB_SEED and the shrunk trace; LAB_TRACE='<trace>' replays it.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { mock, test } from 'node:test'
import { type AssistantMessage, callerContext, type FakeThread, load, parse, quiet } from './amp.ts'
import { Random, seeds, shrink, Violation } from './lab.ts'

type Caller = 'A' | 'B'
type ModelEvent = 'progress' | 'tool' | 'blip' | 'resume' | 'final' | 'approval' | 'approve' | 'fail'
export type Action =
	| { do: 'start'; caller: Caller; async?: boolean }
	| { do: 'continue'; caller: Caller; helper: number; async?: boolean }
	| { do: 'wait'; caller: Caller; helper: number }
	| { do: 'stop'; caller: Caller; helper: number }
	| { do: 'abort'; call: number }
	| { do: 'model'; helper: number; event: ModelEvent; text?: string }
	| { do: 'time'; ms: number }
	| { do: 'reload'; keepCache: boolean }

/** Every ws_agent wait uses this timeout, so traces stay short. */
const TIMEOUT_SECONDS = 30
/** The plugin checks a turn that went idle after a tool call once a second; allow one more check. */
const SLACK_MS = 2_000

interface Call {
	n: number
	caller: Caller
	op: 'start' | 'continue' | 'wait' | 'stop'
	async: boolean
	helper?: string
	allowed: boolean
	/** Index of the user prompt whose turn this call waits for, once known. */
	turnFrom?: number
	startedAt: number
	aborted: boolean
	/** Set when the answer came from a turn that called a tool first. */
	afterToolCall?: boolean
	controller: AbortController
	outcome: { status: 'pending' } | { status: 'ok'; value: Record<string, unknown> } | { status: 'rejected'; message: string }
}

/**
 * Runs a trace against a freshly loaded plugin, checking the invariants after each step. Returns every call's
 * outcome. Helpers' replies leave out end_turn and tool_use stop reasons, as live reads do, unless `stopReasons`.
 */
export async function runTrace(trace: Action[], { stopReasons = false } = {}): Promise<Call[]> {
	mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
	const threads = new Map<string, FakeThread>()
	let amp = load({ threads })
	const cacheDirectories = [amp.cacheDirectory]
	const helpers: string[] = []
	const owner = new Map<string, Caller>()
	const known = new Set<string>()
	const calls: Call[] = []
	let markers = 0
	try {
		for (const [step, action] of trace.entries()) {
			const fail = (identity: string, detail: string) => {
				throw new Violation(identity, `step ${step} ${JSON.stringify(action)}: ${detail}`)
			}
			const helperAt = (index: number) => (helpers.length ? (threads.get(helpers[index % helpers.length]) as FakeThread) : undefined)

			if (action.do === 'start' || action.do === 'continue' || action.do === 'wait' || action.do === 'stop') {
				const target = action.do === 'start' ? undefined : helperAt(action.helper)
				if (action.do !== 'start' && !target) continue
				const before = target && { prompts: target.prompts.length, cancels: target.cancels }
				const { controller, ctx } = callerContext(threads, `T-${action.caller}`, { stopReasons })
				const prompted = action.do === 'start' || action.do === 'continue'
				const call: Call = {
					n: calls.length,
					caller: action.caller,
					op: action.do,
					async: 'async' in action && action.async === true,
					helper: target?.id,
					allowed: !target || (owner.get(target.id) === action.caller && known.has(target.id)),
					turnFrom: target && !prompted ? lastPrompt(target) : undefined,
					startedAt: Date.now(),
					aborted: false,
					controller,
					outcome: { status: 'pending' },
				}
				calls.push(call)
				const input =
					action.do === 'stop'
						? { thread: target?.id }
						: { ...(prompted ? { prompt: `P${call.n}` } : {}), ...(target ? { thread: target.id } : {}), ...(call.async ? { mode: 'async' } : {}), timeout_seconds: TIMEOUT_SECONDS }
				amp
					.tool(action.do === 'stop' ? 'ws_agent_stop' : 'ws_agent')
					.execute(input, ctx)
					.then(
						(value) => (call.outcome = { status: 'ok', value: parse(value) }),
						(error: Error) => (call.outcome = { status: 'rejected', message: error.message }),
					)
				await quiet()

				if (action.do === 'start') {
					const created = [...threads.keys()].find((id) => id.startsWith('T-helper-') && !helpers.includes(id))
					if (!created) fail('start-created-no-helper', JSON.stringify(call.outcome))
					const id = created as string
					helpers.push(id)
					owner.set(id, action.caller)
					known.add(id)
					call.helper = id
				}
				const helper = threads.get(call.helper as string) as FakeThread
				if (prompted && call.allowed) call.turnFrom = promptIndex(helper, `P${call.n}`)

				if (!call.allowed) {
					// A refused call must fail, and a second look must show it changed nothing (Executor's re-list).
					if (call.outcome.status !== 'rejected' || !/not a helper/.test(call.outcome.message)) fail('foreign-helper-not-refused', JSON.stringify(call.outcome))
					if (helper.prompts.length !== before?.prompts || helper.cancels !== before?.cancels) fail('refused-call-changed-helper', `${helper.id} prompts ${helper.prompts.length}, cancels ${helper.cancels}`)
				} else {
					if (call.outcome.status === 'rejected' && /not a helper/.test(call.outcome.message)) fail('own-helper-refused', call.outcome.message)
					const sent = helper.prompts.length - (before?.prompts ?? 0)
					if (sent !== (prompted ? 1 : 0)) fail(prompted ? 'prompt-not-sent-once' : 'wait-sent-a-prompt', `${sent} prompts`)
					if (call.op === 'stop' && helper.cancels !== (before?.cancels ?? 0) + 1) fail('stop-did-not-cancel', `${helper.cancels} cancels`)
					if (call.async && call.outcome.status !== 'ok') fail('async-did-not-return', JSON.stringify(call.outcome))
				}
			} else if (action.do === 'abort') {
				const call = calls.filter((c) => c.outcome.status === 'pending')[action.call % Math.max(1, calls.length)]
				if (!call) continue
				call.aborted = true
				call.controller.abort(new Error('script stopped'))
			} else if (action.do === 'model') {
				const helper = helperAt(action.helper)
				if (!helper) continue
				const last = lastAssistant(helper)
				const text = action.text ?? `${action.event.toUpperCase()}${markers++}`
				const midTurn = helper.state === 'running' || (helper.state === 'idle' && last?.stopReason === 'tool_use')
				switch (action.event) {
					case 'progress':
						if (helper.state === 'running') helper.say(text, 'tool_use')
						break
					case 'tool':
						if (helper.state === 'running' && last?.stopReason === 'tool_use') helper.toolResult(text)
						break
					case 'blip':
						if (helper.state === 'running' && last?.stopReason === 'tool_use') helper.set('idle')
						break
					case 'resume':
						if (helper.state === 'idle' && midTurn) helper.set('running')
						break
					case 'final':
						if (helper.state === 'running') helper.say(text, 'end_turn')
						break
					case 'approval':
						if (helper.state === 'running') helper.set('awaiting-approval')
						break
					case 'approve':
						if (helper.state === 'awaiting-approval') helper.set('running')
						break
					case 'fail':
						if (helper.state === 'running' || helper.state === 'awaiting-approval') helper.set('error')
						break
				}
			} else if (action.do === 'time') {
				mock.timers.tick(action.ms)
			} else if (action.do === 'reload') {
				amp = load({ threads, ...(action.keepCache ? { cacheDirectory: amp.cacheDirectory } : {}) })
				cacheDirectories.push(amp.cacheDirectory)
				if (!action.keepCache) known.clear()
			}
			await quiet()
			checkCalls(calls, threads, (identity, detail) => fail(identity, detail))
		}
		// Let every wait reach its timeout, then nothing may still be pending.
		for (let i = 0; i < 4; i++) {
			mock.timers.tick(((TIMEOUT_SECONDS * 1_000 + SLACK_MS) / 2) | 0)
			await quiet()
		}
		checkCalls(calls, threads, (identity, detail) => {
			throw new Violation(identity, `after the trace: ${detail}`)
		})
		return calls
	} finally {
		mock.timers.reset()
		for (const dir of cacheDirectories) rmSync(dir, { recursive: true, force: true })
	}
}

const replyText = (message: AssistantMessage) => message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
const lastAssistant = (thread: FakeThread) => [...thread.transcript].reverse().find((m): m is AssistantMessage => m.role === 'assistant')
const promptIndex = (thread: FakeThread, prompt: string) => thread.transcript.findIndex((m) => m.role === 'user' && m.content[0]?.type === 'text' && m.content[0].text === prompt)
const lastPrompt = (thread: FakeThread) => thread.transcript.findLastIndex((m) => m.role === 'user' && m.content[0]?.type === 'text')

/** The invariants on wait-mode ws_agent calls: only the reply that ends the requested turn counts, and a wait ends by its timeout. */
function checkCalls(calls: Call[], threads: Map<string, FakeThread>, fail: (identity: string, detail: string) => never | void): void {
	for (const call of calls) {
		if (!call.allowed || call.async || call.op === 'stop' || call.helper === undefined) continue
		const helper = threads.get(call.helper) as FakeThread
		// The message that ends the turn the call waits for: the first end_turn or cancelled reply after its prompt.
		const end = helper.transcript.find(
			(m, i): m is AssistantMessage => i > (call.turnFrom ?? -1) && m.role === 'assistant' && m.stopReason !== 'tool_use',
		)
		if (call.outcome.status === 'ok') {
			const text = call.outcome.value.text
			if (call.aborted) fail('stopped-call-succeeded', `call ${call.n} returned ${text}`)
			if (end?.stopReason !== 'end_turn') fail('answer-before-turn-ended', `call ${call.n} returned ${text} on ${helper.id}, whose turn has not ended`)
			else if (text !== replyText(end)) fail('answer-not-the-final-reply', `call ${call.n} returned ${text}, the turn ended with ${replyText(end)}`)
			call.afterToolCall = helper.transcript.some((m, i) => i > (call.turnFrom ?? -1) && m.id < (end?.id ?? 0) && m.role === 'assistant' && m.stopReason === 'tool_use')
		}
		if (call.outcome.status === 'pending' && end?.stopReason === 'end_turn' && Date.now() - Math.max(call.startedAt, Date.parse(end.createdAt)) > SLACK_MS) {
			fail('finished-answer-not-returned', `call ${call.n} still waits; ${helper.id} ended with ${replyText(end)}`)
		}
		if (call.outcome.status === 'pending' && Date.now() - call.startedAt > TIMEOUT_SECONDS * 1_000 + SLACK_MS) {
			fail('wait-outlived-its-timeout', `call ${call.n} pending after ${Date.now() - call.startedAt} ms`)
		}
	}
}

/** Each call's outcome in a short form a fixed trace can assert. */
const outcomes = (calls: Call[]) =>
	calls.map((c) =>
		c.outcome.status === 'ok'
			? `${c.caller} ${c.op}: ${'text' in c.outcome.value ? c.outcome.value.text : (c.outcome.value.state ?? 'started')}`
			: c.outcome.status === 'rejected'
				? `${c.caller} ${c.op}: ${/not a helper/.test(c.outcome.message) ? 'refused' : 'failed'}`
				: `${c.caller} ${c.op}: pending`,
	)

test('ownership: B cannot wait for, continue or stop A\'s helper; A keeps its answer and B keeps its own helper', async () => {
	const calls = await runTrace([
		{ do: 'start', caller: 'A', async: true },
		{ do: 'model', helper: 0, event: 'final', text: 'A-ANSWER' },
		{ do: 'start', caller: 'B', async: true },
		{ do: 'model', helper: 1, event: 'final', text: 'B-ANSWER' },
		{ do: 'wait', caller: 'B', helper: 0 },
		{ do: 'continue', caller: 'B', helper: 0 },
		{ do: 'continue', caller: 'B', helper: 0, async: true },
		{ do: 'stop', caller: 'B', helper: 0 },
		{ do: 'wait', caller: 'A', helper: 0 },
		{ do: 'wait', caller: 'B', helper: 1 },
		{ do: 'stop', caller: 'B', helper: 1 },
	])
	assert.deepEqual(outcomes(calls), [
		'A start: started',
		'B start: started',
		'B wait: refused',
		'B continue: refused',
		'B continue: refused',
		'B stop: refused',
		'A wait: A-ANSWER',
		'B wait: B-ANSWER',
		'B stop: idle',
	])
})

test('ownership: a reload keeps it, and a lost record refuses even the starter', async () => {
	const calls = await runTrace([
		{ do: 'start', caller: 'A', async: true },
		{ do: 'model', helper: 0, event: 'final', text: 'FIRST' },
		{ do: 'reload', keepCache: true },
		{ do: 'continue', caller: 'A', helper: 0, async: true },
		{ do: 'model', helper: 0, event: 'final', text: 'SECOND' },
		{ do: 'wait', caller: 'A', helper: 0 },
		{ do: 'reload', keepCache: false },
		{ do: 'wait', caller: 'A', helper: 0 },
		{ do: 'stop', caller: 'A', helper: 0 },
	])
	assert.deepEqual(outcomes(calls), ['A start: started', 'A continue: started', 'A wait: SECOND', 'A wait: refused', 'A stop: refused'])
})

test('completion: a continued turn returns NEW once, after progress, two tool calls and idle moments between them', async () => {
	const calls = await runTrace([
		{ do: 'start', caller: 'A' },
		{ do: 'model', helper: 0, event: 'final', text: 'OLD' },
		{ do: 'continue', caller: 'A', helper: 0 },
		{ do: 'model', helper: 0, event: 'progress', text: 'Looking' },
		{ do: 'model', helper: 0, event: 'tool', text: 'DATA' },
		{ do: 'model', helper: 0, event: 'blip' },
		{ do: 'time', ms: 3_000 },
		{ do: 'wait', caller: 'A', helper: 0 },
		{ do: 'model', helper: 0, event: 'resume' },
		{ do: 'model', helper: 0, event: 'progress', text: 'Checking again' },
		{ do: 'model', helper: 0, event: 'blip' },
		{ do: 'time', ms: 3_000 },
		{ do: 'model', helper: 0, event: 'resume' },
		{ do: 'time', ms: 3_000 },
		{ do: 'model', helper: 0, event: 'final', text: 'NEW' },
		{ do: 'time', ms: 2_000 },
	])
	assert.deepEqual(outcomes(calls), ['A start: OLD', 'A continue: NEW', 'A wait: NEW'])
})

test('completion: a turn longer than one page of messages still returns its own final reply', async () => {
	const steps: Action[] = Array.from({ length: 15 }, (_, i): Action[] => [
		{ do: 'model', helper: 0, event: 'progress', text: `STEP${i}` },
		{ do: 'model', helper: 0, event: 'tool', text: `DATA${i}` },
		{ do: 'model', helper: 0, event: 'blip' },
		{ do: 'time', ms: 1_000 },
		{ do: 'model', helper: 0, event: 'resume' },
	]).flat()
	const calls = await runTrace([
		{ do: 'start', caller: 'A' },
		{ do: 'model', helper: 0, event: 'final', text: 'OLD' },
		{ do: 'continue', caller: 'A', helper: 0 },
		...steps,
		{ do: 'model', helper: 0, event: 'final', text: 'LONG-NEW' },
		{ do: 'continue', caller: 'A', helper: 0, async: true },
		{ do: 'time', ms: 2_000 },
	])
	assert.deepEqual(outcomes(calls), ['A start: OLD', 'A continue: LONG-NEW', 'A continue: started'])
})

test('completion: a turn that finished before the caller waits returns at once, without another turn', async () => {
	const calls = await runTrace([
		{ do: 'start', caller: 'A', async: true },
		{ do: 'model', helper: 0, event: 'progress' },
		{ do: 'model', helper: 0, event: 'final', text: 'DONE-EARLY' },
		{ do: 'wait', caller: 'A', helper: 0 },
	])
	assert.deepEqual(outcomes(calls), ['A start: started', 'A wait: DONE-EARLY'])
})

test('completion: after an approval pause only the final reply counts; an error, a timeout, a stop or a stopped script fail the wait', async () => {
	const calls = await runTrace([
		{ do: 'start', caller: 'A' },
		{ do: 'model', helper: 0, event: 'progress', text: 'NEEDS-APPROVAL' },
		{ do: 'model', helper: 0, event: 'approval' },
		{ do: 'time', ms: 5_000 },
		{ do: 'model', helper: 0, event: 'approve' },
		{ do: 'model', helper: 0, event: 'final', text: 'APPROVED' },

		{ do: 'continue', caller: 'A', helper: 0 },
		{ do: 'model', helper: 0, event: 'fail' },

		{ do: 'start', caller: 'A' },
		{ do: 'model', helper: 1, event: 'progress' },
		{ do: 'model', helper: 1, event: 'blip' },
		{ do: 'time', ms: 40_000 },

		{ do: 'start', caller: 'A' },
		{ do: 'stop', caller: 'A', helper: 2 },

		{ do: 'start', caller: 'A' },
		{ do: 'abort', call: 0 },
	])
	assert.deepEqual(outcomes(calls), ['A start: APPROVED', 'A continue: failed', 'A start: failed', 'A start: failed', 'A stop: idle', 'A start: failed'])
})

/** Picks a next step from what the fake Amp shows now, as tear's choices read the real app. */
function generate(random: Random, length: number): Action[] {
	const callers: Caller[] = ['A', 'B']
	const events: ModelEvent[] = ['progress', 'tool', 'blip', 'resume', 'final', 'final', 'approval', 'approve', 'fail']
	return Array.from({ length }, (): Action => {
		const roll = random.int(20)
		const caller = random.pick(callers)
		const helper = random.int(4)
		if (roll < 3) return { do: 'start', caller, async: random.bool() }
		if (roll < 5) return { do: 'continue', caller, helper, async: random.bool() }
		if (roll < 7) return { do: 'wait', caller, helper }
		if (roll < 8) return { do: 'stop', caller, helper }
		if (roll < 9) return { do: 'abort', call: random.int(8) }
		if (roll < 10) return { do: 'reload', keepCache: random.int(4) !== 0 }
		if (roll < 12) return { do: 'time', ms: random.pick([500, 1_000, 3_000, 15_000, 31_000]) }
		return { do: 'model', helper, event: random.pick(events) }
	})
}

const identityOf = async (trace: Action[], stopReasons: boolean, reached?: Set<string>): Promise<string | null> => {
	try {
		for (const call of await runTrace(trace, { stopReasons })) reached?.add(covered(call))
		return null
	} catch (error) {
		return error instanceof Violation ? error.identity : `crash: ${String(error)}`
	}
}

/** What a call exercised, for the coverage check: operation, whose helper, and how it ended. */
const covered = (call: Call) =>
	`${call.op}${call.async ? ' async' : ''} ${call.allowed ? 'own' : 'foreign'} ${call.outcome.status === 'ok' ? (call.afterToolCall ? 'answered after a tool call' : 'ok') : call.outcome.status === 'rejected' ? (/not a helper/.test(call.outcome.message) ? 'refused' : 'failed') : 'pending'}`

/** Every case the generated sequences must reach; a run that misses one proves nothing about it. */
const REQUIRED = [
	'start own ok',
	'start own answered after a tool call',
	'start own failed',
	'start async own ok',
	'continue own answered after a tool call',
	'continue own failed',
	'continue async own ok',
	'continue foreign refused',
	'continue async foreign refused',
	'wait own ok',
	'wait own answered after a tool call',
	'wait own failed',
	'wait foreign refused',
	'stop own ok',
	'stop foreign refused',
]

test('generated sequences keep every helper with its caller and return only the reply that ends the turn', async () => {
	const replay = process.env.LAB_TRACE
	// Odd seeds read replies with their stop reasons, even seeds without them, as live reads return them.
	const withStopReasons = (seed: number) => process.env.LAB_STOP_REASONS ? process.env.LAB_STOP_REASONS === '1' : seed % 2 === 1
	const runs = replay ? [{ seed: Number(process.env.LAB_SEED ?? 0), trace: JSON.parse(replay) as Action[] }] : seeds(150).map((seed) => ({ seed, trace: generate(new Random(seed), 40) }))
	const reached = new Set<string>()
	for (const { seed, trace } of runs) {
		const stopReasons = withStopReasons(seed)
		const identity = await identityOf(trace, stopReasons, reached)
		if (identity === null) continue
		const shrunk = await shrink(trace, identity, (candidate) => identityOf(candidate, stopReasons))
		let detail = ''
		try {
			await runTrace(shrunk, { stopReasons })
		} catch (error) {
			detail = String(error)
		}
		assert.fail(`${identity}, LAB_SEED=${seed}\n${detail}\nReplay: LAB_STOP_REASONS=${stopReasons ? 1 : 0} LAB_TRACE='${JSON.stringify(shrunk)}'`)
	}
	if (!replay) assert.deepEqual(REQUIRED.filter((label) => !reached.has(label)), [], 'cases the generated sequences never reached')
})
