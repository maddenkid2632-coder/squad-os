// Bot profiles: a card per bot with role, status, message count and a
// 14-day activity sparkline. Tap opens the bot's note.

import { relativeTime } from '../../data/dates';
import type { Bot } from '../../types';
import { appBar, Screen, type OsContext } from '../context';
import { avatar, button, emptyState, skeleton, statusClass, statusText } from '../dom';
import { countLabel, listLabel } from '../format';
import { attachLongPress } from '../gestures';
import type { SheetAction } from '../overlays';
import { sparkline } from '../sparkline';
import { botColors } from '../themes';

const STATUSES = ['online', 'idle', 'busy', 'offline'] as const;

export class BotsScreen extends Screen {
	readonly title = 'Bots';
	private scroller: HTMLElement | null = null;

	constructor(os: OsContext) {
		super(os, 'bots');
	}

	scrollEl(): HTMLElement | null {
		return this.scroller;
	}

	render(): void {
		const keep = this.scroller?.scrollTop ?? 0;
		this.el.empty();
		const { store } = this.os;
		const bar = appBar(this.el, this.os, 'Bots');
		const scroller = this.el.createDiv({ cls: 'sq-scroll' });
		this.scroller = scroller;
		const grid = scroller.createDiv({ cls: 'sq-bot-grid' });
		if (!store.loaded) {
			for (let i = 0; i < 4; i++) skeleton(grid, 'sq-skel-card');
			return;
		}
		const senders = store.allSenders();
		const online = store.bots.filter((b) => statusClass(b.status) === 'is-online').length;
		bar.subtitle.setText(`${countLabel(store.bots.length, 'bot')} · ${online} online`);
		if (!senders.length) {
			emptyState(grid, 'bot', 'No bots yet', 'Add a note per bot in Squad OS/Bots, or paste chat and create profiles from it.');
			return;
		}
		const counts = store.countsByBot();
		const last = store.lastActive();
		senders.forEach((bot, i) => this.card(grid, bot, counts.get(bot.id) ?? 0, last.get(bot.id), i));
		scroller.scrollTop = keep;
	}

	private card(grid: HTMLElement, bot: Bot, count: number, lastTs: number | undefined, i: number): void {
		const colors = botColors(bot.color, this.os.palette);
		const label = bot.path ? `${bot.name}. ${statusText(bot.status)}. Opens the profile note` : `${bot.name}. No profile note yet`;
		const b = button(grid, { label, cls: 'sq-bot-card sq-glass', quiet: true });
		b.setCssProps({ '--sq-c': bot.color, '--sq-c-name': colors.name, '--sq-i': String(i) });
		const top = b.createSpan({ cls: 'sq-bot-top' });
		const av = top.createSpan({ cls: 'sq-bot-avatar' });
		avatar(av, bot, 'lg');
		av.createSpan({ cls: `sq-status-dot ${statusClass(bot.status)}`, attr: { 'aria-hidden': 'true' } });
		const id = top.createSpan({ cls: 'sq-bot-id' });
		id.createSpan({ cls: 'sq-bot-name', text: bot.name });
		id.createSpan({ cls: 'sq-bot-role', text: bot.role || (bot.path ? 'No role yet' : 'Seen in chat') });
		top.createSpan({ cls: `sq-status-pill ${statusClass(bot.status)}`, text: statusText(bot.status), attr: { 'aria-hidden': 'true' } });
		const stats = b.createSpan({ cls: 'sq-bot-stats' });
		stats.createSpan({ cls: 'sq-bot-stat', text: countLabel(count, 'message') });
		stats.createSpan({ cls: 'sq-bot-stat', text: lastTs ? `Active ${relativeTime(lastTs)}` : 'No messages yet' });
		const activity = this.os.store.activity(bot.id, 14);
		const chart = b.createSpan({ cls: 'sq-bot-chart' });
		sparkline(chart, activity, `Messages per day, last 14 days: ${activity.join(', ')}`);
		b.addEventListener('click', () => {
			if (bot.path) {
				this.os.feedback('open');
				this.os.openNote(bot.path);
			} else {
				this.details(bot);
			}
		});
		b.addEventListener('keydown', (ev) => {
			if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
				ev.preventDefault();
				this.details(bot);
			}
		});
		attachLongPress(b, () => this.details(bot));
	}

	private details(bot: Bot): void {
		const { store } = this.os;
		this.os.feedback('long');
		const actions: SheetAction[] = [];
		if (bot.path) {
			const path = bot.path;
			actions.push({ label: 'Open profile note', icon: 'file-text', onClick: () => this.os.openNote(path) });
		} else if (store.canWriteBots) {
			actions.push({ label: 'Create profile note', icon: 'user-plus', onClick: () => void this.createProfile(bot) });
		}
		// Opens the group the bot spoke in last.
		const groups = store.groupsOf(bot.id);
		actions.push({ label: 'View messages', icon: 'messages-square', onClick: () => this.os.navigate('chat', { group: groups[0], botIds: [bot.id] }) });
		if (bot.path && store.canWriteBots) {
			for (const s of STATUSES) {
				actions.push({
					label: s === bot.status ? `${statusText(s)} (current)` : `Set status: ${statusText(s)}`,
					icon: 'circle-dot',
					disabled: s === bot.status,
					onClick: () => void this.setStatus(bot, s),
				});
			}
		}
		this.os.sheet({
			title: bot.name,
			subtitle: [bot.role, statusText(bot.status)].filter(Boolean).join(' · '),
			body: (el) => {
				const row = el.createDiv({ cls: 'sq-sheet-bot' });
				avatar(row, bot, 'lg');
				const info = row.createDiv({ cls: 'sq-sheet-bot-info' });
				info.createDiv({ text: countLabel(store.countsByBot().get(bot.id) ?? 0, 'message') });
				if (store.groups.length > 1 && groups.length) {
					const names = groups.map((id) => store.group(id)?.name ?? id);
					info.createDiv({ cls: 'sq-muted', text: `Talks in ${listLabel(names)}` });
				}
				if (bot.aliases.length) info.createDiv({ cls: 'sq-muted', text: `Also known as ${bot.aliases.join(', ')}` });
				if (bot.path) info.createDiv({ cls: 'sq-muted', text: bot.path });
			},
			actions,
		});
	}

	private async setStatus(bot: Bot, status: string): Promise<void> {
		try {
			await this.os.store.setBotStatus(bot, status);
			this.os.feedback('success');
			this.os.toast(`${bot.name} is now ${status}`, { icon: 'circle-dot' });
		} catch (error) {
			console.error('Squad OS: could not set status', error);
			this.os.feedback('error');
			this.os.toast(`Couldn’t update ${bot.name}`, { error: true });
		}
	}

	private async createProfile(bot: Bot): Promise<void> {
		try {
			const path = await this.os.store.createBot(bot.name);
			this.os.feedback('success');
			this.os.toast(`Created ${path}`, { icon: 'user-plus', action: { label: 'Open', onClick: () => this.os.openNote(path) } });
		} catch (error) {
			console.error('Squad OS: could not create profile', error);
			this.os.feedback('error');
			this.os.toast('Couldn’t create the profile note', { error: true });
		}
	}
}
