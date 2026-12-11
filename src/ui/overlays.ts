// Bottom sheets and toasts drawn inside the Squad OS view.

import { attachDrag } from './gestures';
import { animateSpring, SPRINGS } from './spring';
import { button, icon, isHTMLElement } from './dom';

export interface SheetAction {
	label: string;
	icon?: string;
	danger?: boolean;
	disabled?: boolean;
	/** Keep the sheet open after the action runs. */
	keepOpen?: boolean;
	onClick: () => void;
}

export interface SheetOptions {
	title: string;
	subtitle?: string;
	/** Optional custom content above the actions. */
	body?: (el: HTMLElement, close: () => void) => void;
	actions?: SheetAction[];
	onClose?: () => void;
}

export interface OverlayHost {
	readonly reducedMotion: boolean;
	feedback(kind: 'open' | 'close'): void;
}

let sheetIds = 0;

export class SheetHost {
	private wrap: HTMLElement | null = null;
	private panel: HTMLElement | null = null;
	private restoreFocus: HTMLElement | null = null;
	private cancelAnim: (() => void) | null = null;
	private detachDrag: (() => void) | null = null;
	private onClosed: (() => void) | null = null;
	private progress = 0;

	constructor(private readonly layer: HTMLElement, private readonly host: OverlayHost) {}

	get isOpen(): boolean {
		return this.wrap !== null;
	}

	private setProgress(p: number): void {
		this.progress = p;
		this.wrap?.setCssProps({ '--sq-p': p.toFixed(4) });
	}

	private animate(to: number, velocity: number, done?: () => void): void {
		this.cancelAnim?.();
		this.cancelAnim = animateSpring(this.progress, to, (v) => this.setProgress(v), {
			...SPRINGS.snappy,
			velocity,
			instant: this.host.reducedMotion,
			onDone: () => {
				this.cancelAnim = null;
				done?.();
			},
		});
	}

