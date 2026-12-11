import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMessage, parseChatFile } from '../src/data/chatFormat';
import { addDays } from '../src/data/dates';
import { normKey } from '../src/data/names';
import { chatPath, parseChatPath } from '../src/data/paths';
import { RECENT_DAYS, SquadStore } from '../src/data/store';
import type { AppendResult, Bot, ChatGroup, DataChange, DataKind, DataSource, NewMessage, Task } from '../src/types';

const MAIN = 'Squad OS/Chat';
const XI = 'Squad OS/Chat/X Insider';
const DAY = '2026-12-10';

function profile(name: string): Bot {
	return { id: normKey(name), name, role: '', color: '#60a5fa', emoji: '', status: 'online', aliases: [], path: `Squad OS/Bots/${name}.md`, mtime: 0, example: false };
}

/** Chat notes kept in memory, shaped like the Markdown source. */
class FakeSource implements DataSource {
	groups: ChatGroup[] = [
		{ id: MAIN, name: 'Bot Squad', main: true },
		{ id: XI, name: 'X Insider', main: false },
	];
	bots = [profile('leader Bot'), profile('Bot 1')];
	files = new Map<string, string>();
	created = new Map<string, number>();
	appended: { group: string; messages: NewMessage[] }[] = [];
	private listeners = new Set<(change: DataChange) => void>();

	async getBots(): Promise<Bot[]> {
		return this.bots;
	}

	async getTasks(): Promise<Task[]> {
		return [];
	}

	async listGroups(): Promise<ChatGroup[]> {
		return this.groups;
	}

	async listChatDates(group: string): Promise<string[]> {
		const dates: string[] = [];
		for (const path of this.files.keys()) {
			const day = parseChatPath(path);
			if (day && day.folder === group) dates.push(day.date);
		}
		return dates.sort();
	}

	async getMessages(group: string, date: string) {
		const path = chatPath(date, group);
		const content = this.files.get(path);
		return content === undefined ? [] : parseChatFile(content, date, path, group);
	}

	dayInfo(group: string, date: string) {
		const at = this.created.get(chatPath(date, group)) ?? 0;
		return { mtime: at, ctime: at };
	}

