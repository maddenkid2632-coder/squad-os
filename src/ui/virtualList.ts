// Windowed list for long chat timelines. Only rows near the viewport are in
// the DOM; spacers stand in for the rest. Rows can have any height: each is
// measured once rendered, and the scroll position is kept steady when
// heights change or rows are added above.

export interface VirtualListOptions<T> {
	scroller: HTMLElement;
	key: (item: T) => string;
	/** Best guess of a row's height before it is measured. */
	estimate: (item: T, width: number) => number;
	render: (item: T) => HTMLElement;
	/** Extra pixels rendered above and below the viewport. */
	overscan?: number;
	/** Called after scrolling settles on a new first visible row. */
	onTopItem?: (item: T | undefined) => void;
	/** Called when the user scrolls near the top. */
	onNearTop?: () => void;
	onScroll?: () => void;
}

export type SetItemsMode = 'bottom' | 'keep' | 'follow';

export class VirtualList<T> {
	private items: T[] = [];
	private keys: string[] = [];
	private index = new Map<string, number>();
	private heights = new Map<string, number>();
	private offsets: number[] = [0];
	private rendered = new Map<string, HTMLElement>();
	private readonly topSpacer: HTMLElement;
	private readonly body: HTMLElement;
	private readonly bottomSpacer: HTMLElement;
	private start = 0;
	private end = 0;
	private frame = 0;
	private width = 0;
	private topItemKey = '';
	private readonly resizer: ResizeObserver | null = null;
	private destroyed = false;

	constructor(private readonly opts: VirtualListOptions<T>) {
		const s = opts.scroller;
		s.addClass('sq-vscroll');
		this.topSpacer = s.createDiv({ cls: 'sq-vspacer', attr: { 'aria-hidden': 'true' } });
		this.body = s.createDiv({ cls: 'sq-vbody' });
		this.bottomSpacer = s.createDiv({ cls: 'sq-vspacer', attr: { 'aria-hidden': 'true' } });
		s.addEventListener('scroll', this.onScroll, { passive: true });
		this.width = s.clientWidth;
		if (typeof ResizeObserver !== 'undefined') {
			this.resizer = new ResizeObserver(() => {
				const w = this.opts.scroller.clientWidth;
				if (Math.abs(w - this.width) < 1) {
					this.schedule();
					return;
				}
				// Text wraps differently at a new width: measure again.
				const anchor = this.captureAnchor();
				this.width = w;
				this.heights.clear();
				this.recompute();
				this.discardRows();
				this.renderWindow(true);
				this.restoreAnchor(anchor);
			});
			this.resizer.observe(s);
		}
	}

	get length(): number {
		return this.items.length;
	}

	private readonly onScroll = () => {
		this.opts.onScroll?.();
		this.schedule();
	};

