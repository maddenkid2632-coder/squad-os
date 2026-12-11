// Touch gestures: one-axis drags (swipe back, pull down, swipe up) and long
// press. Uses touch events on phones (they keep flowing while the page
// scrolls) and pointer events for a mouse, so it can be tested on desktop.

import { isElement } from './dom';

export interface DragState {
	startX: number;
	startY: number;
	x: number;
	y: number;
	dx: number;
	dy: number;
	/** Velocity in px/ms, smoothed. */
	vx: number;
	vy: number;
	target: Element | null;
}

export interface DragOptions {
	axis: 'x' | 'y';
	/** Distance before the gesture locks to an axis. */
	threshold?: number;
	/** Return false to leave the gesture to the browser (e.g. scrolling). */
	accept?: (state: DragState) => boolean;
	onStart?: (state: DragState) => void;
	onMove?: (state: DragState) => void;
	onEnd?: (state: DragState) => void;
	onCancel?: (state: DragState) => void;
}

function suppressNextClick(): void {
	const stop = (e: MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
	};
	window.addEventListener('click', stop, { capture: true, once: true });
	window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 80);
}

export function attachDrag(el: HTMLElement, opts: DragOptions): () => void {
	let tracking = false;
	let locked = false;
	let touchId: number | null = null;
	let lastT = 0;
	let lastX = 0;
	let lastY = 0;
	const state: DragState = { startX: 0, startY: 0, x: 0, y: 0, dx: 0, dy: 0, vx: 0, vy: 0, target: null };

	const begin = (x: number, y: number, target: EventTarget | null) => {
		tracking = true;
		locked = false;
		Object.assign(state, { startX: x, startY: y, x, y, dx: 0, dy: 0, vx: 0, vy: 0, target: isElement(target) ? target : null });
		lastT = performance.now();
		lastX = x;
		lastY = y;
	};

	const move = (x: number, y: number, ev: Event) => {
		if (!tracking) return;
		const now = performance.now();
		const dt = Math.max(1, now - lastT);
		state.vx = 0.7 * ((x - lastX) / dt) + 0.3 * state.vx;
		state.vy = 0.7 * ((y - lastY) / dt) + 0.3 * state.vy;
		lastT = now;
		lastX = x;
		lastY = y;
		state.x = x;
		state.y = y;
		state.dx = x - state.startX;
		state.dy = y - state.startY;
		if (!locked) {
			const threshold = opts.threshold ?? 10;
			if (Math.abs(state.dx) < threshold && Math.abs(state.dy) < threshold) return;
			const axis = Math.abs(state.dx) > Math.abs(state.dy) ? 'x' : 'y';
			if (axis !== opts.axis || (opts.accept && !opts.accept(state))) {
				tracking = false;
				return;
			}
			locked = true;
			opts.onStart?.(state);
		}
		if (ev.cancelable) ev.preventDefault();
		opts.onMove?.(state);
	};

	const end = (cancelled: boolean) => {
		if (!tracking) return;
		tracking = false;
		if (!locked) return;
		locked = false;
		// Velocity decays if the finger rested before lifting.
		if (performance.now() - lastT > 80) {
			state.vx = 0;
			state.vy = 0;
		}
		if (cancelled) opts.onCancel?.(state);
		else opts.onEnd?.(state);
	};

	const findTouch = (list: TouchList): Touch | null => {
		for (let i = 0; i < list.length; i++) if (list[i]?.identifier === touchId) return list[i] ?? null;
		return null;
	};
	const onTouchStart = (e: TouchEvent) => {
		const t = e.touches[0];
		if (e.touches.length !== 1 || !t) {
			end(true);
			return;
		}
		touchId = t.identifier;
		begin(t.clientX, t.clientY, e.target);
	};
	const onTouchMove = (e: TouchEvent) => {
		const t = findTouch(e.touches);
		if (t) move(t.clientX, t.clientY, e);
	};
	const onTouchEnd = (e: TouchEvent) => {
		if (!findTouch(e.touches)) end(false);
	};
	const onTouchCancel = () => end(true);

	const onPointerMove = (e: PointerEvent) => move(e.clientX, e.clientY, e);
	const onPointerUp = () => {
		window.removeEventListener('pointermove', onPointerMove);
		window.removeEventListener('pointerup', onPointerUp);
		if (locked) suppressNextClick();
		end(false);
	};
	const onPointerDown = (e: PointerEvent) => {
		if (e.pointerType !== 'mouse' || e.button !== 0) return;
		begin(e.clientX, e.clientY, e.target);
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', onPointerUp);
	};

	el.addEventListener('touchstart', onTouchStart, { passive: true });
	el.addEventListener('touchmove', onTouchMove, { passive: false });
	el.addEventListener('touchend', onTouchEnd);
	el.addEventListener('touchcancel', onTouchCancel);
	el.addEventListener('pointerdown', onPointerDown);
	return () => {
		el.removeEventListener('touchstart', onTouchStart);
		el.removeEventListener('touchmove', onTouchMove);
		el.removeEventListener('touchend', onTouchEnd);
		el.removeEventListener('touchcancel', onTouchCancel);
		el.removeEventListener('pointerdown', onPointerDown);
		window.removeEventListener('pointermove', onPointerMove);
		window.removeEventListener('pointerup', onPointerUp);
	};
}

/** Calls `onLongPress` after holding still for `ms`; swallows the click that follows. */
export function attachLongPress(el: HTMLElement, onLongPress: () => void, ms = 480): void {
	let timer = 0;
	let startX = 0;
	let startY = 0;
	let fired = false;
	const clear = () => {
		window.clearTimeout(timer);
		timer = 0;
	};
	el.addEventListener('pointerdown', (e) => {
		if (e.button !== 0) return;
		fired = false;
		startX = e.clientX;
		startY = e.clientY;
		clear();
		timer = window.setTimeout(() => {
			timer = 0;
			fired = true;
			onLongPress();
		}, ms);
	});
	el.addEventListener('pointermove', (e) => {
		if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) clear();
	});
	for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(type, clear);
	el.addEventListener(
		'click',
		(e) => {
			if (!fired) return;
			fired = false;
			e.preventDefault();
			e.stopImmediatePropagation();
		},
		true,
	);
	el.addEventListener('contextmenu', (e) => e.preventDefault());
}