	onChange(listener: (change: DataChange) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	async appendMessages(group: string, messages: NewMessage[]): Promise<AppendResult> {
		this.appended.push({ group, messages });
		return { added: messages.length, duplicates: 0, dates: [], replaced: [] };
	}

	/** Writes a day note from lines like "09:00 Bot 1: text". */
	day(group: string, date: string, lines: string[], createdAt = 0): string {
		const path = chatPath(date, group);
		const body = lines.map((line) => {
			const [, time = '', sender = '', text = ''] = /^(\d\d:\d\d) ([^:]+): (.*)$/.exec(line) ?? [];
			return formatMessage({ time, sender, text });
		});
		this.files.set(path, body.join('\n') + '\n');
		this.created.set(path, createdAt);
		return path;
	}

	/** Reports changed paths, as vault events would. */
	changed(paths: string[], kinds: DataKind[] = ['chat']): void {
		for (const listener of this.listeners) listener({ kinds: new Set(kinds), paths: new Set(paths) });
	}
}

/** Resolves once the store has handled the next change. */
function nextUpdate(store: SquadStore): Promise<void> {
	return new Promise((resolve) => {
		const off = store.subscribe(() => {
			off();
			resolve();
		});
	});
}

async function setup(fill: (source: FakeSource) => void = () => {}) {
	const source = new FakeSource();
	fill(source);
	const store = new SquadStore(source);
	await store.init();
	return { source, store };
}

const twoGroups = (s: FakeSource) => {
	s.day(MAIN, DAY, ['09:00 Bot 1: hi', '09:01 Stranger: yo']);
	s.day(XI, DAY, ['09:02 Insider 1: gm', '09:03 Bot 1: also here']);
};

test('each group keeps its own messages, and all of them can be read together', async () => {
	const { store } = await setup((s) => {
		s.day(MAIN, DAY, ['09:00 leader Bot: standup', '09:05 Bot 1: on it']);
		s.day(XI, DAY, ['09:02 Insider 1: gm']);
	});
	assert.deepEqual(store.groups.map((g) => g.name), ['Bot Squad', 'X Insider']);
	assert.deepEqual(store.messages(MAIN).map((m) => m.text), ['standup', 'on it']);
	assert.deepEqual(store.messages(XI).map((m) => [m.group, m.text]), [[XI, 'gm']]);
	assert.deepEqual(store.messages().map((m) => m.text), ['standup', 'gm', 'on it']);
	assert.equal(store.messagesOn(DAY, XI).length, 1);
	assert.equal(store.messagesOn(DAY).length, 3);
	assert.deepEqual(store.latest(1, MAIN).map((m) => m.text), ['on it']);
	assert.deepEqual(store.latest(1).map((m) => m.text), ['on it']);
});

test('dates and older days are tracked per group', async () => {
	const { store } = await setup((s) => {
		s.day(MAIN, DAY, ['09:00 leader Bot: hi']);
		for (let i = 0; i < RECENT_DAYS + 5; i++) s.day(XI, addDays(DAY, -i), [`10:00 Insider 1: day ${i}`]);
	});
	assert.deepEqual(store.datesOf(MAIN), [DAY]);
	assert.equal(store.datesOf(XI).length, RECENT_DAYS + 5);
	assert.equal(store.hasOlder(MAIN), false);
	assert.equal(store.hasOlder(XI), true);
	assert.equal(store.allLoaded(XI), false);
	assert.equal(store.messages(XI).length, RECENT_DAYS);
	await store.loadOlder(XI);
	assert.equal(store.hasOlder(XI), false);
	assert.equal(store.allLoaded(XI), true);
	assert.equal(store.allLoaded(), true);
	assert.equal(store.messages(XI).length, RECENT_DAYS + 5);
});

test('Bot Squad lists every profile; another group lists only who spoke in it', async () => {
	const { store } = await setup(twoGroups);
	assert.deepEqual(store.groupSenders(MAIN).map((b) => b.name), ['leader Bot', 'Bot 1', 'Stranger']);
	assert.deepEqual(store.groupSenders(XI).map((b) => b.name), ['Bot 1', 'Insider 1']);
});

test('a bot’s groups are listed with the most recent first, and counts cover every group', async () => {
	const { store } = await setup(twoGroups);
	assert.deepEqual(store.groupsOf(normKey('Bot 1')), [XI, MAIN]);
	assert.deepEqual(store.groupsOf(normKey('Insider 1')), [XI]);
	assert.deepEqual(store.groupsOf(normKey('leader Bot')), []);
	assert.equal(store.countsByBot().get(normKey('Bot 1')), 2);
	assert.equal(store.allSenders().length, 4);
});

test('the chosen group falls back to Bot Squad when its folder is gone', async () => {
	const { store } = await setup();
	assert.equal(store.currentGroup, MAIN);
	store.selectGroup(XI);
	assert.equal(store.currentGroup, XI);
	store.selectGroup('Squad OS/Chat/Gone');
	assert.equal(store.currentGroup, MAIN);
});

test('new messages are counted per group, and an older "seen" record still covers Bot Squad', async () => {
	const { source, store } = await setup((s) => {
		s.day(MAIN, DAY, ['09:00 leader Bot: one', '09:01 Bot 1: two']);
		s.day(XI, DAY, ['09:02 Insider 1: gm']);
	});
	const base = store.snapshot(1000);
	assert.deepEqual(base.seen, { [DAY]: 2, [`X Insider/${DAY}`]: 1 });

	const edited = source.day(XI, DAY, ['09:02 Insider 1: gm', '09:30 Insider 2: wagmi']);
	const fresh = source.day(XI, addDays(DAY, 1), ['08:00 Insider 1: new day'], 5000);
	const done = nextUpdate(store);
	source.changed([edited, fresh]);
	await done;
	assert.deepEqual(
		store.notifications(base).messages.map((m) => [m.group, m.text]),
		[
			[XI, 'new day'],
			[XI, 'wagmi'],
		],
	);

	const beforeGroups = { since: 1000, seen: { [DAY]: 1 } };
	assert.deepEqual(store.notifications(beforeGroups).messages.map((m) => m.text), ['new day', 'two']);
});

test('a group folder that appears loads its recent days, and one that goes is dropped', async () => {
	const { source, store } = await setup((s) => s.day(MAIN, DAY, ['09:00 leader Bot: hi']));
	const ALPHA = 'Squad OS/Chat/Alpha';
	source.groups = [source.groups[0]!, { id: ALPHA, name: 'Alpha', main: false }];
	source.day(ALPHA, DAY, ['09:00 Alpha 1: hello']);
	const done = nextUpdate(store);
	source.changed([ALPHA]);
	await done;
	assert.deepEqual(store.groups.map((g) => g.name), ['Bot Squad', 'Alpha']);
	assert.deepEqual(store.messages(ALPHA).map((m) => m.text), ['hello']);
	assert.equal(store.group(XI), undefined);
	assert.deepEqual(store.messages(XI), []);
});

test('pasted messages go to the group they are for', async () => {
	const { source, store } = await setup();
	await store.appendMessages(XI, [{ date: DAY, time: '09:00', sender: 'Insider 1', text: 'gm' }]);
	assert.deepEqual(source.appended.map((a) => a.group), [XI]);
});

test('the newest message’s group is found overall and for one day', async () => {
	const yesterday = addDays(DAY, -1);
	const { store } = await setup((s) => {
		s.day(MAIN, DAY, ['09:00 leader Bot: early', '18:00 Bot 1: late']);
		s.day(XI, DAY, ['12:00 Insider 1: noon']);
		s.day(MAIN, yesterday, ['08:00 Bot 1: morning']);
		s.day(XI, yesterday, ['23:00 Insider 1: night']);
	});
	assert.equal(store.newestGroup(), MAIN);
	assert.equal(store.newestGroup(yesterday), XI);
	assert.equal(store.newestGroup(addDays(DAY, 1)), undefined);
});
