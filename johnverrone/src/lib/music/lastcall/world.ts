import * as THREE from 'three';
import { along, cx, frameAt, turnRate } from './curve';
import { retroShader, tunnelShader } from './shaders';
import { FONTS, chevronTexture, guideSignTexture, textTexture } from './textures';

/**
 * Everything along the road that isn't a song: hills, the tunnel, the
 * overpass, and the retroreflective roadside hardware that glints in the
 * headlights as the road bends.
 */

export interface WorldOptions {
	startZ: number;
	endZ: number;
	/** [entrance z, exit z], entrance is the larger z. */
	tunnel: [number, number];
	overpassZ: number;
	high: boolean;
	/** Flat spots in the hills (the drive-in lot). */
	clearings?: { x: number; z: number; r: number }[];
	/** Roadside spots (e.g. rooftop storefronts) where curve chevrons shouldn't block the facade. */
	noChevron?: { z: number; side: number }[];
}

export interface WorldFrame {
	cam: THREE.Vector3;
	camF: THREE.Vector3;
	fog: THREE.Color;
	density: number;
	dawn: number;
	time?: number;
}

export const TUNNEL_SPACING = 8;

const ss = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
const h2 = (x: number, y: number) => {
	const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
	return s - Math.floor(s);
};
const vnoise = (x: number, y: number) => {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const ux = fx * fx * (3 - 2 * fx);
	const uy = fy * fy * (3 - 2 * fy);
	const a = h2(ix, iy);
	const b = h2(ix + 1, iy);
	const c = h2(ix, iy + 1);
	const d = h2(ix + 1, iy + 1);
	return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};
const fbm = (x: number, y: number) => {
	let v = 0;
	let a = 0.5;
	for (let i = 0; i < 4; i++) {
		v += a * vnoise(x, y);
		x *= 2.03;
		y *= 2.03;
		a *= 0.5;
	}
	return v;
};

