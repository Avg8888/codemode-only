// Every check must be seen to fail (tear's principle 12; Executor's `tests:break`). Each file in breaks/ plants one
// bug in a copy of the plugin: `find` must occur once in `file` and becomes `replace`. The named tests must then
// fail, with `symptom` in the output when given, while the same tests pass on the shipped code in the other files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_DIR = path.join(TESTS_DIR, '..')
const BREAKS_DIR = path.join(TESTS_DIR, 'breaks')

interface Break {
	why: string
	file: string
	find: string
	replace: string
	tests: string
	fails: string[]
	symptom?: string
}

/** The environment for a break run: the fixed seeds, whatever LAB_* variables this run was started with. */
function withoutLabOverrides() {
	const env = { ...process.env }
	// NODE_TEST_CONTEXT would make the child run skip its files as a recursive run.
	for (const key of ['LAB_SEED', 'LAB_TRACE', 'LAB_RUNS', 'NODE_TEST_CONTEXT']) delete env[key]
	return env
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

for (const name of readdirSync(BREAKS_DIR).filter((file) => file.endsWith('.json')).sort()) {
	const planted: Break = JSON.parse(readFileSync(path.join(BREAKS_DIR, name), 'utf8'))
	test(`break ${name.replace(/\.json$/, '')}: ${planted.why}`, () => {
		const copy = mkdtempSync(path.join(os.tmpdir(), 'codemode-only-break-'))
		try {
			cpSync(PLUGIN_DIR, copy, { recursive: true })
			const target = path.join(copy, planted.file)
			const source = readFileSync(target, 'utf8')
			assert.equal(source.split(planted.find).length - 1, 1, `"${planted.find}" must occur once in ${planted.file}; update the break with the code`)
			writeFileSync(target, source.replace(planted.find, () => planted.replace))
			const run = spawnSync(
				process.execPath,
				['--test', '--test-reporter=spec', `--test-name-pattern=^(${planted.fails.map(escape).join('|')})`, path.join(copy, 'tests', planted.tests)],
				{ encoding: 'utf8', env: withoutLabOverrides() },
			)
			const output = run.stdout + run.stderr
			for (const failing of planted.fails) assert.match(output, new RegExp(`✖ ${escape(failing)}`), `"${failing}" passed with the bug planted:\n${output}`)
			if (planted.symptom) assert.ok(output.includes(planted.symptom), `the failure is not ${planted.symptom}:\n${output}`)
		} finally {
			rmSync(copy, { recursive: true, force: true })
		}
	})
}
