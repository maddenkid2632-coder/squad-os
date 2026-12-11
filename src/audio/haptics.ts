// Vibration where the platform supports it (Android). iOS web views have no
// navigator.vibrate, so calls are silently skipped there.

export class Haptics {
	enabled = true;
	readonly supported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

	private buzz(pattern: number | number[]): void {
		if (!this.enabled || !this.supported) return;
		try {
			navigator.vibrate(pattern);
		} catch {
			// Some web views throw when vibration is blocked; ignore.
		}
	}

	tap(): void {
		this.buzz(8);
	}

	select(): void {
		this.buzz(14);
	}

	longPress(): void {
		this.buzz(24);
	}

	success(): void {
		this.buzz([12, 40, 18]);
	}

	error(): void {
		this.buzz([30, 50, 30]);
	}
}
