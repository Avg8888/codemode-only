// Fixed examples (tear's layer 3): registration, schemas and their drift from Amp, forwarding, the four modes, the
// instructions, the skills list and its script, ws_wait_threads and decide. Helper sequences are in helpers.test.ts,
// generated inputs in properties.test.ts, and breaks.test.ts proves each check fails on a planted bug.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { PluginToolContext } from '@ampcode/plugin'
import { type CatalogTool, catalog, skillsBlock, VARIANTS } from '../index.ts'
import { load, parse, quiet, toolsContext } from './amp.ts'

const PLUGIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const saved = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'native-schemas.json'), 'utf8'))

/** PRD D4's wrappers and the built-in each one calls, written out independently of the plugin's table. */
const WRAPPED: Record<string, string> = {
	ws_shell: 'shell_command',
	ws_read: 'Read',
	ws_edit: 'edit_file',
	ws_create_file: 'create_file',
	ws_web_search: 'web_search',
	ws_read_web_page: 'read_web_page',
	ws_view_media: 'view_media',
	ws_painter: 'painter',
	ws_skill: 'skill',
	ws_send_thread_message: 'send_thread_message',
	ws_create_thread: 'create_thread',
	ws_set_thread_status: 'set_thread_status',
	ws_artifact: 'artifact',
	ws_mac_shell: 'mac_shell',
	ws_mac_read_file: 'mac_read_file',
	ws_mac_write_file: 'mac_write_file',
	ws_mac_download: 'mac_download',
	ws_load_prompt: 'load_prompt',
	ws_subagent_stop: 'subagent_stop',
	ws_app_store_connect: 'app_store_connect',
	ws_app_store_connect_subscriptions: 'app_store_connect_subscriptions',
}
const MACHINE_SIDE = ['shell_command', 'edit_file', 'create_file', 'web_search', 'read_web_page', 'skill', 'mac_shell', 'mac_read_file', 'mac_write_file', 'mac_download']
const DECLARED = ['code_exec', 'tool_search', 'Task', 'read_thread', 'mac_sidecar', 'manage_amp', 'shell_command', 'shell_command_status', 'shell_command_kill']

test('registration: the 21 wrappers and the four own tools, all deferred', () => {
	const { tools } = load()
	assert.deepEqual([...tools.keys()].sort(), [...Object.keys(WRAPPED), 'ws_agent', 'ws_agent_stop', 'ws_wait_threads', 'decide'].sort())
	for (const tool of tools.values()) assert.equal(tool.defer, true, tool.name)
})

test('schemas: each wrapper has the saved properties and required inputs and lets other inputs through', () => {
	const { tool } = load()
	assert.deepEqual(Object.keys(saved.tools).sort(), Object.values(WRAPPED).sort())
	for (const [name, target] of Object.entries(WRAPPED)) {
		const schema = tool(name).inputSchema
		assert.deepEqual(schema.properties, saved.tools[target].inputSchema.properties, name)
		assert.deepEqual(schema.required, saved.tools[target].inputSchema.required, name)
		assert.equal(schema.additionalProperties, true, name)
	}
})

