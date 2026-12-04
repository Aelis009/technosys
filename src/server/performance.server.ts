// Opt-in wall-clock spans. Labels must be fixed strings, never request data.
export async function measure<T>(
	label: string,
	run: () => PromiseLike<T>,
): Promise<T> {
	if (process.env.TECHNOSYS_PERF !== "1") return run();
	const start = performance.now();
	try {
		return await run();
	} finally {
		console.info(
			`[technosys-perf] ${label} ${Math.round(performance.now() - start)}ms`,
		);
	}
}
