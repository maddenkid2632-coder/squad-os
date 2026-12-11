// Bot profiles: a card per bot with role, status, message count and a
// 14-day activity sparkline. Tap opens the bot's note. Add bot makes a new
// profile; a bot's groups decide which group chats list it as a member.

import { setIcon } from 'obsidian';
import { relativeTime } from '../../data/dates';
import type { Bot, NewBot } from '../../types';
import { appBar, Screen, type OsContext } from '../context';
import { avatar, button, emptyState, skeleton, statusClass, statusText } from '../dom';
import { countLabel, listLabel } from '../format';
import { attachLongPress } from '../gestures';
import type { SheetAction } from '../overlays';
import { sparkline } from '../sparkline';
import { botColors } from '../themes';

const STATUSES = ['online', 'idle', 'busy', 'offline'] as const;

let pickerIds = 0;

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
		// Shown once loaded, so a new name can be checked against every profile.
		if (store.canCreateBots) button(bar.actions, { label: 'Add bot', icon: 'user-plus', cls: 'sq-icon-btn', onClick: () => this.addBot() });
		const senders = store.allSenders();
		const online = store.bots.filter((b) => statusClass(b.status) === 'is-online').length;
		bar.subtitle.setText(`${countLabel(store.bots.length, 'bot')} · ${online} online`);
		if (!senders.length) {
			const empty = emptyState(grid, 'bot', 'No bots yet', 'Each bot is a note in Squad OS/Bots. Add one here, or paste chat and create profiles from the names in it.');
			if (store.canCreateBots) button(empty, { label: 'Add bot', text: 'Add bot', icon: 'user-plus', cls: 'sq-pill is-accent', onClick: () => this.addBot() });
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
		// Opens the group the bot spoke in last, or else one it belongs to.
		const groups = store.groupsOf(bot.id);
		actions.push({ label: 'View messages', icon: 'messages-square', onClick: () => this.os.navigate('chat', { group: groups[0], botIds: [bot.id] }) });
		if (bot.path && store.canEditGroups && store.groups.length > 1) {
			actions.push({ label: 'Change groups', icon: 'users', onClick: () => this.editGroups(bot) });
		}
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
					info.createDiv({ cls: 'sq-muted', text: `In ${listLabel(names)}` });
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
			const path = await this.os.store.createProfile(bot);
			this.os.feedback('success');
			this.os.toast(`Created ${path}`, { icon: 'user-plus', action: { label: 'Open', onClick: () => this.os.openNote(path) } });
		} catch (error) {
			console.error('Squad OS: could not create profile', error);
			this.os.feedback('error');
			this.os.toast('Couldn’t create the profile note', { error: true });
		}
	}

	private addBot(): void {
		const { store } = this.os;
		this.os.sheet({
			title: 'Add bot',
			subtitle: 'Saved as a note in Squad OS/Bots',
			body: (el, close) => {
				const form = el.createEl('form', { cls: 'sq-form' });
				const input = (label: string, attr: Record<string, string>) => {
					const wrap = form.createEl('label', { cls: 'sq-field' });
					wrap.createSpan({ cls: 'sq-field-label', text: label });
					return wrap.createEl('input', { cls: 'sq-input', type: 'text', attr: { autocomplete: 'off', ...attr } });
				};
				const name = input('Name', { maxlength: '60', required: 'true', autocapitalize: 'words', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'next' });
				const role = input('Role (optional)', { maxlength: '80', placeholder: 'What it does', enterkeyhint: 'next' });
				const emoji = input('Emoji (optional)', { maxlength: '16', placeholder: 'Shown on its avatar', enterkeyhint: 'done' });
				// Return moves on to the next field; in the last one it adds the bot.
				const fields = [name, role, emoji];
				fields.forEach((field, i) => {
					field.addEventListener('keydown', (ev) => {
						const next = fields[i + 1];
						if (ev.key !== 'Enter' || ev.isComposing || !next) return;
						ev.preventDefault();
						next.focus();
					});
				});
				const error = createDiv({ cls: 'sq-form-error', attr: { role: 'alert' } });
				const clearError = () => error.setText('');
				// With one group there's nothing to pick: the bot is in Bot Squad.
				const picked = store.groups.length > 1 ? this.groupPicker(form, [store.currentGroup], clearError) : null;
				form.append(error);
				form.addEventListener('input', clearError);
				const submit = form.createEl('button', { cls: 'sq-btn sq-pill is-accent sq-form-submit', text: 'Add bot', attr: { type: 'submit' } });
				submit.dataset.sqQuiet = '1';
				form.addEventListener('submit', (ev) => {
					ev.preventDefault();
					const value = name.value.trim();
					const taken = value ? store.profileNamed(value) : undefined;
					const problem = !value ? 'Give the bot a name.' : taken ? `${taken.name} already has a profile.` : picked && !picked.size ? 'Pick at least one group.' : '';
					if (problem) {
						error.setText(problem);
						this.os.feedback('error');
						if (!value || taken) name.focus();
						return;
					}
					close();
					const groups = picked ? store.groups.filter((g) => picked.has(g.id)).map((g) => g.name) : [];
					void this.create(value, { role: role.value, emoji: emoji.value, status: 'online', groups });
				});
			},
		});
	}

	private async create(name: string, details: NewBot): Promise<void> {
		const { store } = this.os;
		try {
			const path = await store.createBot(name, details);
			const where = store.groups.length > 1 && details.groups?.length ? ` to ${listLabel(details.groups)}` : '';
			this.os.feedback('success');
			this.os.toast(`Added ${name}${where}`, { icon: 'user-plus', action: { label: 'Open', onClick: () => this.os.openNote(path) } });
		} catch (error) {
			console.error('Squad OS: could not add the bot', error);
			this.os.feedback('error');
			this.os.toast(`Couldn’t add ${name}`, { error: true });
		}
	}

	private editGroups(bot: Bot): void {
		const { store } = this.os;
		this.os.sheet({
			title: 'Change groups',
			subtitle: bot.name,
			body: (el, close) => {
				const form = el.createEl('form', { cls: 'sq-form' });
				const current = store.groups.filter((g) => store.isMember(bot, g.id)).map((g) => g.id);
				const error = createDiv({ cls: 'sq-form-error', attr: { role: 'alert' } });
				const picked = this.groupPicker(form, current, () => error.setText(''));
				form.append(error);
				const submit = form.createEl('button', { cls: 'sq-btn sq-pill is-accent sq-form-submit', text: 'Save', attr: { type: 'submit' } });
				submit.dataset.sqQuiet = '1';
				form.addEventListener('submit', (ev) => {
					ev.preventDefault();
					if (!picked.size) {
						error.setText('Pick at least one group.');
						this.os.feedback('error');
						return;
					}
					close();
					void this.saveGroups(bot, [...picked]);
				});
			},
		});
	}

	private async saveGroups(bot: Bot, ids: string[]): Promise<void> {
		const { store } = this.os;
		const names = store.groups.filter((g) => ids.includes(g.id)).map((g) => g.name);
		try {
			await store.setBotGroups(bot, ids);
			this.os.feedback('success');
			this.os.toast(`${bot.name} is in ${listLabel(names)}`, { icon: 'users' });
		} catch (error) {
			console.error('Squad OS: could not change groups', error);
			this.os.feedback('error');
			this.os.toast(`Couldn’t update ${bot.name}`, { error: true });
		}
	}

	/** A chip per group chat, ticked or not. Returns the picked ids, kept up to date. */
	private groupPicker(form: HTMLElement, initial: readonly string[], onChange: () => void): Set<string> {
		const picked = new Set(initial);
		const id = `sq-group-picker-${++pickerIds}`;
		const wrap = form.createDiv({ cls: 'sq-field' });
		wrap.createSpan({ cls: 'sq-field-label', text: 'Groups', attr: { id } });
		const row = wrap.createDiv({ cls: 'sq-group-picker', attr: { role: 'group', 'aria-labelledby': id } });
		for (const g of this.os.store.groups) {
			const on = picked.has(g.id);
			const chip = button(row, { label: g.name, text: g.name, icon: on ? 'check' : 'plus', cls: 'sq-chip-btn', pressed: on });
			chip.addEventListener('click', () => {
				const now = !picked.has(g.id);
				if (now) picked.add(g.id);
				else picked.delete(g.id);
				chip.setAttr('aria-pressed', String(now));
				const mark = chip.querySelector<HTMLElement>('.sq-icon');
				if (mark) setIcon(mark, now ? 'check' : 'plus');
				onChange();
			});
		}
		wrap.createSpan({ cls: 'sq-field-hint', text: 'The bot is listed as a member of each group you pick.' });
		return picked;
	}
}