export function buildWorld(scene: THREE.Scene, opts: WorldOptions) {
	const [t0, t1] = opts.tunnel;
	const inTunnel = (z: number, pad = 0) => z < t0 + pad && z > t1 - pad;
	const disposables: { dispose(): void }[] = [];

	/* shared uniforms, one set for every custom material out here */
	const shared = {
		uCam: { value: new THREE.Vector3() },
		uCamF: { value: new THREE.Vector3(0, 0, -1) },
		uFogColor: { value: new THREE.Color() },
		uFogDensity: { value: 0.009 }
	};

	const retro = (color: THREE.ColorRepresentation, gain: number, map?: THREE.Texture) => {
		const m = new THREE.ShaderMaterial({
			vertexShader: retroShader.vertexShader,
			fragmentShader: retroShader.fragmentShader,
			uniforms: {
				...shared,
				uColor: { value: new THREE.Color(color) },
				uGain: { value: gain },
				uMap: { value: map ?? null }
			},
			defines: map ? { USE_RETRO_MAP: '' } : {},
			side: THREE.DoubleSide
		});
		disposables.push(m);
		if (map) disposables.push(map);
		return m;
	};

	const tmpM = new THREE.Matrix4();
	const tmpQ = new THREE.Quaternion();
	const UP = new THREE.Vector3(0, 1, 0);
	const ONE = new THREE.Vector3(1, 1, 1);
	const place = (z: number, lat: number, y: number, yaw = 0) => {
		const a = along(z, lat);
		tmpQ.setFromAxisAngle(UP, a.heading + yaw);
		return tmpM.compose(new THREE.Vector3(a.x, y, a.z), tmpQ, ONE).clone();
	};
	const placeObj = (o: THREE.Object3D, z: number, lat = 0, y = 0) => {
		const a = along(z, lat);
		o.position.set(a.x, y, a.z);
		o.rotation.y = a.heading;
		return o;
	};
	const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[]) => {
		const im = new THREE.InstancedMesh(geo, mat, Math.max(1, ms.length));
		ms.forEach((m, i) => im.setMatrixAt(i, m));
		im.count = ms.length;
		im.frustumCulled = false;
		scene.add(im);
		return im;
	};

	/* ------------------------------------------------------------ hills */
	{
		const zA = opts.startZ + 260;
		const zB = opts.endZ - 700;
		const len = zA - zB;
		const geo = new THREE.PlaneGeometry(900, len, opts.high ? 200 : 72, opts.high ? 460 : 160);
		geo.rotateX(-Math.PI / 2);
		geo.translate(0, 0, (zA + zB) / 2);
		const pos = geo.attributes.position as THREE.BufferAttribute;
		const colors = new Float32Array(pos.count * 3);
		const hillStart = opts.high ? 28 : 34;
		for (let i = 0; i < pos.count; i++) {
			const x = pos.getX(i);
			const z = pos.getZ(i);
			const sl = cx(z - 0.5) - cx(z + 0.5);
			const d = Math.abs(x - cx(z)) / Math.hypot(1, sl);
			let h = ss(hillStart, 102, d) * (4 + 38 * fbm(x * 0.008 + 3, z * 0.006));
			h += ss(82, 260, d) * 45 * fbm(x * 0.004, z * 0.004 + 7);
			// the hill the tunnel goes through, hugging the bore & portals cleanly without encroaching on neighboring signs
			const near = ss(t0 + 16, t0 - 2, z) * ss(t1 - 16, t1 + 2, z);
			h += near * ss(16, 32, d) * (16 + 10 * vnoise(x * 0.05, z * 0.05));
			for (const c of opts.clearings ?? []) {
				h *= ss(c.r, c.r * 1.45, Math.hypot(x - c.x, z - c.z));
			}
			pos.setY(i, h > 0.05 ? h : -0.5);
			const v = 0.014 + 0.03 * Math.min(1, h / 45) + 0.007 * vnoise(x * 0.3, z * 0.3);
			colors.set([v * 0.92, v * 0.78, v * 1.32], i * 3);
		}
		geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
		const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
		scene.add(new THREE.Mesh(geo, mat));
		disposables.push(geo, mat);

		// the mound over the tunnel itself
		const mid = (t0 + t1) / 2;
		const half = (t0 - t1) / 2;
		// upper hemisphere only, sitting on the tunnel roof, so nothing pokes into the bore
		const mg = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
		const mp = mg.attributes.position as THREE.BufferAttribute;
		for (let i = 0; i < mp.count; i++) {
			const k = 1 + 0.14 * (vnoise(mp.getX(i) * 3 + 1, mp.getZ(i) * 3) - 0.5);
			mp.setXYZ(i, mp.getX(i) * k, mp.getY(i) * k, mp.getZ(i) * k);
		}
		const mound = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ color: 0x0b0c12 }));
		placeObj(mound, mid, 0, 6.7);
		mound.scale.set(48, 22, half + 1);
		scene.add(mound);
	}

	/* ----------------------------------------------------------- tunnel */
	const lampMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(5, 2.6, 1.0),
		toneMapped: false
	});
	const tunnelMat = new THREE.ShaderMaterial({
		...tunnelShader,
		uniforms: {
			...shared,
			uZ0: { value: t0 },
			uSpacing: { value: TUNNEL_SPACING }
		},
		side: THREE.DoubleSide
	});
	disposables.push(tunnelMat, lampMat);
	{
		const profile: [number, number][] = [
			[-6.4, 0],
			[-6.4, 4.6],
			[-4.8, 6.6],
			[4.8, 6.6],
			[6.4, 4.6],
			[6.4, 0]
		];
		const segLen: number[] = [0];
		for (let i = 1; i < profile.length; i++) {
			const [ax, ay] = profile[i - 1];
			const [bx, by] = profile[i];
			segLen.push(segLen[i - 1] + Math.hypot(bx - ax, by - ay));
		}
		const total = segLen[segLen.length - 1];
		const step = 1.5;
		const rings = Math.ceil((t0 - t1) / step) + 1;
		const P = profile.length;
		const positions = new Float32Array(rings * P * 3);
		const road = new Float32Array(rings * P * 2);
		for (let r = 0; r < rings; r++) {
			const z = Math.max(t1, t0 - r * step);
			const f = frameAt(z);
			for (let i = 0; i < P; i++) {
				const [lat, y] = profile[i];
				const o = (r * P + i) * 3;
				positions[o] = f.x + f.rx * lat;
				positions[o + 1] = y;
				positions[o + 2] = f.z + f.rz * lat;
				road[(r * P + i) * 2] = z;
				road[(r * P + i) * 2 + 1] = segLen[i] / total;
			}
		}
		const idx: number[] = [];
		for (let r = 0; r < rings - 1; r++) {
			for (let i = 0; i < P - 1; i++) {
				const a = r * P + i;
				const b = a + P;
				idx.push(a, b, a + 1, a + 1, b, b + 1);
			}
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
		geo.setAttribute('aRoad', new THREE.BufferAttribute(road, 2));
		geo.setIndex(idx);
		scene.add(new THREE.Mesh(geo, tunnelMat));
		disposables.push(geo);

		const lamps: THREE.Matrix4[] = [];
		for (let z = t0 - TUNNEL_SPACING / 2; z > t1; z -= TUNNEL_SPACING) lamps.push(place(z, 0, 6.5));
		instanced(new THREE.BoxGeometry(0.45, 0.1, 1.8), lampMat, lamps);

		// Curved neon arch ribs tracing the entire Warped Tunnel bore (alternating Vice cyan & hot pink)
		const archPath = new THREE.CurvePath<THREE.Vector3>();
		const archPts = [
			new THREE.Vector3(-6.22, 0.35, 0),
			new THREE.Vector3(-6.22, 4.5, 0),
			new THREE.Vector3(-4.68, 6.42, 0),
			new THREE.Vector3(4.68, 6.42, 0),
			new THREE.Vector3(6.22, 4.5, 0),
			new THREE.Vector3(6.22, 0.35, 0)
		];
		for (let i = 0; i < archPts.length - 1; i++) {
			archPath.add(new THREE.LineCurve3(archPts[i], archPts[i + 1]));
		}
		const archGeo = new THREE.TubeGeometry(archPath, 20, 0.065, 5, false);
		const ribMat = new THREE.MeshBasicMaterial({
			color: 0xffffff,
			toneMapped: false
		});
		disposables.push(archGeo, ribMat);
		const ribMatrices: THREE.Matrix4[] = [];
		for (let z = t0 - 6; z > t1 + 4; z -= TUNNEL_SPACING * 2) {
			ribMatrices.push(place(z, 0, 0));
		}
		const ribIm = instanced(archGeo, ribMat, ribMatrices);
		const cyanRib = new THREE.Color(0.24, 1.45, 1.85);
		const pinkRib = new THREE.Color(1.85, 0.25, 0.95);
		ribMatrices.forEach((_, i) => ribIm.setColorAt(i, i % 2 === 0 ? cyanRib : pinkRib));
		if (ribIm.instanceColor) ribIm.instanceColor.needsUpdate = true;

		// portals
		const concrete = retro(0x2b2a2e, 1.3);
		for (const [z, front] of [
			[t0, true],
			[t1, false]
		] as const) {
			const g = new THREE.Group();
			const left = new THREE.Mesh(new THREE.BoxGeometry(34, 17, 2), concrete);
			left.position.set(-6.4 - 17, 8.5, 0);
			const right = left.clone();
			right.position.x = 6.4 + 17;
			const top = new THREE.Mesh(new THREE.BoxGeometry(12.8, 10.4, 2), concrete);
			top.position.set(0, 6.6 + 5.2, 0);
			g.add(left, right, top);
			if (front) {
				const sign = new THREE.Mesh(
					new THREE.PlaneGeometry(7.2, 1.8),
					retro(0xffffff, 2.2, guideSignTexture(['WARPED TUNNEL', 'NO SKIPPING TRACKS']))
				);
				sign.position.set(0, 9.6, 1.05);
				g.add(sign);
				for (const s of [-1, 1]) {
					const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.25), lampMat);
					l.position.set(s * 5.2, 12.4, 1.1);
					g.add(l);
				}
			}
			scene.add(placeObj(g, z));
		}
	}

	/* --------------------------------------------------------- overpass */
	const overpassCars: { group: THREE.Group; dir: number; speed: number; offset: number }[] = [];
	{
		const concrete = retro(0x2f2d31, 1.1);
		const g = new THREE.Group();
		const deck = new THREE.Mesh(new THREE.BoxGeometry(110, 1.5, 8), concrete);
		deck.position.y = 7.7;
		g.add(deck);
		for (const zz of [-3.9, 3.9]) {
			const rail = new THREE.Mesh(new THREE.BoxGeometry(110, 1.0, 0.3), concrete);
			rail.position.set(0, 8.95, zz);
			g.add(rail);
			const topBar = new THREE.Mesh(new THREE.BoxGeometry(110, 0.08, 0.08), concrete);
			topBar.position.set(0, 9.95, zz);
			g.add(topBar);
		}
		const spanMat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(0.2, 1.1, 1.45),
			toneMapped: false
		});
		disposables.push(spanMat);
		const spanStrip = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.08, 0.08), spanMat);
		spanStrip.position.set(0, 6.96, 4.02);
		g.add(spanStrip);

		for (const s of [-1, 1]) {
			const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 7, 5), concrete);
			pillar.position.set(s * 9.5, 3.5, 0);
			g.add(pillar);
			const l = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.4), lampMat);
			l.position.set(s * 4.5, 6.9, 3.4);
			g.add(l);
		}
		const tag = textTexture("POP PUNK'S NOT DEAD", { font: FONTS.display, size: 110, tracking: 6 });
		const paint = retro(0xff5aa8, 2.6, tag.texture);
		paint.transparent = true;
		paint.depthWrite = false;
		const tagH = 0.9;
		const tagMesh = new THREE.Mesh(new THREE.PlaneGeometry(tagH * tag.aspect, tagH), paint);
		tagMesh.position.set(-1.5, 7.7, 4.02);
		tagMesh.rotation.z = 0.03;
		g.add(tagMesh);

		// Animated cross-traffic cruising across the overpass deck above you
		const headCrossMat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(2.6, 2.3, 1.8),
			toneMapped: false
		});
		const tailCrossMat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(2.4, 0.14, 0.2),
			toneMapped: false
		});
		const bodyCrossMat = new THREE.MeshBasicMaterial({ color: 0x0a0912 });
		disposables.push(headCrossMat, tailCrossMat, bodyCrossMat);
		for (const spec of [
			{ dir: 1, laneZ: 1.7, speed: 18, offset: 0 },
			{ dir: -1, laneZ: -1.7, speed: 22, offset: 45 }
		]) {
			const cg = new THREE.Group();
			const cb = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.0, 1.8), bodyCrossMat);
			cb.position.y = 0.65;
			const ch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 1.5), headCrossMat);
			ch.position.set(spec.dir * 2.15, 0.72, 0);
			const ct = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 1.5), tailCrossMat);
			ct.position.set(-spec.dir * 2.15, 0.74, 0);
			cg.add(cb, ch, ct);
			cg.position.set(0, 8.5, spec.laneZ);
			g.add(cg);
			overpassCars.push({ group: cg, dir: spec.dir, speed: spec.speed, offset: spec.offset });
		}

		scene.add(placeObj(g, opts.overpassZ));
	}

	/* ------------------------------------------- delineators + chevrons */
	{
		const right: THREE.Matrix4[] = [];
		const left: THREE.Matrix4[] = [];
		const posts: THREE.Matrix4[] = [];
		for (let z = opts.startZ - 20; z > opts.endZ - 200; z -= 22) {
			if (inTunnel(z, 6) || Math.abs(z - opts.overpassZ) < 6) continue;
			for (const s of [-1, 1]) {
				posts.push(place(z, s * 5.4, 0.5));
				(s > 0 ? right : left).push(place(z, s * 5.4, 0.98));
			}
		}
		const plate = new THREE.PlaneGeometry(0.1, 0.24);
		instanced(plate, retro(0xffffff, 5), right);
		instanced(plate, retro(0xffb020, 5), left);
		instanced(new THREE.BoxGeometry(0.08, 1, 0.08), retro(0x3a3a40, 0.6), posts);

		const chev: THREE.Matrix4[] = [];
		const flips: number[] = [];
		const cposts: THREE.Matrix4[] = [];
		for (let z = opts.startZ - 40; z > opts.endZ + 60; z -= 15) {
			const t = turnRate(z);
			if (Math.abs(t) < 0.0068 || inTunnel(z, 10)) continue;
			const side = t < 0 ? -1 : 1;
			if (opts.noChevron?.some((c) => c.side === side && Math.abs(z - c.z) < 22)) continue;
			const lat = side * 6.3; // outside of the bend
			chev.push(place(z, lat, 1.75));
			cposts.push(place(z, lat, 0.6, 0));
			flips.push(t < 0 ? 0 : 1);
		}
		const cg = new THREE.PlaneGeometry(0.85, 1.05);
		const flipAttr = new Float32Array(chev.length || 1);
		flips.forEach((f, i) => (flipAttr[i] = f));
		cg.setAttribute('aFlip', new THREE.InstancedBufferAttribute(flipAttr, 1));
		instanced(cg, retro(0xffffff, 3.2, chevronTexture()), chev);
		instanced(new THREE.BoxGeometry(0.08, 1.2, 0.08), retro(0x3a3a40, 0.6), cposts);

		// guardrails on the outside of the tighter bends
		const railMat = retro(0x55595f, 0.9);
		let run: { lat: number; zs: number[] } | null = null;
		const flush = () => {
			if (!run || run.zs.length < 4) return (run = null);
			const verts: number[] = [];
			const idx: number[] = [];
			run.zs.forEach((z, i) => {
				const a = along(z, run!.lat);
				verts.push(a.x, 0.45, a.z, a.x, 0.85, a.z);
				if (i > 0) {
					const b = (i - 1) * 2;
					idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
				}
			});
			const geo = new THREE.BufferGeometry();
			geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
			geo.setAttribute(
				'uv',
				new THREE.Float32BufferAttribute(new Array((verts.length / 3) * 2).fill(0), 2)
			);
			geo.setIndex(idx);
			scene.add(new THREE.Mesh(geo, railMat));
			disposables.push(geo);
			const rposts: THREE.Matrix4[] = [];
			for (let i = 0; i < run.zs.length; i += 3) rposts.push(place(run.zs[i], run.lat + 0.1, 0.4));
			instanced(new THREE.BoxGeometry(0.12, 0.8, 0.12), retro(0x3a3a40, 0.6), rposts);
			run = null;
		};
		for (let z = opts.startZ - 40; z > opts.endZ + 40; z -= 1.5) {
			const t = turnRate(z);
			const lat = t < 0 ? -5.9 : 5.9;
			if (Math.abs(t) > 0.005 && !inTunnel(z, 8)) {
				if (run && run.lat !== lat) flush();
				if (!run) run = { lat, zs: [] };
				run.zs.push(z);
			} else flush();
		}
		flush();
	}

	return {
		inTunnel,
		/** Called once per frame before rendering. */
		update(f: WorldFrame) {
			shared.uCam.value.copy(f.cam);
			shared.uCamF.value.copy(f.camF);
			shared.uFogColor.value.copy(f.fog);
			shared.uFogDensity.value = f.density;
			lampMat.color.setRGB(5, 2.6, 1.0).multiplyScalar(1 - f.dawn * 0.6);
			const t = f.time ?? 0;
			for (const oc of overpassCars) {
				const span = 104;
				const p = ((t * oc.speed + oc.offset) % span) - span / 2;
				oc.group.position.x = oc.dir > 0 ? p : -p;
			}
		},
		dispose() {
			for (const d of disposables) d.dispose();
		}
	};
}