test('schemas: a description starts with the key rule, then names where Amp\'s text came from', () => {
	const { tool } = load()
	assert.match(tool('ws_edit').description, /^Replaces exact text in an existing file at an absolute path\.\n\nAmp's edit_file description \(amp tools show --json\):\nMake edits to a text file\./)
	assert.match(tool('ws_artifact').description, /\n\nAmp's artifact description \(tool_describe\(amp\.artifact\)\):\nAn artifact is a page/)
})

test('drift: the saved machine-side entries equal amp tools show --json', { skip: spawnSync('amp', ['--version']).status !== 0 && 'no amp CLI' }, async () => {
	const run = promisify(execFile)
	for (const name of MACHINE_SIDE) {
		const shown = JSON.parse((await run('amp', ['tools', 'show', name, '--json'])).stdout)
		assert.equal(saved.tools[name].source, 'amp tools show --json', name)
		assert.equal(saved.tools[name].description, shown.description, name)
		assert.deepEqual(saved.tools[name].inputSchema, shown.inputSchema, name)
	}
})

test('forwarding: a wrapper calls its built-in with the input unchanged, including inputs its schema lacks', async () => {
	const { tool } = load()
	const { calls, ctx } = toolsContext(() => 'file contents')
	const input = { path: '/repo/a.ts', read_range: [1, 20], unknown_new_input: { nested: true } }
	assert.equal(await tool('ws_read').execute(input, ctx), 'file contents')
	assert.deepEqual(calls, [{ name: 'Read', input: { path: '/repo/a.ts', read_range: [1, 20], unknown_new_input: { nested: true } } }])
})

test('forwarding: an object result comes back as JSON, and a failed call rejects with Amp\'s error', async () => {
	const { tool } = load()
	assert.equal(await tool('ws_shell').execute({ command: 'echo hi' }, toolsContext(() => ({ output: 'hi', exitCode: 0 })).ctx), '{"output":"hi","exitCode":0}')
	const failing = toolsContext(() => Promise.reject(new Error('Invalid discriminator value')))
	await assert.rejects(tool('ws_artifact').execute({ action: 'nope' }, failing.ctx), /Invalid discriminator value/)
})

test('modes: the static @amp-agent-mode comments match VARIANTS', () => {
	const source = readFileSync(path.join(PLUGIN_DIR, 'index.ts'), 'utf8')
	const comments = [...source.matchAll(/^\/\/ @amp-agent-mode (.+)$/gm)].map((match) => JSON.parse(match[1]))
	assert.deepEqual(comments, VARIANTS.map((v) => ({ key: v.key, label: `codemode-only · ${v.family}` })))
})

test('modes: one per model; Opus and Fable compact at 400,000, Astra and Sol at 272,000', () => {
	const { agents, modes } = load()
	assert.deepEqual(
		modes.map((mode, i) => [mode.key, agents[i].model, agents[i].compactionThresholdTokens, agents[i].display?.label]),
		[
			['codemode-only-opus', 'anthropic/claude-opus-5-5', 400_000, 'codemode-only · Opus'],
			['codemode-only-fable', 'anthropic/claude-fable-5-2', 400_000, 'codemode-only · Fable'],
			['codemode-only-astra', 'openai/gpt-6.3-astra', 272_000, 'codemode-only · Astra'],
			['codemode-only-sol', 'openai/gpt-6.2-sol', 272_000, 'codemode-only · Sol'],
		],
	)
	assert.match(modes[2].description ?? '', / Runs openai\/gpt-6\.3-astra\.$/)
})

test('modes: differ only in model, threshold, label and description, and declare exactly the nine tools', () => {
	const { agents, modes } = load()
	const shared = agents.map(({ model, compactionThresholdTokens, display, ...rest }) => ({ ...rest, color: display?.color }))
	for (const config of shared) assert.deepEqual(config, shared[0])
	const shapes = modes.map(({ key, description, agent, ...rest }) => rest)
	for (const shape of shapes) assert.deepEqual(shape, shapes[0])
	assert.deepEqual(agents[0].tools, { include: DECLARED })
	assert.equal('reasoningEffort' in agents[0], false)
})

test('instructions: the tool choice, then the skills list, then read, edit and create file in full and short lines', () => {
	const skills = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'skills.json'), 'utf8'))
	const { instructions } = load()
	assert.ok(instructions.startsWith('You reach every workspace tool through code_exec.'))
	assert.ok(instructions.includes(`\n\n${skillsBlock(skills)}\n\nFunctions in "plugins":\n/**\n * Reads a file or lists a directory at an absolute path.\n`))
	for (const name of ['ws_read', 'ws_edit', 'ws_create_file']) assert.ok(instructions.includes(`\n${name}(input: {\n`), name)
	assert.ok(instructions.includes('\n- ws_skill({ name: string; arguments?: string }): Loads an Amp skill by name, as /askill:<name> asks.'))
	assert.ok(!instructions.includes('Tools scripts can call:'), 'every tool fits the budget today')
	assert.ok(skills.some((skill: { name: string }) => skill.name === 'typesafe-ai'), 'typesafe-ai is listed, so the model loads it before decide (PRD D9)')
})

