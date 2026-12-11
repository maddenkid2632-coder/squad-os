// Turns messy text copied from a chat app into messages.
// Handles the Squad OS format, WhatsApp, Telegram, Discord and Slack copies,
// "Name: text" lines, and phone copies where a name line, the message and a
// time line follow each other. Pure module: no Obsidian imports, unit tested.

import { addDays, nowHm, parseDateLike, parseTime, toYmd } from './dates';
import { cleanSenderName, createNameMatcher, NamedEntry, normKey } from './names';

export interface PasteOptions {
	roster: NamedEntry[];
	now: Date;
	/** Date for messages whose date can't be read from the text. */
	defaultDate: string;
	/** Who said text that has no sender in front of it. */
	fallbackSender: string;
	/** Read 01/02/2026 as day/month. Detected from the text when unset. */
	dayFirst?: boolean;
}

export interface PastedMessage {
	date: string;
	time: string;
	sender: string;
	text: string;
	/** The sender matched a bot profile name or alias. */
	known: boolean;
	/** The time was filled in rather than read from the text. */
	timeGuessed: boolean;
}

export interface PasteResult {
	messages: PastedMessage[];
	/** Lines dropped as chat app noise ("Seen", "Typing…", system lines). */
	ignoredLines: number;
	/**
	 * Unfamiliar names from one-off "Name: text" lines, which stayed inside the
	 * message above. Adding one to the roster makes its lines messages.
	 */
	maybeNames: string[];
}

