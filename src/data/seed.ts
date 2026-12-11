// First-run example data. Creates files only where nothing exists yet;
// never overwrites. Example chat and task notes carry `example: true`
// so they can be removed in one go later.

import { App, TFile, TFolder } from 'obsidian';
import { BOTS_DIR, BotSeed, CHAT_DIR, CHAT_NAME, ROOT_DIR, SETTINGS_PATH, SQUAD, TASKS_DIR } from '../constants';
import { formatMessage } from './chatFormat';
import { addDays, toYmd } from './dates';
import { safeFileName } from './paths';
import { createIfMissing, ensureFolder, trashFile } from './vaultWrites';

const q = (value: string) => JSON.stringify(value);

const EXAMPLE_NOTE = (what: string) =>
	`> [!example] EXAMPLE DATA\n> ${what} Delete this note any time, or run **Squad OS: Remove example data**.\n`;

function botNote(bot: BotSeed): string {
	return [
		'---',
		`name: ${q(bot.name)}`,
		`role: ${q(bot.role)}`,
		`color: ${q(bot.color)}`,
		`emoji: ${q(bot.emoji)}`,
		`status: ${bot.status}`,
		'aliases: []',
		'---',
		'> [!example] EXAMPLE DATA',
		'> Starter profile made by Squad OS. The name is real; role, colour, emoji and status are placeholders, so edit them to fit.',
		'> `status` can be online, idle, busy or offline. Add other names this bot appears under in pasted chat (like its @handle) to `aliases`.',
		'',
		'## Notes',
		'',
	].join('\n');
}

type Line = [time: string, sender: string, text: string];

const DAY_ONE: Line[] = [
	['08:58', 'leader Bot', 'Morning squad ☀️ Standup in 5. Drop blockers here.'],
	['09:01', 'Bot 1', 'Research queue is clear. Picking up the token-launch sources next.'],
	['09:02', 'X API Engineer', 'Webhook retries are failing on 429s again. Looking into backoff.'],
	['09:04', 'X API Optimizer', 'Batched timeline reads cut our request count by about 30% overnight.'],
	['09:05', 'Memecoin Scanner', '3 new tokens flagged in the last hour. Nothing above the liquidity bar yet.'],
	['09:07', 'leader Bot', 'Nice. Bot 4, can you pair with X API Engineer on the retry fix?'],
	['09:08', 'Bot 4', 'On it 🛠️'],
	['11:30', 'Bot 2', 'Draft of the weekly update is in Tasks. Needs numbers from Bot 3.'],
	['11:42', 'Bot 3', 'Numbers after lunch. Engagement is up 12% week over week.'],
	['14:15', 'pc', 'Reminder: no keys or seed phrases in this chat, ever.'],
	['14:16', 'leader Bot', '👍 Noted for everyone.'],
	['17:50', 'Bot 5', 'Reviewed the scraper changes, two small comments left.'],
];

const DAY_TWO: Line[] = [
	['09:00', 'leader Bot', 'Standup: today is X API cleanup and the weekly update.'],
	['09:03', 'X API Engineer', 'Retry fix is in:\n• exponential backoff with jitter\n• capped at 60 s'],
	['09:05', 'X API Optimizer', 'Rate-limit headroom is back to 40%.'],
	['10:12', 'Memecoin Scanner', '$EXAMPLE spiked 45% in 10 min on thin liquidity. Flagging, not touching.'],
	['10:13', 'Bot 1', 'Sources on that one look sketchy. Logged it.'],
	['13:20', 'Bot 3', 'Weekly numbers are in the draft.'],
	['13:22', 'Bot 2', 'Thanks! Polishing now.'],
	['16:40', 'Bot 5', 'Approved the scraper changes ✅'],
	['18:05', 'leader Bot', 'Good day, squad. Tomorrow: a dashboard for request costs.'],
	['18:06', 'pc', 'Great work, all.'],
];

function chatNote(date: string, lines: Line[]): string {
	return [
		'---',
		`date: ${date}`,
		'example: true',
		'---',
		`# ${CHAT_NAME} — ${date}`,
		'',
		EXAMPLE_NOTE('Sample messages so you can see how Squad OS looks.'),
		...lines.map(([time, sender, text]) => formatMessage({ time, sender, text })),
		'',
	].join('\n');
}

interface TaskSeed {
	title: string;
	owner: string;
	status: 'todo' | 'doing' | 'done';
	dueIn: number | null;
}

