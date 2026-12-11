// Date and time helpers. Dates are local "YYYY-MM-DD" strings, times "HH:MM".
// Pure module: no Obsidian imports, unit tested.

export const pad2 = (n: number): string => (n < 10 ? '0' + n : String(n));

export function toYmd(d: Date): string {
	return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function ymdToDate(ymd: string): Date {
	const [y = 1970, m = 1, d = 1] = ymd.split('-').map(Number);
	return new Date(y, m - 1, d);
}

export function isYmd(value: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!m) return false;
	return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function addDays(ymd: string, days: number): string {
	const d = ymdToDate(ymd);
	d.setDate(d.getDate() + days);
	return toYmd(d);
}

export function todayYmd(now: Date = new Date()): string {
	return toYmd(now);
}

/** Epoch milliseconds for a local date and HH:MM time. */
export function messageTs(ymd: string, time: string): number {
	const d = ymdToDate(ymd);
	const [h = 0, m = 0] = time.split(':').map(Number);
	d.setHours(h, m, 0, 0);
	return d.getTime();
}

export function nowHm(now: Date = new Date()): string {
	return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function daysInMonth(y: number, m: number): number {
	return new Date(y, m, 0).getDate();
}

function validDate(y: number, m: number, d: number): boolean {
	return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

const TIME_RE = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(?:([AaPp])\.?\s*[Mm]\.?)?$/;

/** Parses "9:14 AM", "21:07", "9:14:33 pm" into "HH:MM" (24h), else null. */
export function parseTime(raw: string): string | null {
	const s = raw.replace(/[\u00A0\u202F\u2009]/g, ' ').trim();
	const m = TIME_RE.exec(s);
	if (!m) return null;
	let h = Number(m[1]);
	const min = Number(m[2]);
	const sec = m[3] ? Number(m[3]) : 0;
	if (min > 59 || sec > 59) return null;
	const period = m[4]?.toLowerCase();
	if (period) {
		if (h < 1 || h > 12) return null;
		if (period === 'a') h = h === 12 ? 0 : h;
		else h = h === 12 ? 12 : h + 12;
	} else if (h > 23) {
		return null;
	}
	return `${pad2(h)}:${pad2(min)}`;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function monthIndex(word: string): number {
	const w = word.toLowerCase().replace(/\.$/, '');
	if (w.length < 3) return -1;
	const found = MONTHS.findIndex((name) => name.startsWith(w) || (w === 'sept' && name === 'september'));
	return found;
}

function weekdayIndex(word: string): number {
	const w = word.toLowerCase().replace(/\.$/, '');
	if (w.length < 3) return -1;
	return WEEKDAYS.findIndex((name) => name.startsWith(w));
}

function finish(y: number, m: number, d: number): string | null {
	if (!validDate(y, m, d)) return null;
	return `${y}-${pad2(m)}-${pad2(d)}`;
}

function withInferredYear(m: number, d: number, ref: Date): string | null {
	let y = ref.getFullYear();
	const candidate = finish(y, m, d);
	if (!candidate) return null;
	const limit = addDays(toYmd(ref), 1);
	if (candidate > limit) y -= 1;
	return finish(y, m, d);
}

export interface DateParseOptions {
	/** Read ambiguous 01/02/2026 as day/month instead of month/day. */
	dayFirst?: boolean;
}

/**
 * Parses a whole string that is just a date: "12/11/2026", "11.12.2026",
 * "2026-12-11", "Dec 11, 2026", "Thursday, December 11", "Today", "Monday".
 * Returns "YYYY-MM-DD" or null.
 */
export function parseDateLike(raw: string, ref: Date, opts: DateParseOptions = {}): string | null {
	const s = raw.replace(/[\u00A0\u202F\u2009]/g, ' ').trim().replace(/[.,]+$/, '').toLowerCase();
	if (!s) return null;
	if (s === 'today') return toYmd(ref);
	if (s === 'yesterday') return addDays(toYmd(ref), -1);

	if (/^[a-z]+$/.test(s)) {
		const wd = weekdayIndex(s);
		if (wd < 0) return null;
		const back = (ref.getDay() - wd + 7) % 7;
		return addDays(toYmd(ref), -back);
	}

	let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
	if (m) return finish(Number(m[1]), Number(m[2]), Number(m[3]));

	m = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s);
	if (m) {
		const a = Number(m[1]);
		const b = Number(m[3]);
		let y = Number(m[4]);
		if (y < 100) y += 2000;
		const dayFirst = m[2] === '.' || a > 12 || (b <= 12 && !!opts.dayFirst);
		return dayFirst ? finish(y, b, a) : finish(y, a, b);
	}

	const body = s.replace(/^[a-z]+\.?,?\s+(?=[a-z\d])/, (w) => (weekdayIndex(w.replace(/[.,\s]+$/, '')) >= 0 ? '' : w));
	m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(body);
	if (m) {
		const month = monthIndex(m[1] ?? '');
		if (month < 0) return null;
		const day = Number(m[2]);
		return m[3] ? finish(Number(m[3]), month + 1, day) : withInferredYear(month + 1, day, ref);
	}
	m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?$/.exec(body);
	if (m) {
		const month = monthIndex(m[2] ?? '');
		if (month < 0) return null;
		const day = Number(m[1]);
		return m[3] ? finish(Number(m[3]), month + 1, day) : withInferredYear(month + 1, day, ref);
	}
	return null;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "just now", "5m ago", "2h ago", "yesterday", "5d ago", "Dec 3". */
export function relativeTime(ts: number, now: number = Date.now()): string {
	const diff = now - ts;
	if (diff < 45_000) return 'just now';
	if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))}m ago`;
	const today = toYmd(new Date(now));
	const day = toYmd(new Date(ts));
	if (diff < 6 * 3_600_000 || day === today) return `${Math.floor(diff / 3_600_000)}h ago`;
	if (day === addDays(today, -1)) return 'yesterday';
	const days = Math.round((ymdToDate(today).getTime() - ymdToDate(day).getTime()) / 86_400_000);
	if (days < 7) return `${days}d ago`;
	const d = new Date(ts);
	const label = `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
	return d.getFullYear() === new Date(now).getFullYear() ? label : `${label}, ${d.getFullYear()}`;
}
