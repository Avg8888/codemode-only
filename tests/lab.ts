// The test lab, after tear's and Executor's testing principles (TDD D10): every random choice comes from one
// seed, a failure shrinks to the shortest input that keeps the same symptom, and the failure message prints what
// replays it. LAB_SEED=<n> reruns one seed, LAB_RUNS=<n> runs more seeds, and LAB_TRACE='<json>' replays one
// recorded sequence exactly.

/** A seeded random source (mulberry32), so a seed names a run. */
export class Random {
	private state: number
	constructor(seed: number) {
		this.state = seed >>> 0
	}
	next(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0
		let t = this.state
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
	int(below: number): number {
		return Math.floor(this.next() * below)
	}
	pick<T>(items: readonly T[]): T {
		return items[this.int(items.length)]
	}
	bool(): boolean {
		return this.next() < 0.5
	}
}

/** The fixed base seed; each run adds its index. */
export const BASE_SEED = 20261213

/** A symptom: the invariant that broke and what was seen. Shrinking keeps the identity. */
export class Violation extends Error {
	readonly identity: string
	constructor(identity: string, detail: string) {
		super(`${identity}: ${detail}`)
		this.identity = identity
	}
}

/** The seeds to run: LAB_SEED alone when set, otherwise `runs` seeds from the base, or LAB_RUNS for a deeper run. */
export function seeds(runs: number): number[] {
	const only = process.env.LAB_SEED
	const count = Number(process.env.LAB_RUNS || runs)
	return only ? [Number(only)] : Array.from({ length: count }, (_, i) => BASE_SEED + i)
}

/**
 * Removes steps from a failing list while the same identity still fails, halving chunks down to single steps
 * (ddmin), so a failure reports the shortest list that shows its symptom.
 */
export async function shrink<T>(steps: T[], identity: string, fails: (steps: T[]) => Promise<string | null>): Promise<T[]> {
	let current = steps
	for (let size = Math.ceil(current.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
		for (let start = 0; start < current.length; ) {
			const candidate = [...current.slice(0, start), ...current.slice(start + size)]
			if ((await fails(candidate)) === identity) current = candidate
			else start += size
		}
	}
	return current
}

/**
 * Checks a rule over generated inputs: a fixed setting and a list. A failure shrinks the list and reports the seed,
 * the identity and the shrunk input.
 */
export async function property<C, T>(
	name: string,
	{ runs, generate, check }: { runs: number; generate: (random: Random) => { setting: C; list: T[] }; check: (setting: C, list: T[]) => void | Promise<void> },
): Promise<void> {
	for (const seed of seeds(runs)) {
		const { setting, list } = generate(new Random(seed))
		const identityOf = async (input: T[]): Promise<string | null> => {
			try {
				await check(setting, input)
				return null
			} catch (error) {
				return error instanceof Violation ? error.identity : String(error)
			}
		}
		const identity = await identityOf(list)
		if (identity === null) continue
		const shrunk = await shrink(list, identity, identityOf)
		throw new Error(`${name} failed (${identity}). Replay: LAB_SEED=${seed}\nSetting: ${JSON.stringify(setting)}\nShrunk list: ${JSON.stringify(shrunk)}`)
	}
}
