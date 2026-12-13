// Generated inputs for the plugin's pure rules (tear's layer 2): the tool catalog's budget and the settled rule
// ws_wait_threads applies to a status. Expected results come from the rule as TDD D5 and PRD D7 state it, not from
// the plugin's code. A failure prints LAB_SEED and the shrunk input.
import { test } from 'node:test'
import { type CatalogTool, catalog } from '../index.ts'
import { load, parse, toolsContext } from './amp.ts'
import { property, type Random, Violation } from './lab.ts'

/** A short line's cost on Opus: characters ÷ 2.5, rounded up (TDD D5). */
const opusTokens = (line: string) => Math.ceil(line.length / 2.5)

function randomTool(random: Random, index: number): CatalogTool {
	const properties: Record<string, { type: string }> = {}
	for (let i = 0; i < random.int(4); i++) properties[`p${i}`] = { type: random.pick(['string', 'number', 'boolean']) }
	const rule = `Rule ${index}${'.'.repeat(random.int(120))}`
	return { name: `t${index}`, schema: { type: 'object', properties }, rule, ...(random.int(6) === 0 ? { full: `t${index}(input: {}): Promise<unknown>` } : {}) }
}

test('catalog: every tool is listed or named, the lines fit the budget cheapest first, and nothing that fits is left out', async () => {
	await property('catalog', {
		runs: 300,
		generate: (random) => ({ setting: random.int(400), list: Array.from({ length: random.int(12) }, (_, i) => randomTool(random, i)) }),
		check: (budget, tools) => {
			const out = catalog(tools, budget).split('\n')
			if (out[0] !== 'Functions in "plugins":') throw new Violation('header', out[0])
			for (const tool of tools.filter((t) => t.full)) if (!out.includes(tool.full as string)) throw new Violation('full-missing', tool.name)

			const listed = out.filter((line) => line.startsWith('- '))
			const omittedLine = out.find((line) => line.startsWith('Tools scripts can call: '))
			const omitted = omittedLine ? omittedLine.slice('Tools scripts can call: '.length).split(', ') : []
			const short = tools.filter((t) => !t.full)
			for (const tool of short) {
				const shown = listed.filter((line) => line.startsWith(`- ${tool.name}(`)).length + omitted.filter((name) => name === tool.name).length
				if (shown !== 1) throw new Violation('listed-or-named-once', `${tool.name} appears ${shown} times`)
			}
			const costs = listed.map(opusTokens)
			const spent = costs.reduce((sum, cost) => sum + cost, 0)
			if (spent > budget) throw new Violation('over-budget', `${spent} > ${budget}`)
			if (costs.some((cost, i) => i > 0 && cost < costs[i - 1])) throw new Violation('not-cheapest-first', costs.join(','))
			const lineOf = (name: string) => {
				const tool = short.find((t) => t.name === name) as CatalogTool
				return opusTokens(`- ${name}(${lineType(tool)}): ${tool.rule}`)
			}
			const cheapestOmitted = Math.min(...omitted.map(lineOf))
			if (omitted.length && spent + cheapestOmitted <= budget) throw new Violation('left-out-a-fitting-tool', `${spent} + ${cheapestOmitted} <= ${budget}`)
			if (omitted.length && Math.max(...costs) > cheapestOmitted) throw new Violation('dropped-a-cheaper-tool', `${Math.max(...costs)} > ${cheapestOmitted}`)
		},
	})
})

/** The short line's type for the generated schemas: only optional primitives. */
const lineType = (tool: CatalogTool) => {
	const fields = Object.entries(tool.schema.properties ?? {}).map(([name, field]) => `${name}?: ${field.type}`)
	return fields.length ? `{ ${fields.join('; ')} }` : 'object'
}

const STATES = ['idle', 'running', 'error', 'awaiting-approval', 'cancelled', 'unknown-new-state'] as const

test('ws_wait_threads: a thread is settled exactly when it is idle, in error, awaiting approval, cancelled or asking its owner', async () => {
	const { tool } = load()
	await property('settled', {
		runs: 40,
		generate: (random) => ({
			setting: null,
			list: Array.from({ length: 1 + random.int(5) }, (_, i) => ({
				thread: `T-${i}`,
				state: random.pick(STATES),
				question: random.int(3) === 0,
			})),
		}),
		check: async (_setting, threads) => {
			if (threads.length === 0) return
			const status = (t: (typeof threads)[number]) => ({ agentState: { state: t.state }, ...(t.question ? { awaitingUserInput: { method: 'ui.input' } } : {}) })
			const { ctx } = toolsContext((_name, input) => status(threads.find((t) => t.thread === input.thread) as (typeof threads)[number]))
			const result = parse(await tool('ws_wait_threads').execute({ threads: threads.map((t) => t.thread), timeout_seconds: 0.001 }, ctx))
			for (const [i, t] of threads.entries()) {
				const expected = t.question || ['idle', 'error', 'awaiting-approval', 'cancelled'].includes(t.state)
				if (result.threads[i].settled !== expected) throw new Violation('settled-rule', `${JSON.stringify(t)} settled=${result.threads[i].settled}`)
				if (Boolean(result.threads[i].awaitingUserInput) !== t.question) throw new Violation('question-dropped', JSON.stringify(t))
			}
			if (result.allSettled !== threads.every((t) => t.question || ['idle', 'error', 'awaiting-approval', 'cancelled'].includes(t.state))) {
				throw new Violation('all-settled', JSON.stringify(result))
			}
		},
	})
})