// Time with ":" (safe anywhere) and with ":" or "." (only inside brackets).
const T = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp]\.?\s*[Mm]\.?)?`;
const TB = String.raw`\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[AaPp]\.?\s*[Mm]\.?)?`;

const CANON = new RegExp(String.raw`^(?:\[?(${T})\]?\s+)?\*\*([^*]+?)\*\*\s*:?\s*(.*)$`);
const BRACKET = /^\[([^\]]{3,40})\]\s*([^:]{1,60}?):(?:\s+(.*))?$/;
const BRACKET_NO_COLON = /^\[([^\]]{3,40})\]\s*(.+)$/;
const WA_ANDROID = new RegExp(String.raw`^(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(${T})\s*[-–—]\s*([^:]{1,60}?):(?:\s+(.*))?$`);
const TELEGRAM_HEADER = /^([^,[\]]{1,60}?),\s*\[([^\]]{3,40})\]:?$/;
const DASH_HEADER = /^(.{1,60}?)\s+[—–-]\s+(.{3,40})$/;
const TIME_PREFIX = new RegExp(String.raw`^(${T})\s*(?:[-–—|·•]\s*)?([^:]{1,60}?):(?:\s+(.*))?$`);
const SENDER_PAREN_TIME = new RegExp(String.raw`^([^:()[\]]{1,60}?)\s*[([](${TB})[)\]]\s*:?(?:\s*(.*))?$`);
const TRAILING_TIME_HEADER = new RegExp(String.raw`^(.{1,60}?)\s+(?:[·•|]\s*)?(${T})$`);
const NAME_COLON = /^([^:]{1,60}?):(?:\s+(.*))?$/;
const HANDLE = /^@[A-Za-z0-9_]{1,30}$/;
const STAMP_SPLIT = new RegExp(String.raw`^(.*?)[,\s]*(?:\bat\s+)?(${TB})$`, 'i');
const STATUS_SUFFIX = /\s*[·•|-]?\s*(?:seen|read|delivered|sent|edited|✓+|✔+)$/i;

const NOISE = new Set([
	'seen', 'read', 'delivered', 'sent', 'edited', 'typing', 'reply', 'replied', 'copy',
	'forward', 'forwarded', 'new messages', 'new message', 'unread messages', 'pinned message',
	'show more', 'show less', 'translate', 'see translation', 'view replies', 'retry',
	'failed to send', 'message deleted', 'this message was deleted', 'you deleted this message',
	'message unavailable', 'tap to retry',
]);
const NOISE_PATTERNS = [
	/^(?:seen|read|delivered|sent)\s+(?:by\b|at\b|\d{1,2}:\d{2}).*$/i,
	/^messages (?:and calls )?are end-to-end encrypted/i,
	/^\d+\s+(?:new|unread) messages?$/i,
	/^typing(?:\.\.\.|…)?$/i,
];

const INVISIBLE = /[\u200B\u200E\u200F\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g;
const ODD_SPACES = /[\u00A0\u202F\u2007\u2009]/g;

type Strength = 'strong' | 'weak';

interface Stamp {
	date: string | null;
	time: string | null;
}

type Line =
	| { kind: 'blank' }
	| { kind: 'noise' }
	| { kind: 'time'; time: string; date: string | null }
	| { kind: 'date'; date: string }
	| { kind: 'sender'; sender: string; text: string | null; stamp: Stamp; strength: Strength; fallbackText: string }
	| { kind: 'bracketName'; sender: string; stamp: Stamp }
	| { kind: 'text'; text: string };

interface Draft {
	sender: string;
	known: boolean;
	time: string | null;
	date: string | null;
	lines: string[];
}

function isNoise(line: string): boolean {
	const s = line.trim().toLowerCase().replace(/[.!…]+$/, '');
	return NOISE.has(s) || NOISE_PATTERNS.some((re) => re.test(line.trim()));
}

function detectDayFirst(text: string): boolean | undefined {
	let dayFirst: boolean | undefined;
	for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g)) {
		const a = Number(m[1]);
		const b = Number(m[2]);
		if (a > 12 && b <= 12) return true;
		if (b > 12 && a <= 12) dayFirst = false;
	}
	return dayFirst;
}

export function parsePastedChat(input: string, opts: PasteOptions): PasteResult {
	const match = createNameMatcher(opts.roster);
	const ref = opts.now;
	const dayFirst = opts.dayFirst ?? detectDayFirst(input) ?? false;
	const today = toYmd(ref);

	const parseStamp = (raw: string): Stamp | null => {
		const s = raw.trim().replace(STATUS_SUFFIX, '').trim();
		if (!s) return null;
		const m = STAMP_SPLIT.exec(s);
		if (m) {
			const time = parseTime(m[2] ?? '');
			if (!time) return null;
			const datePart = (m[1] ?? '').trim().replace(/[,\s]+$/, '');
			if (!datePart) return { date: null, time };
			const date = parseDateLike(datePart, ref, { dayFirst });
			return date ? { date, time } : null;
		}
		const date = parseDateLike(s, ref, { dayFirst });
		return date ? { date, time: null } : null;
	};

	const isNameLike = (name: string): boolean => {
		if (!name || name.length > 40) return false;
		if (/https?:|www\./i.test(name)) return false;
		if (/[.?!,;]$/.test(name)) return false;
		if (!/\p{L}/u.test(name)) return false;
		if (name.split(/\s+/).length > 5) return false;
		return !parseTime(name) && !parseDateLike(name, ref, { dayFirst });
	};

	const classify = (raw: string): Line => {
		const line = raw.trim();
		if (!line) return { kind: 'blank' };
		if (isNoise(line)) return { kind: 'noise' };
		if (HANDLE.test(line)) return { kind: 'noise' };
		// Bullets only matter for classifying, the text keeps them.
		const body = line.replace(/^[-*+•]\s+/, '');

		let m = CANON.exec(body);
		if (m) {
			const time = m[1] ? parseTime(m[1]) : null;
			return {
				kind: 'sender',
				sender: m[2] ?? '',
				text: m[3] || null,
				stamp: { date: null, time },
				strength: time ? 'strong' : 'weak',
				fallbackText: line,
			};
		}

		m = BRACKET.exec(body);
		if (m) {
			const stamp = parseStamp(m[1] ?? '');
			if (stamp) return { kind: 'sender', sender: m[2] ?? '', text: m[3] ?? null, stamp, strength: 'strong', fallbackText: line };
		}
		m = BRACKET_NO_COLON.exec(body);
		if (m) {
			const stamp = parseStamp(m[1] ?? '');
			if (stamp) return { kind: 'bracketName', sender: m[2] ?? '', stamp };
		}

		m = WA_ANDROID.exec(body);
		if (m) {
			const date = parseDateLike(m[1] ?? '', ref, { dayFirst });
			const time = parseTime(m[2] ?? '');
			if (date && time) {
				return { kind: 'sender', sender: m[3] ?? '', text: m[4] ?? null, stamp: { date, time }, strength: 'strong', fallbackText: line };
			}
		}

		m = TELEGRAM_HEADER.exec(body);
		if (m) {
			const stamp = parseStamp(m[2] ?? '');
			if (stamp) return { kind: 'sender', sender: m[1] ?? '', text: null, stamp, strength: 'strong', fallbackText: line };
		}

		const stamp = parseStamp(body);
		if (stamp) {
			if (stamp.time) return { kind: 'time', time: stamp.time, date: stamp.date };
			if (stamp.date) return { kind: 'date', date: stamp.date };
		}

		m = DASH_HEADER.exec(body);
		if (m) {
			const headerStamp = parseStamp(m[2] ?? '');
			if (headerStamp?.time) {
				return {
					kind: 'sender',
					sender: m[1] ?? '',
					text: null,
					stamp: headerStamp,
					strength: headerStamp.date ? 'strong' : 'weak',
					fallbackText: line,
				};
			}
		}

		m = TIME_PREFIX.exec(body);
		if (m) {
			const time = parseTime(m[1] ?? '');
			if (time) return { kind: 'sender', sender: m[2] ?? '', text: m[3] ?? null, stamp: { date: null, time }, strength: 'weak', fallbackText: line };
		}

		m = SENDER_PAREN_TIME.exec(body);
		if (m) {
			const time = parseTime(m[2] ?? '');
			if (time) return { kind: 'sender', sender: m[1] ?? '', text: m[3] || null, stamp: { date: null, time }, strength: 'weak', fallbackText: line };
		}

		m = TRAILING_TIME_HEADER.exec(body);
		if (m) {
			const time = parseTime(m[2] ?? '');
			if (time) return { kind: 'sender', sender: m[1] ?? '', text: null, stamp: { date: null, time }, strength: 'weak', fallbackText: line };
		}

		m = NAME_COLON.exec(body);
		if (m) return { kind: 'sender', sender: m[1] ?? '', text: m[2] ?? null, stamp: { date: null, time: null }, strength: 'weak', fallbackText: line };

		return { kind: 'text', text: line };
	};

	const rawLines = input.replace(/\r\n?/g, '\n').replace(INVISIBLE, '').replace(ODD_SPACES, ' ').split('\n');
	const classified = rawLines.map(classify);

	// Pass 1: which unknown names are clearly senders in this paste?
	const strongKeys = new Set<string>();
	const weakCounts = new Map<string, number>();
	for (const c of classified) {
		if (c.kind !== 'sender') continue;
		const name = cleanSenderName(c.sender);
		if (!isNameLike(name)) continue;
		const key = normKey(name);
		if (c.strength === 'strong') strongKeys.add(key);
		else weakCounts.set(key, (weakCounts.get(key) ?? 0) + 1);
	}
	const resolve = (raw: string): { name: string; known: boolean; established: boolean } | null => {
		const name = cleanSenderName(raw);
		if (!isNameLike(name)) return null;
		const known = match(name);
		if (known) return { name: known, known: true, established: true };
		const key = normKey(name);
		const established = strongKeys.has(key) || (weakCounts.get(key) ?? 0) >= 2;
		return { name, known: false, established };
	};

	// Pass 2: walk the lines and build messages.
	const drafts: Draft[] = [];
	let current: Draft | null = null;
	let pending: Stamp | null = null;
	let dateCtx: string | null = null;
	let ignoredLines = 0;
	const maybe = new Map<string, string>();
	const fallback = resolve(opts.fallbackSender);

	const finish = () => {
		if (!current) return;
		const lines = [...current.lines];
		while (lines.length && !lines[0]?.trim()) lines.shift();
		while (lines.length && !lines[lines.length - 1]?.trim()) lines.pop();
		const collapsed: string[] = [];
		for (const l of lines) {
			if (!l.trim() && !collapsed[collapsed.length - 1]?.trim()) continue;
			collapsed.push(l);
		}
		if (collapsed.length) drafts.push({ ...current, lines: collapsed });
		current = null;
	};

	const start = (sender: string, known: boolean, stamp: Stamp, firstText: string | null) => {
		finish();
		const p = pending;
		pending = null;
		current = {
			sender,
			known,
			time: stamp.time ?? p?.time ?? null,
			date: stamp.date ?? p?.date ?? dateCtx,
			lines: firstText?.trim() ? [firstText.trim()] : [],
		};
	};

	const addText = (text: string) => {
		if (!current) {
			start(fallback?.name ?? (opts.fallbackSender.trim() || 'Unknown'), fallback?.known ?? false, { date: null, time: null }, null);
		}
		current?.lines.push(text);
	};

	for (const c of classified) {
		switch (c.kind) {
			case 'blank': {
				// `current` is set inside closures, so TypeScript can't narrow it here.
				const cur = current as Draft | null;
				if (cur) cur.lines.push('');
				break;
			}
			case 'noise':
				ignoredLines++;
				break;
			case 'date':
				dateCtx = c.date;
				break;
			case 'time': {
				const cur = current as Draft | null;
				if (cur && cur.time === null && cur.lines.some((l) => l.trim())) {
					cur.time = c.time;
					if (c.date) cur.date = c.date;
				} else {
					pending = { time: c.time, date: c.date };
				}
				break;
			}
			case 'bracketName': {
				const who = resolve(c.sender);
				if (who && who.established) start(who.name, who.known, c.stamp, null);
				else ignoredLines++;
				break;
			}
			case 'sender': {
				const who = resolve(c.sender);
				const accepted = who && (c.strength === 'strong' || who.established);
				if (who && accepted) start(who.name, who.known, c.stamp, c.text);
				else {
					if (who && !maybe.has(normKey(who.name))) maybe.set(normKey(who.name), who.name);
					addText(c.fallbackText);
				}
				break;
			}
			case 'text': {
				const who = resolve(c.text);
				if (who && who.established) start(who.name, who.known, { date: null, time: null }, null);
				else addText(c.text);
				break;
			}
		}
	}
	finish();

	// Fill in times: carry the last known time forward; anything before the
	// first known time gets that time; with no times at all, use "now".
	const firstTime = drafts.find((d) => d.time)?.time ?? null;
	let lastTime: string | null = null;
	const fallbackTime = nowHm(ref);
	const messages = drafts.map((d): PastedMessage => {
		let time = d.time;
		const timeGuessed = !time;
		if (time) lastTime = time;
		else time = lastTime ?? firstTime ?? fallbackTime;
		let date = d.date ?? opts.defaultDate;
		// A guessed "now" time on a future-looking date makes no sense.
		if (date > addDays(today, 1)) date = opts.defaultDate;
		return { date, time, sender: d.sender, text: d.lines.join('\n'), known: d.known, timeGuessed };
	});

	return { messages, ignoredLines, maybeNames: [...maybe.values()] };
}
