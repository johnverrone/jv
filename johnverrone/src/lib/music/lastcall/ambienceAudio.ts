/**
 * Procedural Web Audio environmental soundscape for "Last Call".
 * Rain outside the bar, ignition + wiper swish, speed-reactive tire/engine hum,
 * Warped Tunnel acoustics, and passing-car Doppler whoosh.
 * Zero external audio files — synthesized lazily on the first user gesture.
 */

export interface AmbienceAudioFrame {
	mph: number;
	intro: number;
	dawn: number;
	inTunnel: boolean;
	passingCar: number;
	ignited: boolean;
	/** Smoothly duck environment level while Spotify, Drive-In, or Voice-Over plays. */
	duck: boolean;
}

export interface AmbienceAudio {
	unlock(): void;
	suspend(): void;
	resume(): void;
	setVolume(v: number): void;
	setMuted(m: boolean): void;
	playIgnition(): void;
	update(f: AmbienceAudioFrame): void;
	dispose(): void;
}

function makeNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
	const len = Math.floor(ctx.sampleRate * seconds);
	const buf = ctx.createBuffer(1, len, ctx.sampleRate);
	const data = buf.getChannelData(0);
	// Pink-ish noise (Paul Kellet's filter) for rich rain & road texture
	let b0 = 0,
		b1 = 0,
		b2 = 0,
		b3 = 0,
		b4 = 0,
		b5 = 0,
		b6 = 0;
	for (let i = 0; i < len; i++) {
		const white = Math.random() * 2 - 1;
		b0 = 0.99886 * b0 + white * 0.0555179;
		b1 = 0.99332 * b1 + white * 0.0750759;
		b2 = 0.969 * b2 + white * 0.153852;
		b3 = 0.8665 * b3 + white * 0.3104856;
		b4 = 0.55 * b4 + white * 0.5329522;
		b5 = -0.7616 * b5 - white * 0.016898;
		data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
		b6 = white * 0.115926;
	}
	return buf;
}

