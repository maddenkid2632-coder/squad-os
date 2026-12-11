// App launcher: a grid of app icons. Long-press an icon for details.

import { APPS, type AppDef } from '../apps';
import { appBar, Screen, type OsContext } from '../context';
import { button, icon } from '../dom';
import { attachLongPress } from '../gestures';

export class LauncherScreen extends Screen {
	readonly title = 'Apps';

	constructor(os: OsContext) {
		super(os, 'apps');
	}

	render(): void {
		this.el.empty();
		appBar(this.el, this.os, 'Apps', 'Long-press an app for details');
		const grid = this.el.createDiv({ cls: 'sq-launcher', attr: { role: 'list' } });
		const counts = this.os.newCounts();
		APPS.forEach((app, i) => {
			const cell = grid.createDiv({ cls: 'sq-launcher-cell', attr: { role: 'listitem' } });
			cell.setCssProps({ '--sq-i': String(i) });
			const badge = app.id === 'alerts' ? counts.total : app.id === 'chat' ? counts.messages : app.id === 'tasks' ? counts.tasks : 0;
			const b = button(cell, { label: badge ? `${app.name}, ${badge} new` : app.name, cls: 'sq-launcher-app', quiet: true });
			const tile = b.createSpan({ cls: 'sq-app-tile is-large', attr: { 'aria-hidden': 'true' } });
			tile.setCssProps({ '--sq-c': app.color });
			icon(tile, app.icon);
			if (badge) tile.createSpan({ cls: 'sq-badge', text: badge > 99 ? '99+' : String(badge) });
			b.createSpan({ cls: 'sq-app-label', text: app.name, attr: { 'aria-hidden': 'true' } });
			b.addEventListener('click', () => app.open(this.os, tile));
			b.addEventListener('keydown', (ev) => {
				if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
					ev.preventDefault();
					this.details(app, tile);
				}
			});
			attachLongPress(b, () => this.details(app, tile));
		});
	}

	private details(app: AppDef, tile: HTMLElement): void {
		this.os.feedback('long');
		this.os.sheet({
			title: app.name,
			subtitle: app.description,
			body: (el) => {
				const row = el.createDiv({ cls: 'sq-app-details' });
				const big = row.createSpan({ cls: 'sq-app-tile is-large', attr: { 'aria-hidden': 'true' } });
				big.setCssProps({ '--sq-c': app.color });
				icon(big, app.icon);
				const info = row.createDiv({ cls: 'sq-app-details-info' });
				info.createDiv({ cls: 'sq-app-details-label', text: 'Data' });
				info.createDiv({ cls: 'sq-app-details-value', text: app.source });
			},
			actions: [{ label: `Open ${app.name}`, icon: 'arrow-right', onClick: () => app.open(this.os, tile) }],
		});
	}
}