test('instructions: an over-budget catalog lists the cheapest lines and names the rest', () => {
	// Costs at characters ÷ 2.5, rounded up: small 13, mid 16, big 20.
	const tools: CatalogTool[] = [
		{ name: 'big', schema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' }, c: { type: 'string' } }, required: ['a', 'b', 'c'] }, rule: 'Large.' },
		{ name: 'small', schema: { type: 'object', properties: { a: { type: 'number' } } }, rule: 'Small.' },
		{ name: 'mid', schema: { type: 'object', properties: { a: { enum: ['x', 'y'] } }, required: ['a'] }, rule: 'Middle sized.' },
		{ name: 'core', schema: { type: 'object' }, rule: 'Core.', full: 'core(input: {}): Promise<unknown>' },
	]
	assert.equal(catalog(tools, 32), ['Functions in "plugins":', 'core(input: {}): Promise<unknown>', '- small({ a?: number }): Small.', '- mid({ a: "x" | "y" }): Middle sized.', 'Tools scripts can call: big'].join('\n'))
})

test('skills: the block is PRD D11\'s text, one line per skill', () => {
	assert.equal(
		skillsBlock([
			{ name: 'typesafe-ai', description: 'Load once before the first decide call.' },
			{ name: 'writing-for-agents', description: 'Write text a model reads.' },
		]),
		`The following skills provide specialized instructions for specific tasks.
Load a skill's file when the task matches its description.
When the user writes /skill:<name>, load that skill from Executor before acting with executor.skills({ app: "global-skills", name }).
When the user writes /askill:<name>, load that Amp skill before acting with plugins.ws_skill({ name }).

Available skills:
- typesafe-ai (Executor app global-skills): Load once before the first decide call.
- writing-for-agents (Executor app global-skills): Write text a model reads.`,
	)
})

/** Runs build-skills-list in a temporary repository holding these SKILL.md files. */
function buildSkillsList(skills: Record<string, string>) {
	const root = mkdtempSync(path.join(os.tmpdir(), 'codemode-only-skills-'))
	const dir = path.join(root, 'plugins/amp/codemode-only')
	mkdirSync(dir, { recursive: true })
	copyFileSync(path.join(PLUGIN_DIR, 'build-skills-list'), path.join(dir, 'build-skills-list'))
	for (const [name, content] of Object.entries(skills)) {
		mkdirSync(path.join(root, 'global-skills', name), { recursive: true })
		writeFileSync(path.join(root, 'global-skills', name, 'SKILL.md'), content)
	}
	const result = spawnSync('bash', [path.join(dir, 'build-skills-list')], { encoding: 'utf8' })
	const out = path.join(dir, 'skills.json')
	return { ...result, written: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null }
}

test('skills script: lists unflagged skills by name and skips disable-model-invocation: true', () => {
	const result = buildSkillsList({
		zeta: "---\nname: zeta\ndescription: 'Last skill: wrapped\n  over two lines.'\ndisable-model-invocation: false\n---\n# Zeta\n",
		alpha: '---\nname: alpha\ndescription: First skill.\n---\n# Alpha\n',
		hidden: '---\nname: hidden\ndescription: User only.\ndisable-model-invocation: true\n---\n# Hidden\n',
	})
	assert.deepEqual([result.status, result.stdout], [0, 'changed\n'])
	assert.deepEqual(result.written, [
		{ name: 'alpha', description: 'First skill.' },
		{ name: 'zeta', description: 'Last skill: wrapped over two lines.' },
	])
})

test('skills script: writes nothing when a listed skill has no description', () => {
	const result = buildSkillsList({ alpha: '---\nname: alpha\ndescription: First skill.\n---\n', broken: '---\nname: broken\n---\n# No description\n' })
	assert.equal(result.status, 1)
	assert.match(result.stderr, /broken\/SKILL\.md: no description/)
	assert.equal(result.written, null)
})

test('ws_wait_threads: idle, error, awaiting approval, cancelled and a question for the owner all settle', async () => {
	const { tool } = load()
	const statuses: Record<string, unknown> = {
		'T-idle': { agentState: { state: 'idle' } },
		'T-error': { agentState: { state: 'error', agentError: { message: 'rate limited' } } },
		'T-approval': { agentState: { state: 'awaiting-approval' } },
		'T-cancelled': { agentState: { state: 'cancelled' } },
		'T-question': { agentState: { state: 'running' }, awaitingUserInput: { method: 'ui.select', requestID: 'p-1' } },
	}
	const { calls, ctx } = toolsContext((_name, input) => statuses[input.thread as string])
	assert.deepEqual(parse(await tool('ws_wait_threads').execute({ threads: Object.keys(statuses) }, ctx)), {
		allSettled: true,
		threads: [
			{ threadID: 'T-idle', settled: true, state: 'idle' },
			{ threadID: 'T-error', settled: true, state: 'error', agentError: { message: 'rate limited' } },
			{ threadID: 'T-approval', settled: true, state: 'awaiting-approval' },
			{ threadID: 'T-cancelled', settled: true, state: 'cancelled' },
			{ threadID: 'T-question', settled: true, state: 'running', awaitingUserInput: { method: 'ui.select', requestID: 'p-1' } },
		],
	})
	assert.deepEqual(calls.map((c) => c.name), Array(5).fill('get_thread_status'))
})

test('ws_wait_threads: polls a running thread every 15 seconds, and returns unsettled at its timeout', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
	const { tool } = load()
	let state = 'running'
	const { calls, ctx } = toolsContext(() => ({ agentState: { state } }))
	const call = tool('ws_wait_threads').execute({ threads: ['T-busy'] }, ctx)
	await quiet()
	t.mock.timers.tick(14_999)
	await quiet()
	assert.equal(calls.length, 1, 'no second check before 15 seconds')
	state = 'idle'
	t.mock.timers.tick(1)
	assert.deepEqual(parse(await call), { allSettled: true, threads: [{ threadID: 'T-busy', settled: true, state: 'idle' }] })

	state = 'running'
	const timed = tool('ws_wait_threads').execute({ threads: ['T-busy'], timeout_seconds: 10, poll_interval_seconds: 1 }, ctx)
	for (let step = 0; step < 4; step++) {
		await quiet()
		t.mock.timers.tick(5_000)
	}
	assert.deepEqual(parse(await timed), { allSettled: false, threads: [{ threadID: 'T-busy', settled: false, state: 'running' }] })
	assert.equal(calls.length, 2 + 3, 'the 1-second interval is raised to 5: checks at 0, 5 and 10 seconds')
	mock.timers.reset()
})

