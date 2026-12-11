// Small DOM helpers. Everything is built with Obsidian's createEl helpers;
// nothing uses innerHTML.

import { setIcon } from 'obsidian';
import type { Bot } from '../types';
import { inkOn, withAlpha } from './color';
import { initials } from './format';

/**
 * True for an element from any window. A pop-out window has its own Element
 * class, so `instanceof Element` misses its nodes on older Obsidian versions.
 */
export function isElement(node: unknown): node is Element {
	return typeof node === 'object' && node !== null && (node as Node).nodeType === 1;
}

const XHTML = 'http://www.w3.org/1999/xhtml';

/** Like isElement, for HTML (not SVG) elements. */
export function isHTMLElement(node: unknown): node is HTMLElement {
	return isElement(node) && node.namespaceURI === XHTML;
}

export function icon(parent: HTMLElement, name: string, cls = ''): HTMLElement {
	const el = parent.createSpan({ cls: cls ? `sq-icon ${cls}` : 'sq-icon', attr: { 'aria-hidden': 'true' } });
	setIcon(el, name);
	return el;
}

export interface ButtonOptions {
	/** Accessible name. Used as aria-label when it differs from the visible text. */
	label: string;
	text?: string;
	icon?: string;
	cls?: string;
	/** The action plays its own sound, so skip the default tap sound. */
	quiet?: boolean;
	pressed?: boolean;
	disabled?: boolean;
	onClick?: (ev: MouseEvent) => void;
}

export function button(parent: HTMLElement, o: ButtonOptions): HTMLButtonElement {
	const b = parent.createEl('button', { cls: o.cls ? `sq-btn ${o.cls}` : 'sq-btn', attr: { type: 'button' } });
	if (o.icon) icon(b, o.icon);
	if (o.text) b.createSpan({ cls: 'sq-btn-text', text: o.text });
	if (o.text !== o.label) b.setAttr('aria-label', o.label);
	if (o.quiet) b.dataset.sqQuiet = '1';
	if (o.pressed !== undefined) b.setAttr('aria-pressed', String(o.pressed));
	if (o.disabled) b.disabled = true;
	if (o.onClick) {
		const cb = o.onClick;
		b.addEventListener('click', (ev) => cb(ev));
	}
	return b;
}

export function avatar(parent: HTMLElement, bot: Pick<Bot, 'name' | 'emoji' | 'color'>, size: 'xs' | 'sm' | 'md' | 'lg' = 'md'): HTMLElement {
	const el = parent.createSpan({ cls: `sq-avatar sq-avatar-${size}`, attr: { 'aria-hidden': 'true' } });
	el.setCssProps({ '--sq-c': bot.color, '--sq-c-soft': withAlpha(bot.color, 0.3), '--sq-ink': inkOn(bot.color) });
	if (bot.emoji) {
		el.setText(bot.emoji);
	} else {
		el.addClass('is-initials');
		el.setText(initials(bot.name));
	}
	return el;
}

export function statusText(status: string): string {
	if (status === 'unknown') return 'No profile';
	return status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Offline';
}

export function statusClass(status: string): string {
	const s = status.toLowerCase();
	if (['online', 'active', 'available'].includes(s)) return 'is-online';
	if (['busy', 'working', 'dnd'].includes(s)) return 'is-busy';
	if (['idle', 'away'].includes(s)) return 'is-idle';
	return 'is-offline';
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Appends text, wrapping matches of `query` in <mark>. */
export function appendHighlighted(parent: HTMLElement, text: string, query: string): void {
	const q = query.trim();
	if (!q) {
		parent.appendText(text);
		return;
	}
	const re = new RegExp(escapeRe(q), 'gi');
	let at = 0;
	for (let m = re.exec(text); m; m = re.exec(text)) {
		if (m.index > at) parent.appendText(text.slice(at, m.index));
		parent.createEl('mark', { cls: 'sq-mark', text: m[0] });
		at = m.index + m[0].length;
		if (m[0].length === 0) re.lastIndex++;
	}
	if (at < text.length) parent.appendText(text.slice(at));
}

const TOKEN_RE = /(https?:\/\/[^\s<>()]+)|(\[hidden: [^\]]{1,40}\])|(\$[A-Za-z][A-Za-z0-9]{1,14}\b)|(@[A-Za-z0-9_]{2,30})/g;

/** Message text with links, $TICKERS, @mentions, hidden-secret chips and search marks. */
export function richText(parent: HTMLElement, text: string, query = ''): void {
	let at = 0;
	TOKEN_RE.lastIndex = 0;
	for (let m = TOKEN_RE.exec(text); m; m = TOKEN_RE.exec(text)) {
		if (m.index > at) appendHighlighted(parent, text.slice(at, m.index), query);
		if (m[1]) {
			let url = m[1];
			const trail = /[.,!?;:'"]+$/.exec(url);
			if (trail) url = url.slice(0, -trail[0].length);
			const a = parent.createEl('a', { cls: 'sq-link', href: url, attr: { target: '_blank', rel: 'noopener nofollow' } });
			appendHighlighted(a, url.replace(/^https?:\/\/(www\.)?/, ''), query);
			at = m.index + url.length;
			TOKEN_RE.lastIndex = at;
			continue;
		}
		const span = parent.createSpan({ cls: m[2] ? 'sq-secret-chip' : m[3] ? 'sq-ticker' : 'sq-mention' });
		appendHighlighted(span, m[0], query);
		at = m.index + m[0].length;
	}
	if (at < text.length) appendHighlighted(parent, text.slice(at), query);
}

/** A shimmering placeholder block. */
export function skeleton(parent: HTMLElement, cls = ''): HTMLElement {
	return parent.createDiv({ cls: cls ? `sq-skeleton ${cls}` : 'sq-skeleton', attr: { 'aria-hidden': 'true' } });
}

export function emptyState(parent: HTMLElement, iconName: string, title: string, text: string): HTMLElement {
	const el = parent.createDiv({ cls: 'sq-empty' });
	icon(el, iconName, 'sq-empty-icon');
	el.createDiv({ cls: 'sq-empty-title', text: title });
	el.createDiv({ cls: 'sq-empty-text', text });
	return el;
}
