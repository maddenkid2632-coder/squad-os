// Name normalisation and fuzzy matching of chat senders to bot profiles.
// Pure module: no Obsidian imports, unit tested.

export interface NamedEntry {
	name: string;
	aliases?: string[];
}

const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF]/g;
const ODD_SPACES = /[\u00A0\u202F\u2007\u2009]/g;

/** Lowercase key with every space, symbol and emoji removed. */
export function normKey(value: string): string {
	return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Turns a raw sender label from pasted text into a clean display name. */
export function cleanSenderName(raw: string): string {
	let s = raw.replace(INVISIBLE, '').replace(ODD_SPACES, ' ');
	s = s.replace(/[*_`]+/g, ' ');
	s = s.replace(/\((?:you|me)\)/gi, ' ');
	s = s.replace(/\s@[A-Za-z0-9_]{1,30}(?:\s.*)?$/, '');
	s = s.replace(/^[\s~]+/, '').replace(/[\s:]+$/, '');
	return s.replace(/\s+/g, ' ').trim();
}

function editDistanceAtMostOne(a: string, b: string): boolean {
	if (a === b) return true;
	if (Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	let j = 0;
	let edits = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			i++;
			j++;
			continue;
		}
		if (++edits > 1) return false;
		if (a.length > b.length) i++;
		else if (b.length > a.length) j++;
		else {
			i++;
			j++;
		}
	}
	return edits + (a.length - i) + (b.length - j) <= 1;
}

const digitsOf = (s: string) => s.replace(/\D/g, '');

/**
 * Builds a matcher that maps messy sender labels ("BOT 1", "@memescan",
 * "Memecoin Scaner") to roster names. Returns null when unsure.
 */
export function createNameMatcher(entries: NamedEntry[]): (raw: string) => string | null {
	const exact = new Map<string, string>();
	for (const entry of entries) {
		const key = normKey(entry.name);
		if (key && !exact.has(key)) exact.set(key, entry.name);
		for (const alias of entry.aliases ?? []) {
			const aliasKey = normKey(alias);
			if (aliasKey && !exact.has(aliasKey)) exact.set(aliasKey, entry.name);
		}
	}

	return (raw: string) => {
		const key = normKey(cleanSenderName(raw));
		if (!key) return null;
		const hit = exact.get(key);
		if (hit) return hit;

		if (key.length >= 4) {
			const prefixed = new Set<string>();
			for (const [k, name] of exact) if (k.startsWith(key)) prefixed.add(name);
			if (prefixed.size === 1) return [...prefixed][0] ?? null;
			if (prefixed.size > 1) return null;
		}

		if (key.length >= 6) {
			let found: string | null = null;
			for (const [k, name] of exact) {
				if (k.length < 6 || digitsOf(k) !== digitsOf(key)) continue;
				if (!editDistanceAtMostOne(k, key)) continue;
				if (found && found !== name) return null;
				found = name;
			}
			return found;
		}
		return null;
	};
}
