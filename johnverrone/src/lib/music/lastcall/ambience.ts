/**
 * Roadside ambience: palm trees (some uplit in neon), glow pools and power lines.
 * The goal is humid Florida night highway, not empty desert.
 *
 * All instanced, all MeshBasic/Line (unlit), so the cost is a handful of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { along } from './curve';
import { glowTexture } from './textures';

export interface Avoid {
	x: number;
	z: number;
	r: number;
}

export interface AmbienceOptions {
	startZ: number;
	endZ: number;
	tunnel: [number, number];
	overpassZ: number;
	/** World-space circles to keep clear (signs, the drive-in lot, the bar). */
	avoid: Avoid[];
	high: boolean;
}

const GROUND = -0.5;
const UPLIGHTS = [
	new THREE.Color(1.0, 0.18, 0.62), // hot pink
	new THREE.Color(0.15, 0.85, 1.0), // teal
	new THREE.Color(0.62, 0.3, 1.0) // violet
];

/** Seeded PRNG so the roadside is the same every visit. */
function prng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/* ------------------------------------------------------------ palm geometry */

/** Unit-height trunk leaning toward +x, tapered, brighter at the base (for uplights). */
function trunkGeometry(lean: number) {
	const curve = new THREE.CatmullRomCurve3([
		new THREE.Vector3(0, 0, 0),
		new THREE.Vector3(lean * 0.15, 0.35, 0),
		new THREE.Vector3(lean * 0.5, 0.7, 0),
		new THREE.Vector3(lean, 1, 0)
	]);
	const segs = 14;
	const radialSegs = 6;
	const geo = new THREE.TubeGeometry(curve, segs, 1, radialSegs, false);
	const pos = geo.attributes.position;
	const colors = new Float32Array(pos.count * 3);
	const p = new THREE.Vector3();
	const ringStride = radialSegs + 1;
	for (let i = 0; i < pos.count; i++) {
		p.fromBufferAttribute(pos, i);
		const ring = Math.min(segs, Math.floor(i / ringStride));
		const t = ring / segs;
		const c = curve.getPoint(t);
		// Scale radial offset in all 3 axes so tilted rings never poke above the crown.
		const r = THREE.MathUtils.lerp(0.21, 0.12, t);
		const rY = r * 0.08;
		pos.setXYZ(i, c.x + (p.x - c.x) * r, c.y + (p.y - c.y) * rY, c.z + (p.z - c.z) * r);
		// ring bumps + uplight falloff
		const bump = 0.85 + 0.15 * Math.sin(t * 90);
		const k = (0.14 + 0.86 * Math.exp(-t * 3.2)) * bump;
		colors.set([k, k, k], i * 3);
	}
	geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
	geo.computeBoundingSphere();
	return geo;
}

