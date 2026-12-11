// Reading and writing chat day files:
//   - HH:MM **Sender**: text
//     indented continuation lines
// Pure module: no Obsidian imports, unit tested.

import { CHAT_DIR } from '../constants';
import type { ChatMessage } from '../types';
import { messageTs, parseTime } from './dates';
import { normKey } from './names';

export const CHAT_TITLE = 'Bot Squad';

const MESSAGE_RE = /^\s*[-*+]\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp]\.?\s*[Mm]\.?)?)\s+\*\*(.+?)\*\*\s*:?\s*(.*)$/;
const CONTINUATION_RE = /^(?: {2,}|\t)(.*)$/;

function cleanSender(sender: string): string {
	return sender.replace(/\*/g, '').replace(/\s+/g, ' ').trim().replace(/:$/, '').trim();
}

/** Parses every message in a chat day file. Other lines are ignored. */
export function parseChatFile(content: string, date: string, path: string, group: string = CHAT_DIR): ChatMessage[] {
	const lines = content.replace(/\r\n?/g, '\n').split('\n');
	const out: ChatMessage[] = [];
	let i = 0;
	if (lines[0]?.trim() === '---') {
		i = 1;
		while (i < lines.length && lines[i]?.trim() !== '---') i++;
		i++;
	}

	let current: ChatMessage | null = null;
	let textLines: string[] = [];
	let blanks = 0;
	let inFence = false;

	const flush = () => {
		if (current) {
			current.text = textLines.join('\n').replace(/\s+$/, '');
			out.push(current);
		}
		current = null;
		textLines = [];
		blanks = 0;
	};

	for (; i < lines.length; i++) {
		const line = lines[i] ?? '';
		if (/^\s*(```|~~~)/.test(line)) {
			flush();
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;

		const m = MESSAGE_RE.exec(line);
		if (m) {
			const time = parseTime(m[1] ?? '');
			const sender = cleanSender(m[2] ?? '');
			if (time && sender) {
				flush();
				current = {
					id: `${path}#${i}`,
					group,
					date,
					time,
					ts: messageTs(date, time),
					sender,
					text: '',
					path,
					line: i,
					order: out.length,
				};
				textLines = [(m[3] ?? '').trimEnd()];
				continue;
			}
		}

		if (current) {
			if (line.trim() === '') {
				blanks++;
				continue;
			}
			const c = CONTINUATION_RE.exec(line);
			if (c) {
				for (; blanks > 0; blanks--) textLines.push('');
				textLines.push((c[1] ?? '').trimEnd());
				continue;
			}
		}
		flush();
	}
	flush();
	return out;
}

export interface MessageLike {
	time: string;
	sender: string;
	text: string;
}

/** Formats one message as a list item, indenting extra lines. */
export function formatMessage(m: MessageLike): string {
	const sender = cleanSender(m.sender) || 'Unknown';
	const textLines = m.text
		.replace(/\r\n?/g, '\n')
		.trim()
		.split('\n')
		.map((l) => l.trimEnd());
	const [first = '', ...rest] = textLines;
	const head = `- ${m.time} **${sender}**: ${first}`.trimEnd();
	return [head, ...rest.map((l) => `  ${l}`)].join('\n');
}

/** Identity used to skip duplicates when the same chat is pasted twice. */
export function messageKey(m: MessageLike & { date: string }): string {
	const text = m.text.replace(/\s+/g, ' ').trim().toLowerCase();
	return `${m.date}|${m.time}|${normKey(m.sender)}|${text}`;
}

export function newChatFile(date: string, title: string = CHAT_TITLE): string {
	return `---\ndate: ${date}\n---\n# ${title} — ${date}\n\n`;
}

/**
 * Appends messages to a day file's content, skipping ones that are already
 * there. Existing text is never changed, only added to.
 */
export function appendMessages(
	existing: string | null,
	date: string,
	messages: MessageLike[],
	title: string = CHAT_TITLE,
): { content: string; added: number; duplicates: number } {
	const seen = new Set<string>();
	if (existing) for (const m of parseChatFile(existing, date, '')) seen.add(messageKey(m));

	const lines: string[] = [];
	let duplicates = 0;
	for (const m of messages) {
		const key = messageKey({ ...m, date });
		if (seen.has(key)) {
			duplicates++;
			continue;
		}
		seen.add(key);
		lines.push(formatMessage(m));
	}

	if (existing === null) {
		return { content: newChatFile(date, title) + (lines.length ? lines.join('\n') + '\n' : ''), added: lines.length, duplicates };
	}
	if (!lines.length) return { content: existing, added: 0, duplicates };

	const base = existing.replace(/\s+$/, '');
	if (!base) return { content: lines.join('\n') + '\n', added: lines.length, duplicates };
	const lastLine = base.split('\n').pop() ?? '';
	const continuesList = MESSAGE_RE.test(lastLine) || CONTINUATION_RE.test(lastLine);
	const separator = continuesList ? '\n' : '\n\n';
	return { content: base + separator + lines.join('\n') + '\n', added: lines.length, duplicates };
}