test('decide: asks amp.ai.decide for this thread and returns the model and answers', async () => {
	const requests: unknown[] = []
	const { tool } = load({ decide: async (request) => (requests.push(request), { model: 'jev-1.14.0', answers: { route: { type: 'choice', choice: 'fix' } } }) })
	const ctx = { thread: { id: 'T-parent' } } as unknown as PluginToolContext
	const questions = { route: { type: 'choice', instructions: 'Next step?', criteria: { fix: null, ship: null } } }
	assert.deepEqual(parse(await tool('decide').execute({ state: 'Tests fail.', questions, model: 'typesafe/jev' }, ctx)), {
		model: 'jev-1.14.0',
		answers: { route: { type: 'choice', choice: 'fix' } },
	})
	assert.deepEqual(requests, [{ threadID: 'T-parent', state: 'Tests fail.', questions, model: 'typesafe/jev' }])
})

test('decide: names the limit a request breaks, without calling the model', async () => {
	const requests: unknown[] = []
	const { tool } = load({ decide: async (request) => (requests.push(request), {}) })
	const ctx = { thread: { id: 'T-parent' } } as unknown as PluginToolContext
	const question = { type: 'noul', instructions: 'Done?' }
	const twentyOne = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`q${i}`, question]))
	await assert.rejects(tool('decide').execute({ state: 'x', questions: {} }, ctx), /decide takes 1–20 questions .*; got 0\./)
	await assert.rejects(tool('decide').execute({ state: 'x', questions: twentyOne }, ctx), /decide takes 1–20 questions .*; got 21\./)
	await assert.rejects(tool('decide').execute({ state: 'x'.repeat(50_001), questions: { q: question } }, ctx), /state is 50,001 characters; the limit is 50,000\./)
	assert.deepEqual(requests, [])
})
