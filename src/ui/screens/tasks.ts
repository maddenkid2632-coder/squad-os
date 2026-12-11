// Task board: To do, Doing, Done. Tap to move a card; no dragging needed.
// Moves are written back to the task note's frontmatter.

import { addDays, toYmd } from '../../data/dates';
import type { DataKind, Task, TaskStatus } from '../../types';
import { appBar, Screen, type NavParams, type OsContext } from '../context';
import { avatar, button, emptyState, icon, isHTMLElement, skeleton } from '../dom';
import { dayLabel } from '../format';

interface Column {
	status: TaskStatus;
	title: string;
	icon: string;
	empty: string;
}

const COLUMNS: readonly Column[] = [
	{ status: 'todo', title: 'To do', icon: 'list-todo', empty: 'Nothing waiting.' },
	{ status: 'doing', title: 'Doing', icon: 'zap', empty: 'Nothing in progress.' },
	{ status: 'done', title: 'Done', icon: 'circle-check-big', empty: 'Nothing finished yet.' },
];

const NEXT: Record<TaskStatus, { to: TaskStatus; label: string; icon: string }> = {
	todo: { to: 'doing', label: 'Start', icon: 'arrow-right' },
	doing: { to: 'done', label: 'Done', icon: 'check' },
	done: { to: 'todo', label: 'Reopen', icon: 'undo-2' },
};

const columnTitle = (s: TaskStatus) => COLUMNS.find((c) => c.status === s)?.title ?? s;

export class TasksScreen extends Screen {
	readonly title = 'Tasks';
	private board: HTMLElement | null = null;
	private lists = new Map<TaskStatus, HTMLElement>();
	private segments: HTMLButtonElement[] = [];
	private column = 0;
	private arriving: string | null = null;
	private frame = 0;

	constructor(os: OsContext, params: NavParams = {}) {
		super(os, 'tasks', params);
		const i = COLUMNS.findIndex((c) => c.status === params.column);
		if (i >= 0) this.column = i;
		this.own(() => window.cancelAnimationFrame(this.frame));
	}

	update(kinds: ReadonlySet<DataKind>): void {
		if (kinds.has('tasks') || kinds.has('bots') || kinds.has('settings')) this.render();
	}

	setParams(params: NavParams): void {
		this.params = params;
		const i = COLUMNS.findIndex((c) => c.status === params.column);
		if (i >= 0) this.column = i;
		this.render();
		this.scrollToColumn(this.column, false);
	}

	render(): void {
		const keepLeft = this.board?.scrollLeft;
		const keepTops = new Map([...this.lists].map(([s, el]) => [s, el.scrollTop]));
		this.el.empty();
		this.lists.clear();
		this.segments = [];
		const { store } = this.os;
		const open = store.openTasks().length;
		const today = toYmd(new Date());
		const overdue = store.openTasks().filter((t) => t.due !== null && t.due < today).length;
		const bar = appBar(this.el, this.os, 'Tasks', store.loaded ? [`${open} open`, overdue ? `${overdue} overdue` : ''].filter(Boolean).join(' · ') : '');
		if (store.canWriteTasks) button(bar.actions, { label: 'New task', icon: 'plus', cls: 'sq-icon-btn', onClick: () => this.newTask() });

		const seg = this.el.createDiv({ cls: 'sq-segments sq-glass', attr: { role: 'group', 'aria-label': 'Columns' } });
		COLUMNS.forEach((c, i) => {
			const n = store.tasks.filter((t) => t.status === c.status).length;
			const b = button(seg, { label: `${c.title}, ${n}`, cls: 'sq-segment', onClick: () => this.scrollToColumn(i, true) });
			b.createSpan({ cls: 'sq-segment-text', text: c.title, attr: { 'aria-hidden': 'true' } });
			b.createSpan({ cls: 'sq-segment-count', text: String(n), attr: { 'aria-hidden': 'true' } });
			this.segments.push(b);
		});

		const board = this.el.createDiv({ cls: 'sq-board', attr: { 'data-sq-hscroll': '' } });
		this.board = board;
		for (const c of COLUMNS) {
			const col = board.createEl('section', { cls: `sq-col is-${c.status}`, attr: { 'aria-label': c.title } });
			const head = col.createDiv({ cls: 'sq-col-head' });
			icon(head, c.icon);
			head.createEl('h3', { cls: 'sq-col-title', text: c.title });
			const list = col.createDiv({ cls: 'sq-col-list' });
			this.lists.set(c.status, list);
			if (!store.loaded) {
				for (let i = 0; i < 2; i++) skeleton(list, 'sq-skel-task');
				continue;
			}
			const tasks = store.tasks.filter((t) => t.status === c.status);
			if (!tasks.length) emptyState(list, c.icon, c.empty, c.status === 'todo' && store.canWriteTasks ? 'Tap + to add a task.' : '');
			tasks.forEach((t, i) => this.card(list, t, today, i));
			list.scrollTop = keepTops.get(c.status) ?? 0;
		}
		board.addEventListener('scroll', () => this.onBoardScroll(), { passive: true });
		if (keepLeft !== undefined) board.scrollLeft = keepLeft;
		else window.requestAnimationFrame(() => this.scrollToColumn(this.column, false));
		this.markSegment(this.column);
		this.arriving = null;
	}

