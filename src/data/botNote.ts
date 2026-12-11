// Text of a new bot profile note. Pure: no Obsidian imports.

import { FALLBACK_PALETTE } from '../constants';
import type { NewBot } from '../types';
import { hashColor } from '../ui/color';

const q = (value: string) => JSON.stringify(value);

/** Frontmatter plus a line of help. Values are quoted, so any name is safe YAML. */
export function newBotNote(name: string, details: NewBot, today: string): string {
	const clean = name.trim();
	const status = (details.status ?? '').trim().toLowerCase();
	const groups = (details.groups ?? []).map((g) => g.trim()).filter(Boolean);
	const lines = [
		'---',
		`name: ${q(clean)}`,
		`role: ${q(details.role?.trim() ?? '')}`,
		`color: ${q(hashColor(clean, FALLBACK_PALETTE))}`,
		`emoji: ${q(details.emoji?.trim() ?? '')}`,
		`status: ${/^[a-z]+$/.test(status) ? status : 'offline'}`,
		'aliases: []',
	];
	if (groups.length) lines.push(`groups: ${JSON.stringify(groups)}`);
	let help = `Profile created in Squad OS on ${today}. Edit the role, colour, emoji and status (online, idle, busy or offline) above any time, and add other names it goes by in pasted chat, like its @handle, to \`aliases\`.`;
	if (groups.length) help += ' `groups` names the group chats it’s in.';
	lines.push('---', '', help, '');
	return lines.join('\n');
}
