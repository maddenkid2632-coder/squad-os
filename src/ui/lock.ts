// Lock and boot screen: animated logo, clock and date. Tap or swipe up.

import { button, icon, isElement } from './dom';
import { clockParts, longDate } from './format';
import { attachDrag } from './gestures';
import { animateSpring, SPRINGS } from './spring';

export interface LockHost {
	readonly reducedMotion: boolean;
	readonly locale: string | undefined;
	/** Runs inside the unlocking tap or swipe, so audio may start (iOS). */
	unlockGesture(): void;
	/** The lock screen is gone. */
	onUnlock(): void;
	/** A short line such as "3 new since 2h ago", or "". */
	summary(): string;
}

export class LockScreen {
	readonly el: HTMLElement;
	private readonly time: HTMLElement;
	private readonly period: HTMLElement;
	private readonly clock: HTMLElement;
	private readonly date: HTMLElement;
	private readonly note: HTMLElement;
	private readonly unlockBtn: HTMLButtonElement;
	private readonly detach: () => void;
	private progress = 0;
	private cancel: (() => void) | null = null;
	private locked = false;

	constructor(parent: HTMLElement, private readonly host: LockHost) {
		const el = parent.createDiv({ cls: 'sq-lock', attr: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lock screen' } });
		el.hidden = true;
		this.el = el;
		const top = el.createDiv({ cls: 'sq-lock-top' });
		const logo = top.createDiv({ cls: 'sq-logo', attr: { 'aria-hidden': 'true' } });
		logo.createDiv({ cls: 'sq-logo-ring is-outer' });
		logo.createDiv({ cls: 'sq-logo-ring is-inner' });
		icon(logo.createDiv({ cls: 'sq-logo-core' }), 'bot');
		top.createDiv({ cls: 'sq-lock-brand', text: 'Squad OS' });
		this.clock = top.createEl('time', { cls: 'sq-lock-clock' });
		this.time = this.clock.createSpan({ cls: 'sq-lock-time' });
		this.period = this.clock.createSpan({ cls: 'sq-lock-period' });
		this.date = top.createDiv({ cls: 'sq-lock-date' });
		this.note = top.createDiv({ cls: 'sq-lock-note sq-glass' });
		this.note.hidden = true;

		const bottom = el.createDiv({ cls: 'sq-lock-bottom' });
		const hint = bottom.createDiv({ cls: 'sq-lock-hint', attr: { 'aria-hidden': 'true' } });
		icon(hint, 'chevron-up');
		hint.createSpan({ text: 'Swipe up or tap to unlock' });
		this.unlockBtn = button(bottom, { label: 'Unlock', text: 'Unlock', icon: 'lock-open', cls: 'sq-pill sq-lock-btn', quiet: true, onClick: () => this.unlock() });

		el.addEventListener('click', (ev) => {
			if (isElement(ev.target) && ev.target.closest('.sq-lock-btn')) return;
			this.unlock();
		});
		this.detach = attachDrag(el, {
			axis: 'y',
			accept: (s) => s.dy < 0 && this.locked,
			onStart: () => this.cancel?.(),
			onMove: (s) => this.setProgress(Math.max(0, Math.min(1, -s.dy / Math.max(1, el.clientHeight)))),
			onEnd: (s) => {
				if (this.progress > 0.22 || s.vy < -0.45) {
					this.host.unlockGesture();
					this.finish(s.vy);
				} else {
					this.animateTo(0, 0);
				}
			},
			onCancel: () => this.animateTo(0, 0),
		});
	}

	get isLocked(): boolean {
		return this.locked;
	}

	show(boot: boolean): void {
		this.locked = true;
		this.cancel?.();
		this.setProgress(0);
		this.el.hidden = false;
		this.el.toggleClass('is-booting', boot && !this.host.reducedMotion);
		this.tick(new Date());
		this.refreshSummary();
		window.requestAnimationFrame(() => this.unlockBtn.focus({ preventScroll: true }));
	}

	/** Re-reads the "N new" line, e.g. once the data has loaded. */
	refreshSummary(): void {
		const summary = this.host.summary();
		this.note.hidden = !summary;
		this.note.setText(summary);
	}

	unlock(): void {
		if (!this.locked) return;
		this.host.unlockGesture();
		this.finish(0);
	}

	tick(now: Date): void {
		const { time, period } = clockParts(now, this.host.locale);
		this.time.setText(time);
		this.period.setText(period);
		this.date.setText(longDate(now, this.host.locale));
	}

	private finish(vy: number): void {
		this.locked = false;
		this.animateTo(1, (-vy * 1000) / Math.max(1, this.el.clientHeight), () => {
			this.el.hidden = true;
			this.el.removeClass('is-booting');
			this.host.onUnlock();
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
			instant: this.host.reducedMotion,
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
