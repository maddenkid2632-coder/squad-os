// Tiny SVG charts for bot activity and the home stats widget.

let gradientId = 0;

/** A smooth line with a soft fill. Colour comes from CSS `color`. */
export function sparkline(parent: HTMLElement, values: number[], label: string, width = 120, height = 34): SVGSVGElement {
	const svg = parent.createSvg('svg', {
		cls: 'sq-spark',
		attr: { viewBox: `0 0 ${width} ${height}`, role: 'img', preserveAspectRatio: 'none' },
	});
	// Named by <title>, not aria-label: Obsidian shows a tooltip for anything
	// with an aria-label under the pointer, and its tooltip code fails on SVG.
	svg.createSvg('title').textContent = label;
	const max = Math.max(1, ...values);
	const n = values.length;
	const step = n > 1 ? width / (n - 1) : width;
	const pts = values.map((v, i): [number, number] => [i * step, height - 3 - (v / max) * (height - 8)]);
	if (!pts.length) return svg;
	let line = `M${pts[0]?.[0] ?? 0} ${(pts[0]?.[1] ?? height).toFixed(1)}`;
	for (let i = 1; i < pts.length; i++) {
		const [x0, y0] = pts[i - 1] ?? [0, 0];
		const [x1, y1] = pts[i] ?? [0, 0];
		const cx = (x0 + x1) / 2;
		line += ` C${cx.toFixed(1)} ${y0.toFixed(1)} ${cx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
	}
	const id = `sq-spark-${++gradientId}`;
	const grad = svg.createSvg('defs').createSvg('linearGradient', { attr: { id, x1: 0, y1: 0, x2: 0, y2: 1 } });
	grad.createSvg('stop', { attr: { offset: '0%', 'stop-color': 'currentColor', 'stop-opacity': 0.38 } });
	grad.createSvg('stop', { attr: { offset: '100%', 'stop-color': 'currentColor', 'stop-opacity': 0 } });
	svg.createSvg('path', { cls: 'sq-spark-area', attr: { d: `${line} L${width} ${height} L0 ${height} Z`, fill: `url(#${id})` } });
	svg.createSvg('path', { cls: 'sq-spark-line', attr: { d: line } });
	const last = pts[pts.length - 1];
	if (last) svg.createSvg('circle', { cls: 'sq-spark-dot', attr: { cx: last[0], cy: last[1], r: 2.6 } });
	return svg;
}

/** Vertical bars (heights via a CSS variable), e.g. messages per day. */
export function bars(parent: HTMLElement, values: number[], labels: string[], label: string): HTMLElement {
	const el = parent.createDiv({ cls: 'sq-bars', attr: { role: 'img', 'aria-label': label } });
	const max = Math.max(1, ...values);
	values.forEach((v, i) => {
		const col = el.createDiv({ cls: 'sq-bar-col', attr: { 'aria-hidden': 'true' } });
		const bar = col.createDiv({ cls: v ? 'sq-bar' : 'sq-bar is-zero' });
		bar.setCssProps({ '--sq-h': `${Math.max(6, Math.round((v / max) * 100))}%`, '--sq-i': String(i) });
		col.createDiv({ cls: 'sq-bar-label', text: labels[i] ?? '' });
	});
	return el;
}
