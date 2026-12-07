export async function loadProfileSections<P, C, B, I, S>(
	eligible: boolean,
	reads: {
		profile: () => PromiseLike<P>;
		categories: () => PromiseLike<C>;
		bank: () => PromiseLike<B>;
		identities: () => PromiseLike<I>;
		services: () => PromiseLike<S>;
	},
) {
	const safely = <T>(read: () => PromiseLike<T>) =>
		Promise.resolve().then(read).catch(() => null);
	return Promise.all([
		safely(reads.profile),
		eligible ? safely(reads.categories) : null,
		safely(reads.bank),
		safely(reads.identities),
		safely(reads.services),
	] as const);
}
