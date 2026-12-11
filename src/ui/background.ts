// Animated aurora + drifting particles on a <canvas>. Rendered at half
// resolution, capped at 30 fps, paused when hidden, and frozen into a single
// still frame when reduced motion is on.

import { withAlpha } from './color';

interface Particle {
	x: number;
	y: number;
	r: number;
	speed: number;
	phase: number;
}

const FRAME_MS = 1000 / 30;
const SCALE = 0.5;

export class AuroraBackground {
	private ctx: CanvasRenderingContext2D | null;
	private frame = 0;
	private last = 0;
	private lastDraw = 0;
	private readonly start = performance.now();
	private particles: Particle[] = [];
	private colors = ['#7c3aed', '#0ea5e9', '#db2777'];
	private base = '#070a1a';
	private onScreen = true;
	private pageVisible = true;
	private reduced = false;
	private destroyed = false;
	private observer: IntersectionObserver | null = null;
	private resizer: ResizeObserver | null = null;
	private readonly onVisibility = () => {
		this.pageVisible = !this.canvas.doc.hidden;
		this.update();
	};

	constructor(private readonly canvas: HTMLCanvasElement, private readonly host: HTMLElement) {
		this.ctx = canvas.getContext('2d', { alpha: false });
		this.pageVisible = !canvas.doc.hidden;
		if (typeof IntersectionObserver !== 'undefined') {
			this.observer = new IntersectionObserver((entries) => {
				this.onScreen = entries.some((e) => e.isIntersecting);
				this.update();
			});
			this.observer.observe(canvas);
		}
		if (typeof ResizeObserver !== 'undefined') {
			this.resizer = new ResizeObserver(() => this.resize());
			this.resizer.observe(host);
		}
		canvas.doc.addEventListener('visibilitychange', this.onVisibility);
		this.resize();
	}

	setPalette(colors: string[], base: string): void {
		if (colors.length) this.colors = colors;
		this.base = base;
		this.drawStill();
	}

	setReduced(reduced: boolean): void {
		this.reduced = reduced;
		this.update();
		this.drawStill();
	}

	private resize(): void {
		const w = Math.max(1, Math.round(this.host.clientWidth * SCALE));
		const h = Math.max(1, Math.round(this.host.clientHeight * SCALE));
		if (this.canvas.width === w && this.canvas.height === h) return;
		this.canvas.width = w;
		this.canvas.height = h;
		const count = Math.min(48, Math.round((w * h) / 1600));
		this.particles = Array.from({ length: count }, () => ({
			x: Math.random() * w,
			y: Math.random() * h,
			r: 0.5 + Math.random() * 1.1,
			speed: 2 + Math.random() * 6,
			phase: Math.random() * Math.PI * 2,
		}));
		this.drawStill();
	}

	private update(): void {
		const shouldRun = !this.destroyed && !this.reduced && this.onScreen && this.pageVisible;
		if (shouldRun && !this.frame) {
			this.last = performance.now();
			this.frame = window.requestAnimationFrame(this.tick);
		} else if (!shouldRun && this.frame) {
			window.cancelAnimationFrame(this.frame);
			this.frame = 0;
		}
	}

	private readonly tick = (now: number) => {
		this.frame = window.requestAnimationFrame(this.tick);
		if (now - this.lastDraw < FRAME_MS - 2) return;
		const dt = Math.min(0.1, (now - this.last) / 1000);
		this.last = now;
		this.lastDraw = now;
		this.draw(now, dt);
	};

	private drawStill(): void {
		if (this.frame) return;
		this.draw(this.start + 40_000, 0);
	}

	private draw(now: number, dt: number): void {
		const ctx = this.ctx;
		if (!ctx) return;
		const { width: w, height: h } = this.canvas;
		const t = (now - this.start) / 1000;
		ctx.globalCompositeOperation = 'source-over';
		ctx.fillStyle = this.base;
		ctx.fillRect(0, 0, w, h);
		const size = Math.max(w, h);
		this.colors.forEach((color, i) => {
			const cx = w * (0.5 + 0.38 * Math.sin(t * 0.07 + i * 2.1));
			const cy = h * (0.3 + 0.28 * Math.cos(t * 0.05 + i * 1.7) + i * 0.12);
			const r = size * (0.55 + 0.12 * Math.sin(t * 0.09 + i));
			const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
			g.addColorStop(0, withAlpha(color, 0.42));
			g.addColorStop(0.55, withAlpha(color, 0.12));
			g.addColorStop(1, withAlpha(color, 0));
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, w, h);
		});
		for (const p of this.particles) {
			p.y -= p.speed * dt;
			if (p.y < -4) {
				p.y = h + 4;
				p.x = Math.random() * w;
			}
			const alpha = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(t * 1.3 + p.phase));
			ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
			ctx.beginPath();
			ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	destroy(): void {
		this.destroyed = true;
		if (this.frame) window.cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.observer?.disconnect();
		this.resizer?.disconnect();
		this.canvas.doc.removeEventListener('visibilitychange', this.onVisibility);
		this.ctx = null;
		this.canvas.width = 1;
		this.canvas.height = 1;
	}
}