export function createAmbienceAudio(): AmbienceAudio {
	let ctx: AudioContext | null = null;
	let master: GainNode | null = null;
	let rainGain: GainNode | null = null;
	let roadGain: GainNode | null = null;
	let roadFilter: BiquadFilterNode | null = null;
	let engineOsc: OscillatorNode | null = null;
	let engineGain: GainNode | null = null;
	let tunnelGain: GainNode | null = null;
	let carGain: GainNode | null = null;
	let carFilter: BiquadFilterNode | null = null;
	let noiseBuf: AudioBuffer | null = null;
	let volume = 0.42;
	let muted = false;
	let disposed = false;

	function ensure() {
		if (disposed || typeof window === 'undefined') return null;
		if (!ctx) {
			const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			if (!AC) return null;
			ctx = new AC();
			noiseBuf = makeNoiseBuffer(ctx, 3);

			master = ctx.createGain();
			master.gain.value = muted ? 0 : volume;
			master.connect(ctx.destination);

			const loopNoise = () => {
				const src = ctx!.createBufferSource();
				src.buffer = noiseBuf;
				src.loop = true;
				src.start();
				return src;
			};

			// 1. Rain on glass / curb outside bar
			const rainSrc = loopNoise();
			const rainBP = ctx.createBiquadFilter();
			rainBP.type = 'bandpass';
			rainBP.frequency.value = 1350;
			rainBP.Q.value = 0.55;
			rainGain = ctx.createGain();
			rainGain.gain.value = 0.34;
			rainSrc.connect(rainBP).connect(rainGain).connect(master);

			// 2. Wet highway road hum
			const roadSrc = loopNoise();
			roadFilter = ctx.createBiquadFilter();
			roadFilter.type = 'lowpass';
			roadFilter.frequency.value = 260;
			roadGain = ctx.createGain();
			roadGain.gain.value = 0.04;
			roadSrc.connect(roadFilter).connect(roadGain).connect(master);

			// 3. Subtle low engine purr
			engineOsc = ctx.createOscillator();
			engineOsc.type = 'triangle';
			engineOsc.frequency.value = 46;
			const engineLP = ctx.createBiquadFilter();
			engineLP.type = 'lowpass';
			engineLP.frequency.value = 110;
			engineGain = ctx.createGain();
			engineGain.gain.value = 0.0;
			engineOsc.connect(engineLP).connect(engineGain).connect(master);
			engineOsc.start();

			// 4. Warped Tunnel cavernous resonance
			const tunnelSrc = loopNoise();
			const tunnelBP = ctx.createBiquadFilter();
			tunnelBP.type = 'bandpass';
			tunnelBP.frequency.value = 145;
			tunnelBP.Q.value = 2.8;
			tunnelGain = ctx.createGain();
			tunnelGain.gain.value = 0;
			tunnelSrc.connect(tunnelBP).connect(tunnelGain).connect(master);

			// 5. Passing oncoming traffic whoosh
			const carSrc = loopNoise();
			carFilter = ctx.createBiquadFilter();
			carFilter.type = 'bandpass';
			carFilter.frequency.value = 340;
			carFilter.Q.value = 1.6;
			carGain = ctx.createGain();
			carGain.gain.value = 0;
			carSrc.connect(carFilter).connect(carGain).connect(master);
		}
		if (ctx.state === 'suspended') {
			ctx.resume().catch(() => {});
		}
		return ctx;
	}

	function scheduleWiperSwish(c: AudioContext, at: number) {
		if (!noiseBuf || !master) return;
		const src = c.createBufferSource();
		src.buffer = noiseBuf;
		const bp = c.createBiquadFilter();
		bp.type = 'bandpass';
		bp.frequency.setValueAtTime(520, at);
		bp.frequency.exponentialRampToValueAtTime(1150, at + 0.18);
		bp.frequency.exponentialRampToValueAtTime(420, at + 0.42);
		bp.Q.value = 2.4;
		const g = c.createGain();
		g.gain.setValueAtTime(0.001, at);
		g.gain.linearRampToValueAtTime(0.24, at + 0.14);
		g.gain.exponentialRampToValueAtTime(0.001, at + 0.45);
		src.connect(bp).connect(g).connect(master);
		src.start(at);
		src.stop(at + 0.48);
	}

	return {
		unlock() {
			ensure();
		},
		suspend() {
			if (ctx && ctx.state === 'running') {
				ctx.suspend().catch(() => {});
			}
		},
		resume() {
			if (!disposed && ctx && ctx.state === 'suspended') {
				ctx.resume().catch(() => {});
			}
		},
		setVolume(v) {
			volume = Math.max(0, Math.min(1, v));
			if (ctx && master) {
				master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.08);
			}
		},
		setMuted(m) {
			muted = m;
			if (ctx && master) {
				master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.08);
			}
		},
		playIgnition() {
			const c = ensure();
			if (!c || !master) return;
			const t0 = c.currentTime;
			// Brief starter crank (3 rhythmic pulses) + low warm settle
			const crank = c.createOscillator();
			crank.type = 'sawtooth';
			const lp = c.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = 180;
			const g = c.createGain();
			g.gain.setValueAtTime(0.001, t0);
			for (let i = 0; i < 3; i++) {
				const p = t0 + i * 0.12;
				crank.frequency.setValueAtTime(58 + i * 8, p);
				g.gain.linearRampToValueAtTime(0.16, p + 0.04);
				g.gain.linearRampToValueAtTime(0.04, p + 0.11);
			}
			crank.frequency.setValueAtTime(86, t0 + 0.36);
			crank.frequency.exponentialRampToValueAtTime(48, t0 + 0.85);
			g.gain.linearRampToValueAtTime(0.18, t0 + 0.42);
			g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.95);
			crank.connect(lp).connect(g).connect(master);
			crank.start(t0);
			crank.stop(t0 + 1.0);

			// Tandem wiper sweeps matching scene.ts ignition timing
			scheduleWiperSwish(c, t0 + 0.25);
			scheduleWiperSwish(c, t0 + 1.02);
		},
		update(f) {
			if (!ctx || !master || ctx.state !== 'running') return;
			const now = ctx.currentTime;
			const duckMul = f.duck ? 0.32 : 1.0;
			master.gain.setTargetAtTime(muted ? 0 : volume * duckMul, now, 0.18);

			// Rain strong outside the bar, gently clears once driving
			const rainLevel = (1 - Math.min(1, f.intro * 1.6)) * 0.36 + (1 - f.dawn) * 0.03;
			rainGain?.gain.setTargetAtTime(rainLevel, now, 0.15);

			// Speed-reactive road tire hum & engine purr
			const speed01 = Math.min(1, f.mph / 85);
			roadGain?.gain.setTargetAtTime(f.ignited ? 0.05 + speed01 * 0.26 : 0.015, now, 0.12);
			roadFilter?.frequency.setTargetAtTime(
				f.inTunnel ? 220 : 240 + speed01 * 520,
				now,
				0.15
			);
			engineOsc?.frequency.setTargetAtTime(46 + speed01 * 34, now, 0.14);
			engineGain?.gain.setTargetAtTime(f.ignited ? 0.055 + speed01 * 0.05 : 0, now, 0.2);

			// Tunnel resonance
			tunnelGain?.gain.setTargetAtTime(f.inTunnel ? 0.42 : 0, now, 0.18);

			// Passing car Doppler whoosh
			carGain?.gain.setTargetAtTime(f.passingCar * 0.34, now, 0.06);
			carFilter?.frequency.setTargetAtTime(190 + f.passingCar * 380, now, 0.06);
		},
		dispose() {
			disposed = true;
			try {
				engineOsc?.stop();
				ctx?.close();
			} catch {
				// ignore teardown errors
			}
			ctx = null;
		}
	};
}
