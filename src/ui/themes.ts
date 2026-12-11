// Theme colours the canvas and the contrast checks need. The rest of each
// theme lives in CSS (src/styles/themes.css) under .squad-os[data-theme].

import type { ThemeId } from '../constants';
import { ensureContrast, inkOn, mix, withAlpha } from './color';

export interface ThemePalette {
	id: ThemeId;
	/** Darkest background colour. */
	base: string;
	/** Typical colour behind text on glass cards. */
	surface: string;
	text: string;
	light: boolean;
	aurora: string[];
}

const THEME_COLORS: Record<ThemeId, { base: string; light: boolean; aurora: [string, string, string] }> = {
	aurora: { base: '#070a1a', light: false, aurora: ['#7c3aed', '#0ea5e9', '#db2777'] },
	midnight: { base: '#04060c', light: false, aurora: ['#1d4ed8', '#4338ca', '#0f766e'] },
	nebula: { base: '#0d0614', light: false, aurora: ['#a21caf', '#7c3aed', '#ea580c'] },
	ember: { base: '#0f0705', light: false, aurora: ['#ea580c', '#b91c1c', '#d97706'] },
	frost: { base: '#e6ecfa', light: true, aurora: ['#93c5fd', '#c4b5fd', '#99f6e4'] },
};

export function themePalette(id: ThemeId, accent: string): ThemePalette {
	const t = THEME_COLORS[id] ?? THEME_COLORS.aurora;
	const surface = t.light ? mix(t.base, '#ffffff', 0.62) : mix(t.base, '#1b2142', 0.55);
	return {
		id,
		base: t.base,
		surface,
		text: t.light ? '#0b1220' : '#f4f6ff',
		light: t.light,
		aurora: [mix(t.aurora[0], accent, 0.55), t.aurora[1], t.aurora[2]],
	};
}

export interface BotColors {
	/** Bubble background (opaque, so contrast is known). */
	bubble: string;
	/** Name label colour with at least 4.5:1 contrast on the bubble. */
	name: string;
	/** Text colour on a solid avatar in the bot's colour. */
	ink: string;
	soft: string;
}

const botCache = new Map<string, BotColors>();

export function botColors(color: string, p: ThemePalette): BotColors {
	const key = `${p.id}|${color}`;
	let c = botCache.get(key);
	if (!c) {
		const bubble = mix(p.surface, color, p.light ? 0.16 : 0.22);
		c = { bubble, name: ensureContrast(color, bubble, 4.5), ink: inkOn(color), soft: withAlpha(color, p.light ? 0.2 : 0.24) };
		if (botCache.size > 400) botCache.clear();
		botCache.set(key, c);
	}
	return c;
}

/** Colours for your own bubbles, based on the accent. */
export function mineColors(accent: string, p: ThemePalette): { bubble: string; ink: string } {
	const bubble = mix(p.surface, accent, p.light ? 0.7 : 0.58);
	return { bubble, ink: inkOn(bubble) };
}
