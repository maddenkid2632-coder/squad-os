// Small spring physics animator driven by requestAnimationFrame.

export interface SpringOptions {
	stiffness?: number;
	damping?: number;
	mass?: number;
	/** Starting velocity in units per second. */
	velocity?: number;
	precision?: number;
}

export const SPRINGS = {
	snappy: { stiffness: 420, damping: 36 },
	gentle: { stiffness: 220, damping: 26 },
	bouncy: { stiffness: 320, damping: 18 },
} satisfies Record<string, SpringOptions>;

/**
 * Animates a number from `from` to `to`. Returns a cancel function.
 * With `instant` (reduced motion) it jumps straight to the end.
 */
export function animateSpring(
	from: number,
	to: number,
	onUpdate: (value: number) => void,
	opts: SpringOptions & { instant?: boolean; onDone?: () => void } = {},
): () => void {
	if (opts.instant || from === to) {
		onUpdate(to);
		opts.onDone?.();
		return () => undefined;
	}
	const k = opts.stiffness ?? 300;
	const c = opts.damping ?? 30;
	const m = opts.mass ?? 1;
	const precision = opts.precision ?? 0.001;
	let x = from;
	let v = opts.velocity ?? 0;
	let last = performance.now();
	let frame = 0;
	let cancelled = false;

	const step = (now: number) => {
		if (cancelled) return;
		const dt = Math.min(0.064, Math.max(0, (now - last) / 1000));
		last = now;
		const steps = Math.max(1, Math.ceil(dt * 240));
		const h = dt / steps;
		for (let i = 0; i < steps; i++) {
			const a = (-k * (x - to) - c * v) / m;
			v += a * h;
			x += v * h;
		}
		const range = Math.max(1, Math.abs(to - from));
		if (Math.abs(x - to) < precision * range && Math.abs(v) < precision * range * 10) {
			onUpdate(to);
			opts.onDone?.();
			return;
		}
		onUpdate(x);
		frame = window.requestAnimationFrame(step);
	};
	frame = window.requestAnimationFrame(step);
	return () => {
		cancelled = true;
		window.cancelAnimationFrame(frame);
	};
}
