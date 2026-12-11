// Colour helpers for bot colours and accent text that stays readable (WCAG AA).
// Pure module: no Obsidian imports, unit tested.

export interface Rgb {
	r: number;
	g: number;
	b: number;
}

export function normalizeHex(input: string): string | null {
	const s = input.trim().replace(/^#/, '').toLowerCase();
	if (/^[0-9a-f]{3}$/.test(s)) return '#' + s.split('').map((c) => c + c).join('');
	if (/^[0-9a-f]{6}$/.test(s)) return '#' + s;
	return null;
}

export function hexToRgb(hex: string): Rgb {
	const h = normalizeHex(hex) ?? '#000000';
	return {
		r: parseInt(h.slice(1, 3), 16),
		g: parseInt(h.slice(3, 5), 16),
		b: parseInt(h.slice(5, 7), 16),
	};
}

export function rgbToHex({ r, g, b }: Rgb): string {
	const part = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
	return `#${part(r)}${part(g)}${part(b)}`;
}

function channel(v: number): number {
	const c = v / 255;
	return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex);
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on the background. */
export function inkOn(bg: string): '#000000' | '#ffffff' {
	return contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff';
}

export function mix(a: string, b: string, t: number): string {
	const x = hexToRgb(a);
	const y = hexToRgb(b);
	return rgbToHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
}

/**
 * Moves a colour toward white (on dark backgrounds) or black (on light ones)
 * just far enough to reach the contrast target.
 */
export function ensureContrast(fg: string, bg: string, min = 4.5): string {
	const color = normalizeHex(fg) ?? '#ffffff';
	if (contrastRatio(color, bg) >= min) return color;
	const target = luminance(bg) < 0.4 ? '#ffffff' : '#000000';
	for (let t = 0.05; t <= 1.0001; t += 0.05) {
		const candidate = mix(color, target, t);
		if (contrastRatio(candidate, bg) >= min) return candidate;
	}
	return target;
}

export function withAlpha(hex: string, alpha: number): string {
	const { r, g, b } = hexToRgb(hex);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Stable palette colour for a name without a profile. */
export function hashColor(name: string, palette: readonly string[]): string {
	let h = 2166136261;
	for (let i = 0; i < name.length; i++) {
		h ^= name.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return palette[Math.abs(h) % palette.length] ?? '#a78bfa';
}