	open(opts: SheetOptions): void {
		this.remove();
		const active = activeDocument.activeElement;
		this.restoreFocus = isHTMLElement(active) ? active : null;
		this.onClosed = opts.onClose ?? null;
		const titleId = `sq-sheet-title-${++sheetIds}`;
		const wrap = this.layer.createDiv({ cls: 'sq-sheet-wrap' });
		this.wrap = wrap;
		const backdrop = wrap.createEl('button', { cls: 'sq-sheet-backdrop', attr: { type: 'button', 'aria-label': 'Close', tabindex: '-1' } });
		backdrop.dataset.sqQuiet = '1';
		// A long press opens a sheet under the finger, and lifting that finger
		// lands here as a click. Only a tap that starts on the backdrop closes it.
		let pressed = false;
		backdrop.addEventListener('pointerdown', () => (pressed = true));
		backdrop.addEventListener('click', () => {
			if (!pressed) return;
			pressed = false;
			this.close();
		});
		const panel = wrap.createDiv({ cls: 'sq-sheet sq-glass', attr: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' } });
		this.panel = panel;
		const head = panel.createDiv({ cls: 'sq-sheet-head' });
		head.createDiv({ cls: 'sq-sheet-grab', attr: { 'aria-hidden': 'true' } });
		head.createDiv({ cls: 'sq-sheet-title', text: opts.title, attr: { id: titleId } });
		if (opts.subtitle) head.createDiv({ cls: 'sq-sheet-subtitle', text: opts.subtitle });
		const close = () => this.close();
		if (opts.body) opts.body(panel.createDiv({ cls: 'sq-sheet-body' }), close);
		if (opts.actions?.length) {
			const list = panel.createDiv({ cls: 'sq-sheet-actions' });
			for (const a of opts.actions) {
				button(list, {
					label: a.label,
					text: a.label,
					icon: a.icon,
					disabled: a.disabled,
					cls: a.danger ? 'sq-sheet-action is-danger' : 'sq-sheet-action',
					onClick: () => {
						if (!a.keepOpen) this.close();
						a.onClick();
					},
				});
			}
		}
		button(panel, { label: 'Cancel', text: 'Cancel', cls: 'sq-sheet-cancel', quiet: true, onClick: close });

		this.detachDrag = attachDrag(head, {
			axis: 'y',
			accept: (s) => s.dy > 0,
			onMove: (s) => {
				this.cancelAnim?.();
				this.setProgress(Math.max(0, 1 - s.dy / Math.max(200, panel.offsetHeight)));
			},
			onEnd: (s) => {
				if (this.progress < 0.7 || s.vy > 0.5) this.close(s.vy);
				else this.animate(1, 0);
			},
			onCancel: () => this.animate(1, 0),
		});
		this.setProgress(0);
		this.host.feedback('open');
		this.animate(1, 0);
		window.requestAnimationFrame(() => {
			const first = panel.querySelector<HTMLElement>('input, textarea, select, .sq-sheet-action:not([disabled])');
			(first ?? panel).focus({ preventScroll: true });
		});
	}

	close(velocity = 0): void {
		if (!this.wrap) return;
		const wrap = this.wrap;
		this.host.feedback('close');
		wrap.addClass('is-closing');
		this.animate(0, -Math.abs(velocity) * 2, () => {
			if (this.wrap === wrap) this.remove();
		});
	}

	private remove(): void {
		this.cancelAnim?.();
		this.cancelAnim = null;
		this.detachDrag?.();
		this.detachDrag = null;
		if (!this.wrap) return;
		this.wrap.remove();
		this.wrap = null;
		this.panel = null;
		const cb = this.onClosed;
		this.onClosed = null;
		cb?.();
		if (this.restoreFocus?.isConnected) this.restoreFocus.focus({ preventScroll: true });
		this.restoreFocus = null;
	}

	/** Keeps Tab inside the open sheet. */
	trapFocus(ev: KeyboardEvent): void {
		if (!this.panel || ev.key !== 'Tab') return;
		const items = [...this.panel.querySelectorAll<HTMLElement>('button:not([disabled]), input, select, textarea, a[href], [tabindex="0"]')];
		const first = items[0];
		const last = items[items.length - 1];
		if (!first || !last) return;
		if (ev.shiftKey && activeDocument.activeElement === first) {
			ev.preventDefault();
			last.focus();
		} else if (!ev.shiftKey && activeDocument.activeElement === last) {
			ev.preventDefault();
			first.focus();
		}
	}

	destroy(): void {
		this.onClosed = null;
		this.remove();
	}
}

export interface ToastOptions {
	icon?: string;
	error?: boolean;
	action?: { label: string; onClick: () => void };
	/** Milliseconds on screen. */
	duration?: number;
}

export class Toasts {
	private timers = new Set<number>();

	constructor(private readonly layer: HTMLElement) {
		layer.setAttrs({ role: 'status', 'aria-live': 'polite' });
	}

	show(text: string, opts: ToastOptions = {}): void {
		while (this.layer.childElementCount >= 2) this.layer.firstElementChild?.remove();
		const el = this.layer.createDiv({ cls: opts.error ? 'sq-toast sq-glass is-error' : 'sq-toast sq-glass' });
		icon(el, opts.icon ?? (opts.error ? 'alert-circle' : 'check'), 'sq-toast-icon');
		el.createSpan({ cls: 'sq-toast-text', text });
		const dismiss = () => {
			el.addClass('is-leaving');
			const t = window.setTimeout(() => {
				this.timers.delete(t);
				el.remove();
			}, 260);
			this.timers.add(t);
		};
		if (opts.action) {
			const action = opts.action;
			button(el, {
				label: action.label,
				text: action.label,
				cls: 'sq-toast-action',
				onClick: () => {
					action.onClick();
					dismiss();
				},
			});
		}
		const t = window.setTimeout(() => {
			this.timers.delete(t);
			dismiss();
		}, opts.duration ?? (opts.action ? 5000 : 2800));
		this.timers.add(t);
	}

	destroy(): void {
		for (const t of this.timers) window.clearTimeout(t);
		this.timers.clear();
		this.layer.empty();
	}
}