/** A crown of drooping, comb-edged fronds around the origin. */
function crownGeometry(rand: () => number) {
	const pos: number[] = [];
	const col: number[] = [];
	const idx: number[] = [];
	const fronds = 11;
	const segs = 14;
	for (let k = 0; k < fronds; k++) {
		const theta = (k / fronds) * Math.PI * 2 + rand() * 0.4;
		const L = 2.6 + rand() * 1.2;
		const rise = 0.45 + rand() * 0.55; // initial upward angle
		const droop = 1.1 + rand() * 0.9;
		const dir = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
		const side = new THREE.Vector3(-dir.z, 0, dir.x);
		const base = pos.length / 3;
		for (let i = 0; i <= segs; i++) {
			const t = i / segs;
			const r = L * t;
			const y = L * (Math.sin(rise) * t - droop * 0.55 * t * t);
			const spine = dir.clone().multiplyScalar(r * Math.cos(rise * (1 - t)));
			spine.y = y;
			// leaflets: wide in the middle, sawtooth edge, hanging down
			const w = 0.85 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (i % 2 ? 1 : 0.45);
			const hang = w * 0.55;
			for (const s of [-1, 0, 1]) {
				const v = spine.clone().addScaledVector(side, s * w);
				v.y -= s === 0 ? 0 : hang;
				pos.push(v.x, v.y, v.z);
				const c = s === 0 ? 0.7 : 0.45 - t * 0.15;
				col.push(c, c, c);
			}
			if (i < segs) {
				const a = base + i * 3;
				const b = a + 3;
				// left half (a, a+1 spine) and right half (a+1, a+2)
				idx.push(a, a + 1, b + 1, a, b + 1, b);
				idx.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
			}
		}
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
	geo.setIndex(idx);
	geo.computeBoundingSphere();
	return geo;
}

/* ----------------------------------------------------------------- builder */

export function buildAmbience(scene: THREE.Scene, opts: AmbienceOptions) {
	const rand = prng(2026);
	const group = new THREE.Group();
	scene.add(group);

	const [t0, t1] = opts.tunnel;
	const clear = (x: number, z: number, pad = 0) =>
		!opts.avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r + pad);
	const inTunnel = (z: number, pad: number) => z < t0 + pad && z > t1 - pad;

	/* palms ------------------------------------------------------------- */
	type Palm = { x: number; z: number; h: number; rot: number; s: number; lit: number };
	const palms: Palm[] = [];
	const density = opts.high ? 1 : 0.6;
	for (let z = opts.startZ - 26; z > opts.endZ - 120; z -= (12 + rand() * 16) / density) {
		if (inTunnel(z, 28) || Math.abs(z - opts.overpassZ) < 14) continue;
		const side = rand() < 0.5 ? -1 : 1;
		const cluster = rand() < 0.3 ? 3 : rand() < 0.5 ? 2 : 1;
		const lat0 = side * (9 + rand() * 12);
		for (let c = 0; c < cluster; c++) {
			const lat = lat0 + side * c * (1.6 + rand() * 1.5);
			const zz = z + (rand() - 0.5) * 5;
			const p = along(zz, lat);
			if (!clear(p.x, p.z, 2)) continue;
			palms.push({
				x: p.x,
				z: p.z,
				h: 8 + rand() * 6,
				rot: rand() * Math.PI * 2,
				s: 0.85 + rand() * 0.35,
				// roughly one in four clusters gets uplights
				lit: c === 0 && rand() < 0.28 ? Math.floor(rand() * UPLIGHTS.length) : -1
			});
		}
	}

	const leanA = trunkGeometry(1.1);
	const leanB = trunkGeometry(2.0);
	const crownGeo = crownGeometry(rand);
	const palmMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
	const glowMat = new THREE.MeshBasicMaterial({
		map: glowTexture(),
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});

	const byLean = [palms.filter((_, i) => i % 3 !== 0), palms.filter((_, i) => i % 3 === 0)];
	const trunks = byLean.map((list, li) => {
		const im = new THREE.InstancedMesh(li ? leanB : leanA, palmMat, list.length);
		im.frustumCulled = false;
		return { im, list, lean: li ? 2.0 : 1.1 };
	});
	const crowns = new THREE.InstancedMesh(crownGeo, palmMat, palms.length);
	crowns.frustumCulled = false;
	const litPalms = palms.filter((p) => p.lit >= 0);
	const pools = new THREE.InstancedMesh(
		new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
		glowMat,
		Math.max(1, litPalms.length * 2)
	);
	pools.frustumCulled = false;

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const UP = new THREE.Vector3(0, 1, 0);
	const v = new THREE.Vector3();
	const sc = new THREE.Vector3();
	const DARK = new THREE.Color(0.045, 0.04, 0.065);
	const tint = new THREE.Color();

	let ci = 0;
	for (const { im, list, lean } of trunks) {
		list.forEach((p, i) => {
			q.setFromAxisAngle(UP, p.rot);
			m.compose(v.set(p.x, GROUND, p.z), q, sc.set(p.s, p.h, p.s));
			im.setMatrixAt(i, m);
			tint.copy(p.lit >= 0 ? UPLIGHTS[p.lit] : DARK).multiplyScalar(p.lit >= 0 ? 0.55 : 1);
			im.setColorAt(i, tint);
			// crown sits on the (rotated) trunk top
			const top = new THREE.Vector3(lean * p.s, p.h, 0).applyQuaternion(q);
			m.compose(
				v.set(p.x + top.x, GROUND + p.h, p.z + top.z),
				q,
				sc.setScalar(p.s * (0.9 + (p.h - 8) * 0.04))
			);
			crowns.setMatrixAt(ci, m);
			tint.copy(DARK);
			if (p.lit >= 0) tint.lerp(UPLIGHTS[p.lit], 0.18);
			crowns.setColorAt(ci, tint);
			ci++;
		});
		im.instanceMatrix.needsUpdate = true;
		group.add(im);
	}
	group.add(crowns);

	litPalms.forEach((p, i) => {
		const c = UPLIGHTS[p.lit];
		// a wide soft pool plus a hot spot at the fixture
		m.compose(v.set(p.x, GROUND + 0.05, p.z), q.identity(), sc.set(7, 1, 7));
		pools.setMatrixAt(i * 2, m);
		pools.setColorAt(i * 2, tint.copy(c).multiplyScalar(0.55));
		m.compose(v.set(p.x, GROUND + 0.06, p.z), q, sc.set(1.6, 1, 1.6));
		pools.setMatrixAt(i * 2 + 1, m);
		pools.setColorAt(i * 2 + 1, tint.copy(c).multiplyScalar(1.4));
	});
	pools.count = litPalms.length * 2;
	group.add(pools);

	/* power lines --------------------------------------------------------- */
	const POLE_H = 10.5;
	const LAT = -19;
	const SPAN = 44;
	type Pole = { x: number; z: number; heading: number };
	const runs: Pole[][] = [];
	let run: Pole[] = [];
	for (let z = opts.startZ - 40; z > opts.endZ - 100; z -= SPAN) {
		const p = along(z, LAT);
		if (inTunnel(z, 30) || !clear(p.x, p.z, 3) || Math.abs(z - opts.overpassZ) < 12) {
			if (run.length > 1) runs.push(run);
			run = [];
			continue;
		}
		run.push({ x: p.x, z: p.z, heading: p.heading });
	}
	if (run.length > 1) runs.push(run);
	const poles = runs.flat();

	const woodMat = new THREE.MeshBasicMaterial({ color: 0x0b0a10 });
	const poleIm = new THREE.InstancedMesh(
		mergeGeometries([
			new THREE.CylinderGeometry(0.13, 0.18, POLE_H, 6).translate(0, POLE_H / 2, 0),
			new THREE.BoxGeometry(3.0, 0.16, 0.16).translate(0, POLE_H - 0.6, 0),
			new THREE.BoxGeometry(1.8, 0.12, 0.12).translate(0, POLE_H - 1.5, 0)
		])!,
		woodMat,
		Math.max(1, poles.length)
	);
	poleIm.frustumCulled = false;
	poles.forEach((p, i) => {
		q.setFromAxisAngle(UP, p.heading);
		m.compose(v.set(p.x, GROUND, p.z), q, sc.set(1, 1, 1));
		poleIm.setMatrixAt(i, m);
	});
	poleIm.count = poles.length;
	group.add(poleIm);

	// sagging wires between neighbors (3 on the top bar, 2 on the lower one)
	const wire: number[] = [];
	const SEG = 12;
	const attach = [
		[-1.35, POLE_H - 0.5],
		[0, POLE_H - 0.5],
		[1.35, POLE_H - 0.5],
		[-0.8, POLE_H - 1.4],
		[0.8, POLE_H - 1.4]
	];
	for (const r of runs) {
		for (let i = 0; i < r.length - 1; i++) {
			const a = r[i];
			const b = r[i + 1];
			// crossbars run across the road direction
			const ax = Math.cos(a.heading);
			const az = -Math.sin(a.heading);
			const bx = Math.cos(b.heading);
			const bz = -Math.sin(b.heading);
			for (const [off, y] of attach) {
				for (let s = 0; s < SEG; s++) {
					for (const t of [s / SEG, (s + 1) / SEG]) {
						const x = THREE.MathUtils.lerp(a.x + ax * off, b.x + bx * off, t);
						const z = THREE.MathUtils.lerp(a.z + az * off, b.z + bz * off, t);
						const sag = 4 * t * (1 - t) * 1.1;
						wire.push(x, GROUND + y - sag, z);
					}
				}
			}
		}
	}
	const wireGeo = new THREE.BufferGeometry();
	wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
	const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x07070b }));
	wires.frustumCulled = false;
	group.add(wires);

	return {
		/** Uplights and pools fade as the sky gets light. */
		update(dawn: number) {
			const k = 1 - dawn * 0.85;
			glowMat.opacity = k;
			palmMat.color.setScalar(1 - dawn * 0.4);
		},
		dispose() {
			scene.remove(group);
			for (const g of [leanA, leanB, crownGeo, wireGeo, poleIm.geometry, pools.geometry]) {
				g.dispose();
			}
			palmMat.dispose();
			glowMat.map?.dispose();
			glowMat.dispose();
			woodMat.dispose();
			(wires.material as THREE.Material).dispose();
		}
	};
}
