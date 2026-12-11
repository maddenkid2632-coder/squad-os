// Spots text that looks like a secret (private keys, seed phrases, API
// tokens, passwords) so pasted chat can be cleaned before anything is
// written to the vault. Pure module, unit tested. No lookbehind (iOS < 16.4).

export type SecretKind = 'private-key' | 'seed-phrase' | 'token' | 'password';

export interface SecretMatch {
	kind: SecretKind;
	label: string;
	start: number;
	end: number;
}

interface Pattern {
	re: RegExp;
	kind: SecretKind;
	label: string;
	/** Hide only this capture group (it must end the match). */
	group?: number;
}

const B58 = '1-9A-HJ-NP-Za-km-z';
const TOKEN = 'API token';

const PATTERNS: Pattern[] = [
	{ re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, kind: 'private-key', label: 'private key' },
	{ re: /\bxai-[A-Za-z0-9]{20,}/g, kind: 'token', label: TOKEN },
	{ re: /\bsk-[A-Za-z0-9_-]{20,}/g, kind: 'token', label: TOKEN },
	{ re: /\bgh[pousr]_[A-Za-z0-9]{30,}/g, kind: 'token', label: TOKEN },
	{ re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, kind: 'token', label: TOKEN },
	{ re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, kind: 'token', label: TOKEN },
	{ re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, kind: 'token', label: TOKEN },
	{ re: /\bAIza[0-9A-Za-z_-]{35}/g, kind: 'token', label: TOKEN },
	{ re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, kind: 'token', label: TOKEN },
	// X (Twitter) app bearer tokens start with a long run of "A".
	{ re: /\bA{20}[A-Za-z0-9%]{20,}/g, kind: 'token', label: TOKEN },
	// Telegram bot tokens.
	{ re: /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g, kind: 'token', label: TOKEN },
	{ re: /\bBearer\s+([A-Za-z0-9._~+/=-]{16,})/g, kind: 'token', label: TOKEN, group: 1 },
	// 32 or 64 byte keys in hex, and base58 secret keys (Solana). Wallet
	// addresses and token mints are shorter and are left alone.
	{ re: /\b(?:0x)?(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{64})\b/g, kind: 'private-key', label: 'possible private key' },
	{ re: new RegExp(String.raw`\b[${B58}]{85,90}\b`, 'g'), kind: 'private-key', label: 'possible private key' },
	// Key files saved as a JSON array of bytes.
	{ re: /\[\s*(?:\d{1,3}\s*,\s*){31,}\d{1,3}\s*\]/g, kind: 'private-key', label: 'private key' },
];

const LABELLED =
	/\b(api[ _-]?key|api[ _-]?secret|secret[ _-]?key|private[ _-]?key|consumer[ _-]?(?:key|secret)|access[ _-]?token(?:[ _-]?secret)?|client[ _-]?secret|bearer[ _-]?token|auth[ _-]?token|password|passwd|pwd|passphrase)\s*[:=]\s*["']?([^\s"']{6,})/gi;

// Common words that are not in the BIP39 list: a run of lowercase words that
// contains one of these is ordinary text, not a seed phrase.
const STOPWORDS = new Set(
	('the and for you are was not but our has had that this with have they them then than what when from were ' +
		'would could should their there which been its did does lol yeah okay gonna hey bro his her she him who ' +
		'why how those these').split(' '),
);

function findSeedPhrases(text: string, out: SecretMatch[]): void {
	const re = /\S+/g;
	let runStart = -1;
	let runEnd = -1;
	let runLength = 0;
	const close = () => {
		if (runLength >= 12 && runLength <= 26) out.push({ kind: 'seed-phrase', label: 'seed phrase', start: runStart, end: runEnd });
		runLength = 0;
	};
	for (let m = re.exec(text); m; m = re.exec(text)) {
		const raw = m[0];
		// "1." or "1)" numbering in a written-down phrase neither counts nor breaks the run.
		if (/^\d{1,2}[.)]$/.test(raw)) continue;
		const word = raw.replace(/[,;.]+$/, '');
		if (/^[a-z]{3,8}$/.test(word) && !STOPWORDS.has(word)) {
			if (runLength === 0) runStart = m.index;
			runEnd = m.index + word.length;
			runLength++;
		} else {
			close();
		}
	}
	close();
}

function urlSpans(text: string): [number, number][] {
	const spans: [number, number][] = [];
	const re = /\bhttps?:\/\/[^\s<>()]+/gi;
	for (let m = re.exec(text); m; m = re.exec(text)) spans.push([m.index, m.index + m[0].length]);
	return spans;
}

/** Everything in `text` that looks like a secret, in order, without overlaps. */
export function findSecrets(text: string): SecretMatch[] {
	const found: SecretMatch[] = [];
	for (const p of PATTERNS) {
		p.re.lastIndex = 0;
		for (let m = p.re.exec(text); m; m = p.re.exec(text)) {
			const end = m.index + m[0].length;
			const part = p.group ? m[p.group] : undefined;
			found.push({ kind: p.kind, label: p.label, start: part ? end - part.length : m.index, end });
			if (m[0].length === 0) p.re.lastIndex++;
		}
	}
	LABELLED.lastIndex = 0;
	for (let m = LABELLED.exec(text); m; m = LABELLED.exec(text)) {
		const value = m[2] ?? '';
		const end = m.index + m[0].length;
		const isPassword = /^(?:password|passwd|pwd|passphrase)$/i.test(m[1] ?? '');
		found.push({ kind: isPassword ? 'password' : 'token', label: isPassword ? 'password' : 'secret', start: end - value.length, end });
	}
	findSeedPhrases(text, found);

	const urls = urlSpans(text);
	const outsideUrls = found.filter((f) => !urls.some(([a, b]) => f.start >= a && f.end <= b));
	outsideUrls.sort((a, b) => a.start - b.start || b.end - a.end);
	const result: SecretMatch[] = [];
	for (const f of outsideUrls) {
		const last = result[result.length - 1];
		if (last && f.start < last.end) continue;
		result.push(f);
	}
	return result;
}

/** Replaces each secret with "[hidden: …]". */
export function redactSecrets(text: string): { text: string; found: SecretMatch[] } {
	const found = findSecrets(text);
	if (!found.length) return { text, found };
	let out = '';
	let at = 0;
	for (const f of found) {
		out += text.slice(at, f.start) + `[hidden: ${f.label}]`;
		at = f.end;
	}
	return { text: out + text.slice(at), found };
}
