// Notification centre: a panel pulled down from the top that lists what
// changed since Squad OS was last open.

import { relativeTime, toYmd } from '../data/dates';
import { groupName } from '../data/paths';
import type { Notifications } from '../data/store';
import type { ChatMessage } from '../types';
import type { OsContext } from './context';
import { avatar, button, emptyState, icon, isElement, isHTMLElement, statusText } from './dom';
import { countLabel } from './format';
import { attachDrag } from './gestures';
import { animateSpring, SPRINGS } from './spring';

export class NotificationPanel {
	readonly el: HTMLElement;
	private readonly list: HTMLElement;
	private readonly heading: HTMLElement;
	private readonly sub: HTMLElement;
	private readonly clearBtn: HTMLButtonElement;
	private readonly detach: () => void;
	private progress = 0;
	private cancel: (() => void) | null = null;
	private restoreFocus: HTMLElement | null = null;
	private data: Notifications | null = null;
	isOpen = false;

	constructor(parent: HTMLElement, private readonly os: OsContext, private readonly clear: () => void) {
		const el = parent.createDiv({ cls: 'sq-notif', attr: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sq-notif-title' } });
		el.hidden = true;
		this.el = el;
		const backdrop = el.createDiv({ cls: 'sq-notif-backdrop' });
		// Same rule as sheets: only a tap that starts on the backdrop closes it.
		let pressed = false;
		backdrop.addEventListener('pointerdown', () => (pressed = true));
		backdrop.addEventListener('click', () => {
			if (!pressed) return;
			pressed = false;
			this.close();
		});
		const panel = el.createDiv({ cls: 'sq-notif-panel sq-glass' });
		const head = panel.createDiv({ cls: 'sq-notif-head' });
		const titles = head.createDiv({ cls: 'sq-notif-titles' });
		this.heading = titles.createEl('h2', { cls: 'sq-notif-title', text: 'Notifications', attr: { id: 'sq-notif-title', tabindex: '-1' } });
		this.sub = titles.createDiv({ cls: 'sq-notif-sub' });
		this.clearBtn = button(head, { label: 'Mark all as seen', text: 'Clear', cls: 'sq-pill is-small', onClick: () => this.clear() });
		button(head, { label: 'Close notifications', icon: 'x', cls: 'sq-icon-btn', quiet: true, onClick: () => this.close() });
		this.list = panel.createDiv({ cls: 'sq-notif-list' });
		const handle = panel.createDiv({ cls: 'sq-notif-handle', attr: { 'aria-hidden': 'true' } });
		handle.createDiv({ cls: 'sq-grab' });

		this.detach = attachDrag(panel, {
			axis: 'y',
			accept: (s) => {
				if (s.dy >= 0 || !this.isOpen) return false;
				const t = s.target;
				if (isElement(t) && (t.closest('.sq-notif-head') || t.closest('.sq-notif-handle'))) return true;
				const l = this.list;
				return l.scrollTop + l.clientHeight >= l.scrollHeight - 2;
			},
			onStart: () => this.cancel?.(),
			onMove: (s) => this.setProgress(Math.max(0, Math.min(1, 1 + s.dy / Math.max(1, panel.offsetHeight)))),
			onEnd: (s) => {
				if (this.progress < 0.75 || s.vy < -0.4) this.close(s.vy);
				else this.animateTo(1, 0);
			},
			onCancel: () => this.animateTo(1, 0),
		});
	}

	render(n: Notifications): void {
		this.data = n;
		const { store } = this.os;
		this.list.empty();
		this.sub.setText(n.since ? `Since ${relativeTime(n.since)}` : 'Shows what changed between visits');
		this.clearBtn.disabled = n.count === 0;
		if (!n.count) {
			emptyState(this.list, 'circle-check-big', 'You’re all caught up', n.since ? 'Nothing new since you last opened Squad OS.' : 'New messages and task changes will show up here next time.');
			return;
		}
		if (n.messages.length) {
			const section = this.section(countLabel(n.messages.length, 'new message'));
			// One row per bot in each group, newest first.
			const rows = new Map<string, ChatMessage[]>();
			for (const m of n.messages) {
				const key = `${m.group}|${store.botFor(m.sender).id}`;
				const row = rows.get(key) ?? [];
				row.push(m);
				rows.set(key, row);
			}
			const showGroup = store.groups.length > 1;
			for (const msgs of rows.values()) {
				const latest = msgs[0];
				const oldest = msgs[msgs.length - 1];
				if (!latest || !oldest) continue;
				const bot = store.botFor(latest.sender);
				const count = countLabel(msgs.length, 'new message') + (showGroup ? ` in ${store.group(latest.group)?.name ?? groupName(latest.group)}` : '');
				const b = this.item(section, `${bot.name}: ${count}. ${latest.text}`, () =>
					this.go(() => this.os.navigate('chat', { group: oldest.group, messageId: oldest.id, date: oldest.date })),
				);
				avatar(b, bot, 'sm');
				const main = b.createSpan({ cls: 'sq-notif-main', attr: { 'aria-hidden': 'true' } });
				const top = main.createSpan({ cls: 'sq-notif-top' });
				top.createSpan({ cls: 'sq-notif-name', text: bot.name });
				top.createSpan({ cls: 'sq-notif-time', text: relativeTime(latest.ts) });
				main.createSpan({ cls: 'sq-notif-count', text: count });
				main.createSpan({ cls: 'sq-notif-text', text: latest.text });
			}
		}
		if (n.tasks.length) {
			const section = this.section(countLabel(n.tasks.length, 'task update'));
			const today = toYmd(new Date());
			for (const t of n.tasks) {
				const where = t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'To do';
				const b = this.item(section, `${t.title}. ${where}`, () => this.go(() => this.os.navigate('tasks', { column: t.status })));
				icon(b.createSpan({ cls: `sq-notif-glyph is-${t.status}` }), t.status === 'done' ? 'circle-check-big' : t.status === 'doing' ? 'zap' : 'list-todo');
				const main = b.createSpan({ cls: 'sq-notif-main', attr: { 'aria-hidden': 'true' } });
				const top = main.createSpan({ cls: 'sq-notif-top' });
				top.createSpan({ cls: 'sq-notif-name', text: t.title });
				top.createSpan({ cls: 'sq-notif-time', text: relativeTime(t.mtime) });
				const overdue = t.status !== 'done' && t.due !== null && t.due < today;
				main.createSpan({ cls: 'sq-notif-text', text: `${where}${t.owner ? ` · ${t.owner}` : ''}${overdue ? ' · overdue' : ''}` });
			}
		}
		if (n.bots.length) {
			const section = this.section(countLabel(n.bots.length, 'profile update'));
			for (const bot of n.bots) {
				const b = this.item(section, `${bot.name} profile updated. ${statusText(bot.status)}`, () => this.go(() => this.os.navigate('bots')));
				avatar(b, bot, 'sm');
				const main = b.createSpan({ cls: 'sq-notif-main', attr: { 'aria-hidden': 'true' } });
				const top = main.createSpan({ cls: 'sq-notif-top' });
				top.createSpan({ cls: 'sq-notif-name', text: bot.name });
				top.createSpan({ cls: 'sq-notif-time', text: relativeTime(bot.mtime) });
				main.createSpan({ cls: 'sq-notif-text', text: `Profile updated · ${statusText(bot.status)}` });
			}
		}
	}

	private section(title: string): HTMLElement {
		const s = this.list.createEl('section', { cls: 'sq-notif-section' });
		s.createEl('h3', { cls: 'sq-notif-section-title', text: title });
		return s.createDiv({ cls: 'sq-notif-items' });
	}

	private item(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
		return button(parent, { label, cls: 'sq-notif-item', onClick });
	}

	private go(fn: () => void): void {
		this.close();
		fn();
	}

	/** Starts following a finger from the top of the screen. */
	beginDrag(): void {
		this.cancel?.();
		if (!this.isOpen) {
			const active = activeDocument.activeElement;
			this.restoreFocus = isHTMLElement(active) ? active : null;
			if (this.data) this.render(this.data);
		}
		this.el.hidden = false;
	}

	drag(p: number): void {
		this.setProgress(Math.max(0, Math.min(1, p)));
	}

	endDrag(open: boolean, velocity: number): void {
		if (open) this.open(velocity);
		else this.close(velocity);
	}

	open(velocity = 0): void {
		if (!this.isOpen) this.os.feedback('open');
		this.beginDrag();
		this.isOpen = true;
		this.el.addClass('is-open');
		this.animateTo(1, velocity * 2, () => this.heading.focus({ preventScroll: true }));
	}

	close(velocity = 0): void {
		if (this.el.hidden) return;
		if (this.isOpen) this.os.feedback('close');
		this.isOpen = false;
		this.el.removeClass('is-open');
		this.animateTo(0, velocity * 2, () => {
			this.el.hidden = true;
			if (this.restoreFocus?.isConnected) this.restoreFocus.focus({ preventScroll: true });
			this.restoreFocus = null;
		});
	}

	private setProgress(p: number): void {
		this.progress = p;
		this.el.setCssProps({ '--sq-p': p.toFixed(4) });
	}

	private animateTo(to: number, velocity: number, done?: () => void): void {
		this.cancel?.();
		this.cancel = animateSpring(this.progress, to, (v) => this.setProgress(v), {
			...SPRINGS.snappy,
			velocity,
			instant: this.os.reducedMotion,
			onDone: () => {
				this.cancel = null;
				done?.();
			},
		});
	}

	destroy(): void {
		this.cancel?.();
		this.detach();
		this.el.remove();
	}
}