	private schedule(): void {
		if (this.frame || this.destroyed) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			this.renderWindow(false);
			const s = this.opts.scroller;
			if (s.scrollTop < 240) this.opts.onNearTop?.();
		});
	}

	private heightOf(i: number): number {
		const key = this.keys[i] ?? '';
		const known = this.heights.get(key);
		if (known !== undefined) return known;
		const item = this.items[i];
		return item === undefined ? 0 : this.opts.estimate(item, this.width || this.opts.scroller.clientWidth || 390);
	}

	private recompute(): void {
		const n = this.items.length;
		const offsets = new Array<number>(n + 1);
		offsets[0] = 0;
		let total = 0;
		for (let i = 0; i < n; i++) {
			total += this.heightOf(i);
			offsets[i + 1] = total;
		}
		this.offsets = offsets;
	}

	private get total(): number {
		return this.offsets[this.offsets.length - 1] ?? 0;
	}

	/** Index of the row that contains offset y. */
	private indexAt(y: number): number {
		const n = this.items.length;
		if (n === 0) return 0;
		let lo = 0;
		let hi = n - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if ((this.offsets[mid] ?? 0) <= y) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	}

	private captureAnchor(): { key: string; delta: number } | null {
		if (!this.items.length) return null;
		const top = this.opts.scroller.scrollTop;
		const i = this.indexAt(top);
		const key = this.keys[i];
		return key === undefined ? null : { key, delta: top - (this.offsets[i] ?? 0) };
	}

	private restoreAnchor(anchor: { key: string; delta: number } | null): void {
		if (!anchor) return;
		const i = this.index.get(anchor.key);
		if (i === undefined) return;
		const target = (this.offsets[i] ?? 0) + anchor.delta;
		const s = this.opts.scroller;
		if (Math.abs(s.scrollTop - target) > 0.5) s.scrollTop = target;
		this.renderWindow(true);
	}

	private discardRows(): void {
		for (const el of this.rendered.values()) el.remove();
		this.rendered.clear();
		this.start = 0;
		this.end = 0;
	}

	isNearBottom(threshold = 96): boolean {
		const s = this.opts.scroller;
		return s.scrollHeight - s.scrollTop - s.clientHeight <= threshold;
	}

	/**
	 * Replaces the rows. "bottom" scrolls to the end, "keep" holds the first
	 * visible row in place, "follow" scrolls to the end only if the list
	 * was already there (new messages arriving).
	 */
	setItems(items: T[], mode: SetItemsMode): void {
		const wasAtBottom = this.items.length === 0 || this.isNearBottom();
		const anchor = mode === 'bottom' ? null : this.captureAnchor();
		this.items = items;
		this.keys = items.map(this.opts.key);
		this.index = new Map(this.keys.map((k, i) => [k, i]));
		if (this.heights.size > items.length * 2 + 200) {
			const keep = new Set(this.keys);
			for (const k of [...this.heights.keys()]) if (!keep.has(k)) this.heights.delete(k);
		}
		this.recompute();
		this.discardRows();
		if (mode === 'bottom' || (mode === 'follow' && wasAtBottom) || !anchor) this.scrollToBottom();
		else this.restoreAnchor(anchor);
	}

	/** Re-renders the visible rows (after a highlight or style change). */
	refresh(): void {
		const anchor = this.captureAnchor();
		this.discardRows();
		this.renderWindow(true);
		this.restoreAnchor(anchor);
	}

	scrollToBottom(): void {
		const s = this.opts.scroller;
		for (let i = 0; i < 4; i++) {
			const target = Math.max(0, this.total - s.clientHeight);
			s.scrollTop = target;
			const changed = this.renderWindow(true);
			if (!changed && Math.abs(s.scrollTop - Math.max(0, this.total - s.clientHeight)) < 1) break;
		}
	}

	/** Scrolls so the row with `key` is in view. Returns false if it isn't in the list. */
	scrollToKey(key: string, align: 'start' | 'center' = 'center'): boolean {
		const i = this.index.get(key);
		if (i === undefined) return false;
		const s = this.opts.scroller;
		for (let pass = 0; pass < 3; pass++) {
			const top = this.offsets[i] ?? 0;
			const h = this.heightOf(i);
			const target = align === 'center' ? top - (s.clientHeight - h) / 2 : top - 8;
			s.scrollTop = Math.max(0, Math.min(target, this.total - s.clientHeight));
			if (!this.renderWindow(true)) break;
		}
		return true;
	}

	elementFor(key: string): HTMLElement | null {
		return this.rendered.get(key) ?? null;
	}

	/** Renders rows for the current scroll position. Returns true if heights changed. */
	private renderWindow(force: boolean): boolean {
		if (this.destroyed) return false;
		const s = this.opts.scroller;
		const n = this.items.length;
		if (n === 0) {
			this.discardRows();
			this.topSpacer.setCssProps({ '--sq-h': '0px' });
			this.bottomSpacer.setCssProps({ '--sq-h': '0px' });
			return false;
		}
		const overscan = this.opts.overscan ?? 600;
		const top = s.scrollTop;
		const view = s.clientHeight || 600;
		const start = this.indexAt(Math.max(0, top - overscan));
		const end = Math.min(n, this.indexAt(top + view + overscan) + 1);
		if (!force && start === this.start && end === this.end) return false;

		// Anchor on the first visible row so measuring rows above it doesn't move the view.
		const anchorIndex = this.indexAt(top);
		const anchorDelta = top - (this.offsets[anchorIndex] ?? 0);

		const wanted = new Set<string>();
		for (let i = start; i < end; i++) wanted.add(this.keys[i] ?? '');
		for (const [key, el] of this.rendered) {
			if (!wanted.has(key)) {
				el.remove();
				this.rendered.delete(key);
			}
		}
		let prev: HTMLElement | null = null;
		const fresh: [string, HTMLElement][] = [];
		for (let i = start; i < end; i++) {
			const key = this.keys[i] ?? '';
			let el = this.rendered.get(key);
			if (!el) {
				const item = this.items[i];
				if (item === undefined) continue;
				el = this.opts.render(item);
				el.addClass('sq-vrow');
				this.rendered.set(key, el);
				fresh.push([key, el]);
			}
			const expected: Element | null = prev ? prev.nextElementSibling : this.body.firstElementChild;
			if (expected !== el) {
				if (prev) prev.after(el);
				else this.body.prepend(el);
			}
			prev = el;
		}
		this.start = start;
		this.end = end;
		this.topSpacer.setCssProps({ '--sq-h': `${this.offsets[start] ?? 0}px` });
		this.bottomSpacer.setCssProps({ '--sq-h': `${this.total - (this.offsets[end] ?? this.total)}px` });

		let changed = false;
		for (const [key, el] of fresh) {
			const h = el.offsetHeight;
			if (h > 0 && Math.abs((this.heights.get(key) ?? -1) - h) > 0.5) {
				this.heights.set(key, h);
				changed = true;
			}
		}
		if (changed) {
			this.recompute();
			this.topSpacer.setCssProps({ '--sq-h': `${this.offsets[start] ?? 0}px` });
			this.bottomSpacer.setCssProps({ '--sq-h': `${this.total - (this.offsets[end] ?? this.total)}px` });
			const target = (this.offsets[anchorIndex] ?? 0) + anchorDelta;
			if (Math.abs(s.scrollTop - target) > 0.5) s.scrollTop = target;
		}
		const topKey = this.keys[this.indexAt(s.scrollTop)] ?? '';
		if (topKey !== this.topItemKey) {
			this.topItemKey = topKey;
			const i = this.index.get(topKey);
			this.opts.onTopItem?.(i === undefined ? undefined : this.items[i]);
		}
		return changed;
	}

	destroy(): void {
		this.destroyed = true;
		if (this.frame) window.cancelAnimationFrame(this.frame);
		this.resizer?.disconnect();
		this.opts.scroller.removeEventListener('scroll', this.onScroll);
		this.discardRows();
	}
}
