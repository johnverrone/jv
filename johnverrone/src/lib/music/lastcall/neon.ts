import * as THREE from 'three';
import type { Stroke } from './glasses';
import { textTexture } from './textures';

/** Neon tubes and neon text shared by the signs, the bar and the drive-in. */

export interface NeonPart {
	mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
	base: THREE.Color;
	gain: number;
	/** Parts that misbehave like a dying tube. */
	glitch?: boolean;
}

export function neonMat(color: THREE.ColorRepresentation, map?: THREE.Texture) {
	return new THREE.MeshBasicMaterial({
		color,
		map: map ?? null,
		toneMapped: false,
		fog: false,
		transparent: !!map,
		blending: map ? THREE.AdditiveBlending : THREE.NormalBlending,
		depthWrite: !map
	});
}

export function strokeGeometry(s: Stroke, radius: number) {
	const v = s.pts.map(([x, y]) => new THREE.Vector3(x, y, 0));
	let curve: THREE.Curve<THREE.Vector3>;
	if (s.smooth) {
		curve = new THREE.CatmullRomCurve3(v, !!s.closed, 'centripetal');
	} else {
		const path = new THREE.CurvePath<THREE.Vector3>();
		const pts = s.closed ? [...v, v[0]] : v;
		for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
		curve = path;
	}
	const segs = Math.max(8, Math.round(curve.getLength() * 22));
	return new THREE.TubeGeometry(curve, segs, radius, 6, !!s.closed && !!s.smooth);
}

export function neonStrokes(strokes: Stroke[], mat: THREE.Material, radius = 0.05) {
	const g = new THREE.Group();
	for (const s of strokes) g.add(new THREE.Mesh(strokeGeometry(s, radius), mat));
	return g;
}

export function neonText(
	text: string,
	color: THREE.ColorRepresentation,
	opts: {
		font: string;
		size: number;
		maxWidth?: number;
		scale: number;
		maxW: number;
		/** Cap the height too (wrapped titles). */
		maxH?: number;
		tracking?: number;
	}
) {
	const t = textTexture(text, opts);
	const mat = neonMat(color, t.texture);
	let h = t.texture.image.height * opts.scale;
	let w = h * t.aspect;
	if (w > opts.maxW) {
		h *= opts.maxW / w;
		w = opts.maxW;
	}
	if (opts.maxH && h > opts.maxH) {
		w *= opts.maxH / h;
		h = opts.maxH;
	}
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
	return { mesh, mat, w, h };
}
