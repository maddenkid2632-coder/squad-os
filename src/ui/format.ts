// Display formatting. Pure module (Intl only), unit tested.

import { ymdToDate } from '../data/dates';

const SPACES = /[\u00A0\u202F]/g;

/** Two letters for an avatar: "Bot 1" → "B1", "X API Engineer" → "XE". */
export function initials(name: string): string {
	const words = name
		.trim()
		.split(/\s+/)
		.map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
		.filter(Boolean);
	const first = words[0];
	if (!first) return '?';
	const last = words[words.length - 1] ?? '';
	if (words.length === 1) return first.slice(0, 2).toUpperCase();
	return (first.charAt(0) + (/^\d+$/.test(last) ? last : last.charAt(0))).toUpperCase();
}

export function greeting(hour: number): string {
	if (hour >= 5 && hour < 12) return 'Good morning';
	if (hour >= 12 && hour < 17) return 'Good afternoon';
	if (hour >= 17 && hour < 22) return 'Good evening';
	return 'Good night';
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string | undefined, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	const key = `${locale ?? ''}|${JSON.stringify(opts)}`;
	let f = formatters.get(key);
	if (!f) {
		f = new Intl.DateTimeFormat(locale, opts);
		formatters.set(key, f);
	}
	return f;
}

/** "Today", "Yesterday", "Monday", "Mon, Nov 30" or "Wed, Dec 24, 2025". */
export function dayLabel(ymd: string, today: string, locale?: string): string {
	const date = ymdToDate(ymd);
	const ref = ymdToDate(today);
	const diff = Math.round((date.getTime() - ref.getTime()) / 86_400_000);
	if (diff === 0) return 'Today';
	if (diff === -1) return 'Yesterday';
	if (diff === 1) return 'Tomorrow';
	if (diff < 0 && diff >= -6) return fmt(locale, { weekday: 'long' }).format(date);
	const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
	if (date.getFullYear() !== ref.getFullYear()) opts.year = 'numeric';
	return fmt(locale, opts).format(date).replace(SPACES, ' ');
}

/** "14:05" → "2:05 PM" (or "14:05", by locale). Unknown input is returned as is. */
export function timeLabel(hm: string, locale?: string): string {
	const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
	if (!m) return hm;
	const d = new Date(2000, 0, 1, Number(m[1]), Number(m[2]));
	return fmt(locale, { hour: 'numeric', minute: '2-digit' }).format(d).replace(SPACES, ' ');
}

/** Clock text without the AM/PM part, plus that part on its own. */
export function clockParts(d: Date, locale?: string): { time: string; period: string } {
	const parts = fmt(locale, { hour: 'numeric', minute: '2-digit' }).formatToParts(d);
	const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
	const time = parts
		.filter((p) => p.type !== 'dayPeriod')
		.map((p) => p.value)
		.join('')
		.replace(SPACES, ' ')
		.trim();
	return { time, period };
}

/** "Friday, December 11". */
export function longDate(d: Date, locale?: string): string {
	return fmt(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(d);
}

export function countLabel(n: number, singular: string, plural = `${singular}s`): string {
	return `${n} ${n === 1 ? singular : plural}`;
}

/** "A", "A and B", "A, B and C". */
export function listLabel(items: readonly string[]): string {
	if (items.length < 2) return items[0] ?? '';
	return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}