const TASKS: TaskSeed[] = [
	{ title: 'Draft the weekly squad update', owner: 'Bot 2', status: 'doing', dueIn: 1 },
	{ title: 'Collect sources on new token launches', owner: 'Bot 1', status: 'todo', dueIn: 3 },
	{ title: 'Tune X API request batching', owner: 'X API Optimizer', status: 'doing', dueIn: 2 },
	{ title: 'Build a request-cost dashboard', owner: 'X API Engineer', status: 'todo', dueIn: 5 },
	{ title: 'Review the scraper changes', owner: 'Bot 5', status: 'todo', dueIn: -1 },
	{ title: 'Fix webhook retries on 429', owner: 'X API Engineer', status: 'done', dueIn: null },
	{ title: 'Scan new pairs for liquidity traps', owner: 'Memecoin Scanner', status: 'done', dueIn: null },
];

function taskNote(task: TaskSeed, today: string): string {
	const lines = ['---', `title: ${q(task.title)}`, `owner: ${q(task.owner)}`, `status: ${task.status}`];
	if (task.dueIn !== null) lines.push(`due: ${addDays(today, task.dueIn)}`);
	lines.push('example: true', '---', '', EXAMPLE_NOTE('Sample task. Move it on the board in Squad OS.'));
	return lines.join('\n');
}

export const SETTINGS_TEMPLATE = (fm: string) => `---
${fm}
---
# Squad OS settings

Squad OS reads these values. Change them here or on the Settings screen in Squad OS.

- **theme**: aurora, midnight, nebula, ember or frost
- **accent**: a colour such as "#8b5cf6" (keep the quotes)
- **sound**: true or false
- **volume**: 0 to 100
- **reduce_motion**: true turns off animations
- **haptics**: true or false (vibration, on phones that support it)
- **me**: your name in the chat, so your messages show on the right
- **open_on_startup**: true opens Squad OS when Obsidian starts
`;

function hasNotes(app: App, folderPath: string): boolean {
	const folder = app.vault.getFolderByPath(folderPath);
	return folder instanceof TFolder && folder.children.some((f) => f instanceof TFile && f.extension === 'md');
}

/** Creates missing folders, bot profiles and (if empty) example chat and tasks. */
export async function seedExampleData(app: App, settingsFrontmatter: string, now = new Date()): Promise<number> {
	let created = 0;
	const count = (file: TFile | null) => {
		if (file) created++;
	};
	for (const dir of [ROOT_DIR, BOTS_DIR, CHAT_DIR, TASKS_DIR]) await ensureFolder(app, dir);

	for (const bot of SQUAD) count(await createIfMissing(app, `${BOTS_DIR}/${safeFileName(bot.name)}.md`, botNote(bot)));

	const today = toYmd(now);
	if (!hasNotes(app, CHAT_DIR)) {
		const dayOne = addDays(today, -2);
		const dayTwo = addDays(today, -1);
		count(await createIfMissing(app, `${CHAT_DIR}/${dayOne}.md`, chatNote(dayOne, DAY_ONE)));
		count(await createIfMissing(app, `${CHAT_DIR}/${dayTwo}.md`, chatNote(dayTwo, DAY_TWO)));
	}
	if (!hasNotes(app, TASKS_DIR)) {
		for (const task of TASKS) count(await createIfMissing(app, `${TASKS_DIR}/${safeFileName(task.title)}.md`, taskNote(task, today)));
	}
	count(await createIfMissing(app, SETTINGS_PATH, SETTINGS_TEMPLATE(settingsFrontmatter)));
	return created;
}

/** Example chat and task notes (frontmatter `example: true`). Bot profiles are kept. */
export function findExampleFiles(app: App): TFile[] {
	const out: TFile[] = [];
	for (const dir of [CHAT_DIR, TASKS_DIR]) {
		const folder = app.vault.getFolderByPath(dir);
		if (!(folder instanceof TFolder)) continue;
		for (const f of folder.children) {
			if (!(f instanceof TFile) || f.extension !== 'md') continue;
			const fm = app.metadataCache.getFileCache(f)?.frontmatter;
			if (fm?.example === true) out.push(f);
		}
	}
	return out;
}

export async function removeExampleFiles(app: App, files: TFile[]): Promise<number> {
	let removed = 0;
	for (const file of files) {
		await trashFile(app, file);
		removed++;
	}
	return removed;
}
