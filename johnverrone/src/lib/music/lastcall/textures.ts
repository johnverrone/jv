import * as THREE from 'three';

export const FONTS = {
	neon: 'Yellowtail',
	display: 'Anton',
	mono: 'Space Mono'
};

const canvasTexture = (canvas: HTMLCanvasElement) => {
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;
};

/** Soft radial falloff, used for lamp halos and headlight sprites. */
export function glowTexture(size = 128) {
	const c = document.createElement('canvas');
	c.width = c.height = size;
	const g = c.getContext('2d')!;
	const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	grad.addColorStop(0, 'rgba(255,255,255,1)');
	grad.addColorStop(0.15, 'rgba(255,255,255,0.55)');
	grad.addColorStop(0.45, 'rgba(255,255,255,0.12)');
	grad.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = grad;
	g.fillRect(0, 0, size, size);
	return canvasTexture(c);
}

function wrap(g: CanvasRenderingContext2D, text: string, maxWidth: number) {
	const words = text.split(' ');
	const lines: string[] = [];
	let line = '';
	for (const w of words) {
		const test = line ? `${line} ${w}` : w;
		if (g.measureText(test).width > maxWidth && line) {
			lines.push(line);
			line = w;
		} else line = test;
	}
	if (line) lines.push(line);
	return lines;
}

/**
 * White text on transparent, meant to be tinted by material color so the
 * same texture can flicker between "off" glass and "on" neon.
 */
export function textTexture(
	text: string,
	opts: { font: string; size: number; maxWidth?: number; weight?: string; tracking?: number }
) {
	const pad = opts.size * 0.5;
	const c = document.createElement('canvas');
	const g = c.getContext('2d')!;
	const font = `${opts.weight ?? '400'} ${opts.size}px "${opts.font}"`;
	g.font = font;
	// measure with the same letter spacing we draw with, or tracked lines get clipped
	if (opts.tracking) g.letterSpacing = `${opts.tracking}px`;
	const lines = opts.maxWidth ? wrap(g, text, opts.maxWidth) : [text];
	const lineH = opts.size * 1.05;
	// browsers without canvas letterSpacing ignore it on both sides; the extra slack is harmless
	const width =
		Math.max(...lines.map((l) => g.measureText(l).width + (opts.tracking ?? 0) * l.length)) +
		pad * 2;
	c.width = Math.ceil(width);
	c.height = Math.ceil(lineH * lines.length + pad * 2);
	g.font = font;
	if (opts.tracking) g.letterSpacing = `${opts.tracking}px`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillStyle = '#fff';
	g.shadowColor = 'rgba(255,255,255,0.75)';
	g.shadowBlur = opts.size * 0.025;
	g.strokeStyle = '#fff';
	g.lineWidth = opts.size * 0.012;
	g.lineJoin = 'round';
	lines.forEach((l, i) => {
		g.strokeText(l, c.width / 2, pad + lineH * (i + 0.5));
		g.fillText(l, c.width / 2, pad + lineH * (i + 0.5));
	});
	return { texture: canvasTexture(c), aspect: c.width / c.height, lines: lines.length };
}

/** Green highway mile marker carrying the rank. */
export function mileMarkerTexture(rank: number) {
	const c = document.createElement('canvas');
	c.width = 128;
	c.height = 256;
	const g = c.getContext('2d')!;
	g.fillStyle = '#0d6b3a';
	g.beginPath();
	g.roundRect(4, 4, 120, 248, 12);
	g.fill();
	g.strokeStyle = '#f4f4ee';
	g.lineWidth = 6;
	g.beginPath();
	g.roundRect(12, 12, 104, 232, 8);
	g.stroke();
	g.fillStyle = '#f4f4ee';
	g.textAlign = 'center';
	g.font = `700 30px "${FONTS.display}"`;
	g.fillText('MILE', 64, 62);
	g.font = `400 ${rank >= 10 ? 96 : 120}px "${FONTS.display}"`;
	g.fillText(String(rank), 64, 190);
	return canvasTexture(c);
}

/** Yellow curve chevron, pointing right. Flip the UVs for left turns. */
export function chevronTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d')!;
	g.fillStyle = '#f2c200';
	g.fillRect(0, 0, 128, 128);
	g.fillStyle = '#111';
	g.beginPath();
	g.moveTo(30, 14);
	g.lineTo(62, 14);
	g.lineTo(104, 64);
	g.lineTo(62, 114);
	g.lineTo(30, 114);
	g.lineTo(72, 64);
	g.closePath();
	g.fill();
	return canvasTexture(c);
}

/** Green guide sign, e.g. over a tunnel portal. */
export function guideSignTexture(lines: string[]) {
	const c = document.createElement('canvas');
	c.width = 1024;
	c.height = 256;
	const g = c.getContext('2d')!;
	g.fillStyle = '#0d6b3a';
	g.beginPath();
	g.roundRect(4, 4, 1016, 248, 18);
	g.fill();
	g.strokeStyle = '#f4f4ee';
	g.lineWidth = 8;
	g.beginPath();
	g.roundRect(16, 16, 992, 224, 12);
	g.stroke();
	g.fillStyle = '#f4f4ee';
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.font = `400 ${lines.length > 1 ? 84 : 120}px "${FONTS.display}"`;
	if (lines.length > 1) {
		g.fillText(lines[0], 512, 92);
		g.font = `700 44px "${FONTS.mono}"`;
		g.fillText(lines[1], 512, 182);
	} else g.fillText(lines[0], 512, 132);
	return canvasTexture(c);
}
