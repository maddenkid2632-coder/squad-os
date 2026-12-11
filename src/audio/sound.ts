// Every sound is synthesised with the Web Audio API: no audio files.
// The AudioContext is only created after the first tap (an iOS rule).

export type SoundName = 'boot' | 'unlock' | 'tap' | 'open' | 'close' | 'message' | 'done' | 'error';

interface ToneOptions {
	type?: OscillatorType;
	gain?: number;
	attack?: number;
	glideTo?: number;
	filter?: number;
}

type AudioContextCtor = typeof AudioContext;

export class SoundEngine {
	private ctx: AudioContext | null = null;
	private master: GainNode | null = null;
	private enabled = true;
	private volume = 0.25;
	private lastTap = 0;

	configure(enabled: boolean, volumePercent: number): void {
		this.enabled = enabled;
		this.volume = Math.min(1, Math.max(0, volumePercent / 100));
		if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.02);
	}

	private level(): number {
		return Math.pow(this.volume, 1.5) * 0.9;
	}

	/** Call from inside a tap handler. Creates or resumes the audio context. */
	unlock(): void {
		if (!this.enabled) return;
		if (!this.ctx) {
			const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
			const Ctor = w.AudioContext ?? w.webkitAudioContext;
			if (!Ctor) return;
			try {
				this.ctx = new Ctor();
			} catch {
				return;
			}
			const compressor = this.ctx.createDynamicsCompressor();
			compressor.threshold.value = -20;
			compressor.ratio.value = 3;
			this.master = this.ctx.createGain();
			this.master.gain.value = this.level();
			this.master.connect(compressor);
			compressor.connect(this.ctx.destination);
		}
		if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
	}

	get unlocked(): boolean {
		return !!this.ctx;
	}

	suspend(): void {
		if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined);
	}

	close(): void {
		void this.ctx?.close().catch(() => undefined);
		this.ctx = null;
		this.master = null;
	}

	private tone(freq: number, start: number, duration: number, opts: ToneOptions = {}): void {
		const ctx = this.ctx;
		const master = this.master;
		if (!ctx || !master) return;
		const osc = ctx.createOscillator();
		const env = ctx.createGain();
		osc.type = opts.type ?? 'sine';
		osc.frequency.setValueAtTime(freq, start);
		if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(opts.glideTo, start + duration * 0.8);
		const peak = opts.gain ?? 0.3;
		const attack = opts.attack ?? 0.006;
		env.gain.setValueAtTime(0.0001, start);
		env.gain.linearRampToValueAtTime(peak, start + attack);
		env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
		let last: AudioNode = osc;
		if (opts.filter) {
			const lp = ctx.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = opts.filter;
			osc.connect(lp);
			last = lp;
		}
		last.connect(env);
		env.connect(master);
		osc.start(start);
		osc.stop(start + duration + 0.05);
		osc.onended = () => {
			osc.disconnect();
			env.disconnect();
		};
	}

	private air(start: number, duration: number, gain: number, from: number, to: number): void {
		const ctx = this.ctx;
		const master = this.master;
		if (!ctx || !master) return;
		const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
		const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
		const data = buffer.getChannelData(0);
		for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
		const src = ctx.createBufferSource();
		src.buffer = buffer;
		const bp = ctx.createBiquadFilter();
		bp.type = 'bandpass';
		bp.Q.value = 0.9;
		bp.frequency.setValueAtTime(from, start);
		bp.frequency.exponentialRampToValueAtTime(to, start + duration);
		const env = ctx.createGain();
		env.gain.setValueAtTime(0.0001, start);
		env.gain.linearRampToValueAtTime(gain, start + duration * 0.3);
		env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
		src.connect(bp);
		bp.connect(env);
		env.connect(master);
		src.start(start);
		src.onended = () => {
			src.disconnect();
			env.disconnect();
		};
	}

	play(name: SoundName): void {
		if (!this.enabled || this.volume <= 0 || !this.ctx || !this.master) return;
		if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
		const t = this.ctx.currentTime + 0.01;
		// A soft palette built on the C major pentatonic so everything blends.
		switch (name) {
			case 'boot':
				[261.63, 392.0, 659.25].forEach((f) => this.tone(f, t, 1.6, { type: 'triangle', gain: 0.07, attack: 0.35, filter: 2200 }));
				[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, t + 0.12 + i * 0.13, 0.55, { gain: 0.14 }));
				break;
			case 'unlock':
				this.tone(783.99, t, 0.16, { gain: 0.16 });
				this.tone(1046.5, t + 0.07, 0.28, { gain: 0.16 });
				this.air(t, 0.14, 0.03, 1800, 4200);
				break;
			case 'tap': {
				const now = performance.now();
				if (now - this.lastTap < 45) return;
				this.lastTap = now;
				this.tone(1400, t, 0.045, { gain: 0.06, glideTo: 950 });
				break;
			}
			case 'open':
				this.tone(523.25, t, 0.16, { gain: 0.1, glideTo: 880 });
				this.air(t, 0.12, 0.02, 900, 3000);
				break;
			case 'close':
				this.tone(880, t, 0.16, { gain: 0.09, glideTo: 494 });
				this.air(t, 0.12, 0.015, 3000, 900);
				break;
			case 'message':
				this.tone(1318.5, t, 0.32, { gain: 0.12 });
				this.tone(2637, t, 0.12, { gain: 0.025 });
				this.tone(987.77, t + 0.09, 0.4, { gain: 0.12 });
				break;
			case 'done':
				[523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, t + i * 0.07, 0.2, { type: 'triangle', gain: 0.12, filter: 3000 }));
				this.tone(1046.5, t + 0.21, 0.35, { gain: 0.12 });
				break;
			case 'error':
				this.tone(220, t, 0.16, { type: 'triangle', gain: 0.16, filter: 1200 });
				this.tone(174.61, t + 0.13, 0.24, { type: 'triangle', gain: 0.16, filter: 1000 });
				break;
		}
	}
}