	private card(list: HTMLElement, task: Task, today: string, i: number): void {
		const { store, locale } = this.os;
		const owner = task.owner ? store.botFor(task.owner) : null;
		const card = list.createEl('article', { cls: `sq-task sq-glass is-${task.status}` });
		card.setCssProps({ '--sq-i': String(i) });
		if (owner) card.setCssProps({ '--sq-c': owner.color });
		if (this.arriving === task.path) card.addClass(task.status === 'done' ? 'is-arriving is-celebrating' : 'is-arriving');

		const due = this.dueInfo(task, today, locale);
		const label = [task.title, owner ? `Owner ${owner.name}` : 'No owner', due?.text ?? ''].filter(Boolean).join('. ');
		const main = button(card, { label: `${label}. More actions`, cls: 'sq-task-main', onClick: () => this.actions(task) });
		main.createSpan({ cls: 'sq-task-title', text: task.title, attr: { 'aria-hidden': 'true' } });
		const meta = main.createSpan({ cls: 'sq-task-meta', attr: { 'aria-hidden': 'true' } });
		if (owner) {
			const o = meta.createSpan({ cls: 'sq-task-owner' });
			avatar(o, owner, 'xs');
			o.createSpan({ text: owner.name });
		}
		if (due) meta.createSpan({ cls: `sq-chip ${due.cls}`, text: due.text });
		if (task.example) meta.createSpan({ cls: 'sq-chip is-example', text: 'Example' });

		if (store.canWriteTasks) {
			const next = NEXT[task.status];
			button(card, {
				label: `Move “${task.title}” to ${columnTitle(next.to)}`,
				text: next.label,
				icon: next.icon,
				cls: `sq-task-move is-to-${next.to}`,
				quiet: true,
				onClick: () => void this.move(task, next.to),
			});
		}
	}

	private dueInfo(task: Task, today: string, locale: string | undefined): { text: string; cls: string } | null {
		if (!task.due) return null;
		if (task.status === 'done') return { text: `Due ${dayLabel(task.due, today, locale)}`, cls: 'is-muted' };
		if (task.due < today) return { text: `Overdue · ${dayLabel(task.due, today, locale)}`, cls: 'is-danger' };
		if (task.due === today) return { text: 'Due today', cls: 'is-warn' };
		if (task.due === addDays(today, 1)) return { text: 'Due tomorrow', cls: 'is-soon' };
		return { text: `Due ${dayLabel(task.due, today, locale)}`, cls: 'is-muted' };
	}

	private actions(task: Task): void {
		const { store } = this.os;
		this.os.sheet({
			title: task.title,
			subtitle: [task.owner || 'No owner', task.due ? `due ${task.due}` : ''].filter(Boolean).join(' · '),
			actions: [
				...(store.canWriteTasks
					? COLUMNS.map((c) => ({
							label: c.status === task.status ? `In ${c.title}` : `Move to ${c.title}`,
							icon: c.icon,
							disabled: c.status === task.status,
							onClick: () => void this.move(task, c.status),
						}))
					: []),
				{ label: 'Open note', icon: 'file-text', onClick: () => this.os.openNote(task.path) },
			],
		});
	}

	private async move(task: Task, to: TaskStatus, isUndo = false): Promise<void> {
		const from = task.status;
		if (from === to) return;
		this.arriving = task.path;
		this.os.feedback(to === 'done' ? 'success' : 'select');
		try {
			await this.os.store.moveTask(task, to);
		} catch (error) {
			console.error('Squad OS: could not move task', error);
			this.os.feedback('error');
			this.os.toast(`Couldn’t update “${task.title}”`, { error: true });
			return;
		}
		if (isUndo) return;
		this.os.toast(to === 'done' ? `Done: ${task.title}` : `Moved to ${columnTitle(to)}`, {
			icon: to === 'done' ? 'circle-check-big' : 'arrow-right',
			action: { label: 'Undo', onClick: () => void this.move(task, from, true) },
		});
	}

	private newTask(): void {
		const { store } = this.os;
		this.os.sheet({
			title: 'New task',
			subtitle: 'Saved as a note in Squad OS/Tasks',
			body: (el, close) => {
				const form = el.createEl('form', { cls: 'sq-form' });
				const field = (label: string) => {
					const wrap = form.createEl('label', { cls: 'sq-field' });
					wrap.createSpan({ cls: 'sq-field-label', text: label });
					return wrap;
				};
				const title = field('Title').createEl('input', { cls: 'sq-input', type: 'text', attr: { maxlength: '140', required: 'true', enterkeyhint: 'done' } });
				const owner = field('Owner').createEl('select', { cls: 'sq-input dropdown' });
				owner.createEl('option', { text: 'No owner', value: '' });
				for (const b of store.bots) owner.createEl('option', { text: b.name, value: b.name });
				const due = field('Due date (optional)').createEl('input', { cls: 'sq-input', type: 'date' });
				const submit = form.createEl('button', { cls: 'sq-btn sq-pill is-accent sq-form-submit', text: 'Create task', attr: { type: 'submit' } });
				submit.dataset.sqQuiet = '1';
				form.addEventListener('submit', (ev) => {
					ev.preventDefault();
					const value = title.value.trim();
					if (!value) {
						this.os.feedback('error');
						title.focus();
						return;
					}
					close();
					void (async () => {
						try {
							await store.addTask(value, owner.value, due.value || null);
							this.os.feedback('success');
							this.os.toast(`Created “${value}”`, { icon: 'plus' });
						} catch (error) {
							console.error('Squad OS: could not create task', error);
							this.os.feedback('error');
							this.os.toast('Couldn’t create the task', { error: true });
						}
					})();
				});
			},
		});
	}

	private onBoardScroll(): void {
		if (this.frame) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			const board = this.board;
			const first = board?.firstElementChild;
			if (!board || !isHTMLElement(first)) return;
			const width = first.offsetWidth || board.clientWidth;
			const i = Math.max(0, Math.min(COLUMNS.length - 1, Math.round(board.scrollLeft / Math.max(1, width))));
			if (i !== this.column) {
				this.column = i;
				this.markSegment(i);
			}
		});
	}

	private markSegment(i: number): void {
		this.segments.forEach((b, j) => {
			b.toggleClass('is-active', i === j);
			b.setAttr('aria-current', i === j ? 'true' : 'false');
		});
	}

	private scrollToColumn(i: number, animate: boolean): void {
		const board = this.board;
		const col = board?.children[i];
		if (!board || !isHTMLElement(col)) return;
		this.column = i;
		this.markSegment(i);
		const pad = parseFloat(getComputedStyle(board).scrollPaddingLeft) || 0;
		board.scrollTo({ left: col.offsetLeft - pad, behavior: animate && !this.os.reducedMotion ? 'smooth' : 'auto' });
	}
}
