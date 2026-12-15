/**
 * Procedural "Neon GTA" 3D model builders for Last Call 2026.
 *
 * Every asset is built from lean procedural geometries (extruded silhouettes,
 * merged meshes, instanced fleets, and shader-driven lit facades) so the world
 * feels rich and alive like a Vice City night drive while staying well inside
 * a 60fps mobile triangle & draw-call budget.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { along } from './curve';
import { GLASSES } from './glasses';
import { neonMat, neonStrokes, neonText, type NeonPart } from './neon';
import { FONTS, glowTexture } from './textures';

/* ------------------------------------------------------------------ shared */

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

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

/** Merge geometries safely by normalizing to non-indexed position+normal attributes. */
function mergeClean(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
	const normalized = geos.map((g) => {
		const nonIdx = g.index ? g.toNonIndexed() : g.clone();
		for (const key of Object.keys(nonIdx.attributes)) {
			if (key !== 'position' && key !== 'normal') nonIdx.deleteAttribute(key);
		}
		if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
		g.dispose();
		return nonIdx;
	});
	const merged = mergeGeometries(normalized, false)!;
	for (const g of normalized) g.dispose();
	return merged;
}

/* ---------------------------------------------------- sculpted retro coupe */

export interface CarAssets {
	bodyGeo: THREE.BufferGeometry;
	glassGeo: THREE.BufferGeometry;
	wheelGeo: THREE.BufferGeometry;
	headGeo: THREE.BufferGeometry;
	tailGeo: THREE.BufferGeometry;
	bodyMat: THREE.MeshBasicMaterial;
	glassMat: THREE.MeshBasicMaterial;
	wheelMat: THREE.MeshBasicMaterial;
	headMat: THREE.MeshBasicMaterial;
	tailMat: THREE.MeshBasicMaterial;
	dispose(): void;
}

/**
 * Low-poly (~260 tri) 80s/90s Vice City sports coupe silhouette (wedge nose,
 * raked windshield, fastback rear deck, spoiler lip, 4 wheels, full-width LED
 * taillight bar, twin projector headlights). Faces +Z in local space.
 */
export function createCarAssets(darkMat?: THREE.Material): CarAssets {
	const profile = new THREE.Shape();
	profile.moveTo(-2.22, 0.28);
	profile.lineTo(2.24, 0.25);
	profile.lineTo(2.28, 0.48);
	profile.lineTo(1.75, 0.72);
	profile.lineTo(0.82, 0.8);
	profile.lineTo(0.22, 1.24);
	profile.lineTo(-0.78, 1.23);
	profile.lineTo(-1.72, 0.88);
	profile.lineTo(-2.12, 0.9);
	profile.lineTo(-2.24, 1.04);
	profile.lineTo(-2.3, 0.84);
	profile.lineTo(-2.26, 0.52);
	profile.closePath();

	const bodyRaw = new THREE.ExtrudeGeometry(profile, {
		depth: 1.88,
		bevelEnabled: true,
		bevelSegments: 1,
		steps: 1,
		bevelSize: 0.06,
		bevelThickness: 0.08
	});
	bodyRaw.translate(0, 0, -0.94);
	bodyRaw.rotateY(-Math.PI / 2);

	const bodyGeo = mergeClean([
		bodyRaw,
		new THREE.BoxGeometry(1.98, 0.14, 2.55).translate(0, 0.26, 0.0),
		new THREE.BoxGeometry(1.88, 0.06, 0.24).translate(0, 1.02, -2.18)
	]);

	const glassGeo = mergeClean([
		new THREE.PlaneGeometry(1.48, 0.66).rotateX(-0.76).translate(0, 1.03, 0.56),
		new THREE.PlaneGeometry(1.42, 0.76).rotateX(Math.PI + 0.42).translate(0, 1.04, -1.26),
		new THREE.PlaneGeometry(1.22, 0.34).rotateY(Math.PI / 2).translate(0.95, 1.01, -0.25),
		new THREE.PlaneGeometry(1.22, 0.34).rotateY(-Math.PI / 2).translate(-0.95, 1.01, -0.25)
	]);

	const wheels: THREE.BufferGeometry[] = [];
	for (const wx of [-0.92, 0.92]) {
		for (const wz of [1.34, -1.32]) {
			wheels.push(
				new THREE.CylinderGeometry(0.32, 0.32, 0.24, 8)
					.rotateZ(Math.PI / 2)
					.translate(wx, 0.32, wz)
			);
		}
	}
	const wheelGeo = mergeClean(wheels);

	const headGeo = mergeClean([
		new THREE.BoxGeometry(0.42, 0.13, 0.08).translate(-0.64, 0.54, 2.27),
		new THREE.BoxGeometry(0.42, 0.13, 0.08).translate(0.64, 0.54, 2.27)
	]);

	const tailGeo = mergeClean([
		new THREE.BoxGeometry(1.76, 0.13, 0.06).translate(0, 0.7, -2.29)
	]);

	void darkMat;
	const bodyMat = new THREE.MeshBasicMaterial({ color: 0x0b0a12 });
	const glassMat = new THREE.MeshBasicMaterial({ color: 0x1b1930, side: THREE.DoubleSide });
	const wheelMat = new THREE.MeshBasicMaterial({ color: 0x050508 });
	const headMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(2.8, 2.6, 2.15),
		toneMapped: false
	});
	const tailMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(2.6, 0.12, 0.18),
		toneMapped: false
	});

	return {
		bodyGeo,
		glassGeo,
		wheelGeo,
		headGeo,
		tailGeo,
		bodyMat,
		glassMat,
		wheelMat,
		headMat,
		tailMat,
		dispose() {
			bodyGeo.dispose();
			glassGeo.dispose();
			wheelGeo.dispose();
			headGeo.dispose();
			tailGeo.dispose();
			bodyMat.dispose();
			glassMat.dispose();
			wheelMat.dispose();
			headMat.dispose();
			tailMat.dispose();
		}
	};
}

export interface ParkedCarSpec {
	x: number;
	z: number;
	rotY: number;
	taillights?: boolean;
	underglow?: THREE.ColorRepresentation;
	tint?: THREE.ColorRepresentation;
}

/** Instanced fleet of parked retro sports coupes (4–5 draw calls total for any number of cars). */
export function buildParkedCars(
	parent: THREE.Object3D,
	assets: CarAssets,
	specs: ParkedCarSpec[],
	glow: THREE.Texture
) {
	if (specs.length === 0) return { dispose() {} };

	const bodies = new THREE.InstancedMesh(assets.bodyGeo, assets.bodyMat, specs.length);
	const glasses = new THREE.InstancedMesh(assets.glassGeo, assets.glassMat, specs.length);
	const wheels = new THREE.InstancedMesh(assets.wheelGeo, assets.wheelMat, specs.length);
	const litSpecs = specs.filter((s) => s.taillights);
	const tails =
		litSpecs.length > 0
			? new THREE.InstancedMesh(assets.tailGeo, assets.tailMat, litSpecs.length)
			: null;

	const glowSpecs = specs.filter((s) => s.underglow !== undefined);
	const ugGeo = glowSpecs.length > 0 ? new THREE.PlaneGeometry(2.7, 5.2).rotateX(-Math.PI / 2) : null;
	const ugMat =
		glowSpecs.length > 0
			? new THREE.MeshBasicMaterial({
					map: glow,
					transparent: true,
					opacity: 0.45,
					blending: THREE.AdditiveBlending,
					depthWrite: false,
					toneMapped: false
				})
			: null;
	const underglows =
		ugGeo && ugMat ? new THREE.InstancedMesh(ugGeo, ugMat, glowSpecs.length) : null;

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const v = new THREE.Vector3();
	const c = new THREE.Color();

	specs.forEach((s, i) => {
		q.setFromAxisAngle(UP, s.rotY);
		m.compose(v.set(s.x, 0, s.z), q, ONE);
		bodies.setMatrixAt(i, m);
		glasses.setMatrixAt(i, m);
		wheels.setMatrixAt(i, m);
		c.set(s.tint ?? 0x100e1c);
		bodies.setColorAt(i, c);
	});
	bodies.instanceMatrix.needsUpdate = true;
	glasses.instanceMatrix.needsUpdate = true;
	wheels.instanceMatrix.needsUpdate = true;
	if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;

	if (tails) {
		litSpecs.forEach((s, i) => {
			q.setFromAxisAngle(UP, s.rotY);
			m.compose(v.set(s.x, 0, s.z), q, ONE);
			tails.setMatrixAt(i, m);
		});
		tails.instanceMatrix.needsUpdate = true;
	}

	if (underglows) {
		glowSpecs.forEach((s, i) => {
			q.setFromAxisAngle(UP, s.rotY);
			m.compose(v.set(s.x, 0.03, s.z), q, ONE);
			underglows.setMatrixAt(i, m);
			underglows.setColorAt(i, c.set(s.underglow!));
		});
		underglows.instanceMatrix.needsUpdate = true;
		if (underglows.instanceColor) underglows.instanceColor.needsUpdate = true;
	}

	parent.add(bodies, glasses, wheels);
	if (tails) parent.add(tails);
	if (underglows) parent.add(underglows);

	return {
		dispose() {
			parent.remove(bodies, glasses, wheels);
			if (tails) parent.remove(tails);
			if (underglows) parent.remove(underglows);
			ugGeo?.dispose();
			ugMat?.dispose();
		}
	};
}

/** Dynamic oncoming highway cruiser with headlights, ground splash, crimson tailbar, and optional neon underglow. */
export function buildTrafficCar(
	assets: CarAssets,
	glow: THREE.Texture,
	underglowColor?: THREE.ColorRepresentation
) {
	const g = new THREE.Group();
	g.add(
		new THREE.Mesh(assets.bodyGeo, assets.bodyMat),
		new THREE.Mesh(assets.glassGeo, assets.glassMat),
		new THREE.Mesh(assets.wheelGeo, assets.wheelMat),
		new THREE.Mesh(assets.headGeo, assets.headMat),
		new THREE.Mesh(assets.tailGeo, assets.tailMat)
	);

	const spriteMat = new THREE.SpriteMaterial({
		map: glow,
		color: new THREE.Color(1.45, 1.38, 1.18),
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	for (const sx of [-0.64, 0.64]) {
		const sp = new THREE.Sprite(spriteMat);
		sp.position.set(sx, 0.56, 2.34);
		sp.scale.setScalar(1.2);
		g.add(sp);
	}

	const poolGeo = new THREE.PlaneGeometry(4.6, 10.5).rotateX(-Math.PI / 2);
	const poolMat = new THREE.MeshBasicMaterial({
		map: glow,
		color: new THREE.Color(0.55, 0.5, 0.42),
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	const pool = new THREE.Mesh(poolGeo, poolMat);
	pool.position.set(0, 0.04, 6.2);
	g.add(pool);

	let ugGeo: THREE.BufferGeometry | null = null;
	let ugMat: THREE.MeshBasicMaterial | null = null;
	if (underglowColor !== undefined) {
		ugGeo = new THREE.PlaneGeometry(2.8, 5.2).rotateX(-Math.PI / 2);
		ugMat = new THREE.MeshBasicMaterial({
			map: glow,
			color: new THREE.Color(underglowColor),
			transparent: true,
			opacity: 0.42,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		});
		const ug = new THREE.Mesh(ugGeo, ugMat);
		ug.position.set(0, 0.03, 0);
		g.add(ug);
	}

	return {
		group: g,
		dispose() {
			spriteMat.dispose();
			poolGeo.dispose();
			poolMat.dispose();
			ugGeo?.dispose();
			ugMat?.dispose();
		}
	};
}

/* ------------------------------------------- Art Deco "Last Call" dive bar */

function barWindowTexture() {
	const c = document.createElement('canvas');
	c.width = 256;
	c.height = 128;
	const g = c.getContext('2d')!;
	const bg = g.createLinearGradient(0, 0, 0, 128);
	bg.addColorStop(0, '#ff8e3c');
	bg.addColorStop(0.55, '#c44d28');
	bg.addColorStop(1, '#3a1426');
	g.fillStyle = bg;
	g.fillRect(0, 0, 256, 128);

	g.fillStyle = 'rgba(12, 6, 18, 0.42)';
	for (let y = 8; y < 74; y += 9) {
		g.fillRect(0, y, 256, 3);
	}
	g.fillStyle = 'rgba(18, 8, 24, 0.65)';
	for (let x = 22; x < 235; x += 26) {
		const h = 24 + ((x * 13) % 18);
		g.fillRect(x, 128 - h, 10, h);
		g.fillRect(x + 3, 128 - h - 10, 4, 10);
	}
	g.strokeStyle = '#09070f';
	g.lineWidth = 8;
	g.strokeRect(4, 4, 248, 120);
	g.beginPath();
	g.moveTo(128, 0);
	g.lineTo(128, 128);
	g.stroke();

	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function glassBlockTexture() {
	const c = document.createElement('canvas');
	c.width = 128;
	c.height = 256;
	const g = c.getContext('2d')!;
	const bg = g.createLinearGradient(0, 0, 0, 256);
	bg.addColorStop(0, '#36f0ff');
	bg.addColorStop(0.5, '#ff3d9a');
	bg.addColorStop(1, '#581845');
	g.fillStyle = bg;
	g.fillRect(0, 0, 128, 256);
	g.strokeStyle = 'rgba(8, 6, 16, 0.72)';
	g.lineWidth = 5;
	for (let x = 0; x <= 128; x += 32) {
		g.beginPath();
		g.moveTo(x, 0);
		g.lineTo(x, 256);
		g.stroke();
	}
	for (let y = 0; y <= 256; y += 32) {
		g.beginPath();
		g.moveTo(0, y);
		g.lineTo(128, y);
		g.stroke();
	}
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

/** Iconic Art Deco Miami/Vice City dive bar at the start of the drive. */
export function buildLastCallBar(
	scene: THREE.Scene,
	carAssets: CarAssets,
	glow: THREE.Texture
) {
	const bar = new THREE.Group();
	const parts: NeonPart[] = [];
	const disposables: { dispose(): void }[] = [];

	const wallMat = new THREE.MeshBasicMaterial({ color: 0x0b0912 });
	const trimMat = new THREE.MeshBasicMaterial({ color: 0x151120 });
	disposables.push(wallMat, trimMat);

	const mainMass = mergeClean([
		new THREE.BoxGeometry(9.2, 5.8, 23.5).translate(16.5, 2.9, 18.0),
		new THREE.BoxGeometry(9.4, 1.4, 11.0).translate(16.5, 6.4, 18.0),
		new THREE.BoxGeometry(9.5, 0.85, 5.6).translate(16.5, 7.45, 18.0),
		new THREE.BoxGeometry(3.2, 0.22, 26.5).translate(10.6, 0.11, 18.0),
		new THREE.BoxGeometry(2.2, 1.0, 2.6).translate(16.0, 6.3, 10.5)
	]);
	bar.add(new THREE.Mesh(mainMass, wallMat));
	disposables.push(mainMass);

	const trimGeo = mergeClean([
		new THREE.BoxGeometry(0.42, 6.2, 0.45).translate(11.9, 3.1, 7.6),
		new THREE.BoxGeometry(0.42, 6.6, 0.45).translate(11.9, 3.3, 14.3),
		new THREE.BoxGeometry(0.42, 6.6, 0.45).translate(11.9, 3.3, 21.8),
		new THREE.BoxGeometry(0.42, 6.2, 0.45).translate(11.9, 3.1, 28.6),
		new THREE.BoxGeometry(2.4, 0.32, 4.6).translate(10.9, 3.25, 20.3),
		new THREE.BoxGeometry(0.65, 0.28, 23.8).translate(11.8, 5.75, 18.0)
	]);
	bar.add(new THREE.Mesh(trimGeo, trimMat));
	disposables.push(trimGeo);

	const winTex = barWindowTexture();
	const windowMat = new THREE.MeshBasicMaterial({
		map: winTex,
		color: new THREE.Color(1.2, 1.05, 0.95),
		toneMapped: false
	});
	disposables.push(winTex, windowMat);
	const winGeo = new THREE.PlaneGeometry(3.0, 1.75);
	disposables.push(winGeo);
	for (const wz of [11.0, 16.2, 25.0]) {
		const win = new THREE.Mesh(winGeo, windowMat);
		win.position.set(11.86, 2.35, wz);
		win.rotation.y = -Math.PI / 2;
		bar.add(win);
	}

	const gbTex = glassBlockTexture();
	const gbMat = new THREE.MeshBasicMaterial({
		map: gbTex,
		color: new THREE.Color(1.05, 0.95, 1.1),
		toneMapped: false
	});
	disposables.push(gbTex, gbMat);
	const gbGeo = new THREE.PlaneGeometry(1.15, 4.8);
	disposables.push(gbGeo);
	const gbCol = new THREE.Mesh(gbGeo, gbMat);
	gbCol.position.set(11.85, 2.75, 8.6);
	gbCol.rotation.y = -Math.PI / 2;
	bar.add(gbCol);

	const doorMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(0.95, 0.28, 0.42),
		toneMapped: false
	});
	const soffitMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(1.8, 1.1, 0.55),
		toneMapped: false
	});
	disposables.push(doorMat, soffitMat);
	const door = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.7), doorMat);
	door.position.set(11.86, 1.45, 20.3);
	door.rotation.y = -Math.PI / 2;
	const soffit = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 4.1).rotateX(Math.PI / 2), soffitMat);
	soffit.position.set(10.9, 3.07, 20.3);
	bar.add(door, soffit);

	const stripeCyan = neonMat(0x22e4ff);
	const stripePink = neonMat(0xff2e88);
	const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 23.6), stripeCyan);
	stripeTop.position.set(11.46, 5.75, 18.0);
	const stripeMid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 23.6), stripePink);
	stripeMid.position.set(11.46, 5.42, 18.0);
	const stripeCanopy = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 4.66), stripePink);
	stripeCanopy.position.set(9.68, 3.25, 20.3);
	bar.add(stripeTop, stripeMid, stripeCanopy);
	parts.push(
		{ mat: stripeCyan, base: new THREE.Color(0x22e4ff), gain: 1.9 },
		{ mat: stripePink, base: new THREE.Color(0xff2e88), gain: 2.0 }
	);

	const lastCall = neonText('Last Call', 0xff2e88, {
		font: FONTS.neon,
		size: 150,
		scale: 0.0125,
		maxW: 9.2
	});
	lastCall.mesh.position.set(11.5, 7.15, 18.0);
	lastCall.mesh.rotation.y = -Math.PI / 2;
	bar.add(lastCall.mesh);
	parts.push({ mat: lastCall.mat, base: new THREE.Color(0xff2e88), gain: 2.5 });

	const open = neonText('OPEN', 0xff3b3b, {
		font: FONTS.display,
		size: 90,
		scale: 0.006,
		maxW: 3,
		tracking: 8
	});
	open.mesh.position.set(11.82, 3.55, 25.0);
	open.mesh.rotation.y = -Math.PI / 2;
	bar.add(open.mesh);
	parts.push({ mat: open.mat, base: new THREE.Color(0xff3b3b), gain: 2.2, glitch: true });

	const barGlassMat = neonMat(0x22e4ff);
	const barGlass = neonStrokes(GLASSES.martini, barGlassMat, 0.075);
	barGlass.position.set(11.4, 4.85, 11.4);
	barGlass.rotation.y = -Math.PI / 2;
	barGlass.scale.setScalar(0.95);
	bar.add(barGlass);
	parts.push({ mat: barGlassMat, base: new THREE.Color(0x22e4ff), gain: 2.4 });

	const parked = buildParkedCars(
		bar,
		carAssets,
		[
			{ x: 7.5, z: 10.2, rotY: 0.42, taillights: true, underglow: 0x22e4ff, tint: 0x161228 },
			{ x: 7.7, z: 24.8, rotY: 0.35, taillights: false, underglow: 0xff2e88, tint: 0x1e1120 }
		],
		glow
	);
	disposables.push(parked);

	scene.add(bar);

	return {
		group: bar,
		parts,
		dispose() {
			scene.remove(bar);
			for (const d of disposables) d.dispose();
		}
	};
}

/* --------------------------------------- 3D Neon Vice City distant skyline */

const skyscraperShader = {
	uniforms: {
		uDawn: { value: 0 },
		uFogColor: { value: new THREE.Color() },
		uFogDensity: { value: 0.0055 }
	},
	vertexShader: /* glsl */ `
		attribute vec3 aTowerMeta; // x = width, y = height, z = seed
		varying vec3 vLocal;
		varying vec3 vNormalW;
		varying vec3 vWorld;
		varying vec3 vMeta;
		varying vec3 vAccent;
		void main() {
			vLocal = position + 0.5;
			vMeta = aTowerMeta;
			#ifdef USE_INSTANCING_COLOR
				vAccent = instanceColor;
			#else
				vAccent = vec3(1.0, 0.2, 0.6);
			#endif
			vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
			vWorld = w.xyz;
			mat3 mRot = mat3(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz);
			mat3 iRot = mat3(instanceMatrix[0].xyz, instanceMatrix[1].xyz, instanceMatrix[2].xyz);
			vNormalW = normalize(mRot * iRot * normal);
			gl_Position = projectionMatrix * viewMatrix * w;
		}
	`,
	fragmentShader: /* glsl */ `
		uniform float uDawn, uFogDensity;
		uniform vec3 uFogColor;
		varying vec3 vLocal;
		varying vec3 vNormalW;
		varying vec3 vWorld;
		varying vec3 vMeta;
		varying vec3 vAccent;

		float h21(vec2 p) {
			p = fract(p * vec2(127.1, 311.7));
			p += dot(p, p + 34.5);
			return fract(p.x * p.y);
		}

		void main() {
			float night = 1.0 - smoothstep(0.0, 0.85, uDawn);
			vec3 darkBody = mix(vec3(0.015, 0.013, 0.028), vec3(0.14, 0.08, 0.14), uDawn);

			float isWall = 1.0 - step(0.85, abs(vNormalW.y));
			float uFace = abs(vNormalW.x) > 0.5 ? vLocal.z : vLocal.x;
			vec2 grid = vec2(uFace * max(4.0, floor(vMeta.x * 0.45)), vLocal.y * max(8.0, floor(vMeta.y * 0.36)));
			vec2 cell = floor(grid);
			vec2 f = fract(grid);
			float pane = step(0.22, f.x) * step(f.x, 0.78) * step(0.28, f.y) * step(f.y, 0.76);
			float floorOn = step(0.32, h21(vec2(cell.y, vMeta.z * 17.0)));
			float roomOn = step(0.56, h21(cell + vMeta.z * 31.0));
			float winMask = pane * floorOn * roomOn * isWall * step(0.08, vLocal.y) * step(vLocal.y, 0.94);

			vec3 warmWin = mix(vec3(1.0, 0.72, 0.42), vec3(0.45, 0.92, 1.0), step(0.68, h21(cell + 9.3)));
			vec3 col = darkBody + warmWin * winMask * 0.72 * night;

			float crown = smoothstep(0.955, 0.972, vLocal.y) * smoothstep(0.998, 0.982, vLocal.y) * isWall;
			float edgeBar = (step(0.93, uFace) + step(uFace, 0.07)) * step(0.25, vLocal.y) * step(0.65, fract(vMeta.z * 7.3)) * isWall;
			col += vAccent * (crown * 2.1 + edgeBar * 0.45) * (0.25 + 0.75 * night);

			float dist = length(vWorld - cameraPosition);
			float fog = 1.0 - exp(-pow(uFogDensity * 0.42 * dist, 2.0));
			col = mix(col, uFogColor, clamp(fog, 0.0, 0.88));
			gl_FragColor = vec4(col, 1.0);
		}
	`
};

/** 3D instanced neon downtown skyscraper clusters flanking the highway horizon & finish. */
export function buildCitySkyline(
	scene: THREE.Scene,
	opts: { startZ: number; endZ: number; high: boolean }
) {
	const rand = prng(8086);
	const count = opts.high ? 58 : 36;

	const towerGeo = new THREE.BoxGeometry(1, 1, 1);
	const metaArr = new Float32Array(count * 3);
	const towerMat = new THREE.ShaderMaterial({
		...skyscraperShader,
		uniforms: THREE.UniformsUtils.clone(skyscraperShader.uniforms),
		toneMapped: false
	});
	const towers = new THREE.InstancedMesh(towerGeo, towerMat, count);
	towers.frustumCulled = false;

	const beaconGeo = new THREE.BoxGeometry(1.4, 1.4, 1.4);
	const beaconMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(2.8, 0.16, 0.16),
		toneMapped: false
	});
	const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, count);
	beacons.frustumCulled = false;

	const NEONS = [
		new THREE.Color(1.0, 0.2, 0.56),
		new THREE.Color(0.14, 0.9, 1.0),
		new THREE.Color(0.66, 0.34, 1.0),
		new THREE.Color(1.0, 0.68, 0.22)
	];

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const pos = new THREE.Vector3();
	const sc = new THREE.Vector3();

	let beaconCount = 0;
	for (let i = 0; i < count; i++) {
		const isDowntown = i >= count * 0.65;
		let x: number;
		let z: number;
		if (isDowntown) {
			const spread = (rand() - 0.5) * 420;
			z = opts.endZ - 140 - rand() * 340;
			const base = along(opts.endZ, 0);
			x = base.x + spread;
		} else {
			const side = i % 2 === 0 ? -1 : 1;
			z = opts.startZ - 180 - rand() * (opts.startZ - opts.endZ + 120);
			const c = along(z, side * (125 + rand() * 140));
			x = c.x;
		}

		const w = 14 + rand() * 20;
		const d = 14 + rand() * 20;
		const h = isDowntown ? 55 + rand() * 115 : 32 + rand() * 72;
		const rot = (rand() - 0.5) * 0.6;
		q.setFromAxisAngle(UP, rot);
		m.compose(pos.set(x, h * 0.5 - 2, z), q, sc.set(w, h, d));
		towers.setMatrixAt(i, m);
		towers.setColorAt(i, NEONS[Math.floor(rand() * NEONS.length)]);
		metaArr[i * 3] = w;
		metaArr[i * 3 + 1] = h;
		metaArr[i * 3 + 2] = rand();

		if (h > 68) {
			m.compose(pos.set(x, h - 0.6, z), q.identity(), ONE);
			beacons.setMatrixAt(beaconCount++, m);
		}
	}
	towerGeo.setAttribute('aTowerMeta', new THREE.InstancedBufferAttribute(metaArr, 3));
	towers.instanceMatrix.needsUpdate = true;
	if (towers.instanceColor) towers.instanceColor.needsUpdate = true;
	beacons.count = beaconCount;
	beacons.instanceMatrix.needsUpdate = true;

	scene.add(towers, beacons);

	return {
		update(t: number, dawn: number, fog: THREE.Color, density: number) {
			towerMat.uniforms.uDawn.value = dawn;
			towerMat.uniforms.uFogColor.value.copy(fog);
			towerMat.uniforms.uFogDensity.value = density;
			const blink = 0.25 + 0.75 * (Math.sin(t * 2.8) > 0.2 ? 1 : 0);
			beaconMat.color.setRGB(2.8, 0.16, 0.16).multiplyScalar(blink * (1 - dawn * 0.85));
		},
		dispose() {
			scene.remove(towers, beacons);
			towerGeo.dispose();
			towerMat.dispose();
			beaconGeo.dispose();
			beaconMat.dispose();
		}
	};
}

/* ---------------------------------- roadside neon gas canopies & motels */

export function buildRoadsideVignettes(
	scene: THREE.Scene,
	opts: {
		startZ: number;
		endZ: number;
		tunnel: [number, number];
		overpassZ: number;
		avoid: { x: number; z: number; r: number }[];
		glow: THREE.Texture;
	}
) {
	const [t0, t1] = opts.tunnel;
	const inTunnel = (z: number, pad: number) => z < t0 + pad && z > t1 - pad;
	const clear = (x: number, z: number, pad: number) =>
		!opts.avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r + pad);

	const rand = prng(4096);
	const placements: { x: number; z: number; heading: number; side: number; color: THREE.Color }[] =
		[];
	const PALETTE = [
		new THREE.Color(0x22e4ff),
		new THREE.Color(0xff2e88),
		new THREE.Color(0xffb13b),
		new THREE.Color(0xa95cff)
	];

	for (let z = opts.startZ - 260; z > opts.endZ + 180; z -= 290) {
		if (inTunnel(z, 55) || Math.abs(z - opts.overpassZ) < 48) continue;
		const side = placements.length % 2 === 0 ? -1 : 1;
		const p = along(z, side * 24);
		if (!clear(p.x, p.z, 14)) continue;
		placements.push({
			x: p.x,
			z: p.z,
			heading: p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
			side,
			color: PALETTE[placements.length % PALETTE.length]
		});
		void rand();
	}

	if (placements.length === 0) {
		return {
			update() {},
			dispose() {}
		};
	}

	const structGeo = mergeClean([
		new THREE.BoxGeometry(11.5, 0.72, 6.2).translate(0, 4.6, 0),
		new THREE.BoxGeometry(0.32, 4.6, 0.32).translate(-4.4, 2.3, -2.0),
		new THREE.BoxGeometry(0.32, 4.6, 0.32).translate(4.4, 2.3, -2.0),
		new THREE.BoxGeometry(0.32, 4.6, 0.32).translate(-4.4, 2.3, 2.0),
		new THREE.BoxGeometry(0.32, 4.6, 0.32).translate(4.4, 2.3, 2.0),
		new THREE.BoxGeometry(1.4, 1.35, 0.75).translate(-2.2, 0.68, 0),
		new THREE.BoxGeometry(1.4, 1.35, 0.75).translate(2.2, 0.68, 0),
		new THREE.BoxGeometry(12.8, 3.8, 5.2).translate(0, 1.9, -6.2)
	]);

	const fasciaGeo = mergeClean([
		new THREE.BoxGeometry(11.66, 0.16, 0.1).translate(0, 4.62, 3.12),
		new THREE.BoxGeometry(11.66, 0.16, 0.1).translate(0, 4.62, -3.12),
		new THREE.BoxGeometry(0.1, 0.16, 6.32).translate(-5.8, 4.62, 0),
		new THREE.BoxGeometry(0.1, 0.16, 6.32).translate(5.8, 4.62, 0),
		new THREE.PlaneGeometry(8.8, 1.35).translate(0, 1.85, -3.56)
	]);

	const soffitGeo = mergeClean([
		new THREE.PlaneGeometry(3.2, 1.1).rotateX(Math.PI / 2).translate(-2.4, 4.22, 0),
		new THREE.PlaneGeometry(3.2, 1.1).rotateX(Math.PI / 2).translate(2.4, 4.22, 0)
	]);

	const poolGeo = new THREE.PlaneGeometry(20, 16).rotateX(-Math.PI / 2);

	const structMat = new THREE.MeshBasicMaterial({ color: 0x09080f });
	const fasciaMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
	const soffitMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(2.2, 1.95, 1.55),
		toneMapped: false
	});
	const poolMat = new THREE.MeshBasicMaterial({
		map: opts.glow,
		transparent: true,
		opacity: 0.42,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});

	const structs = new THREE.InstancedMesh(structGeo, structMat, placements.length);
	const fascias = new THREE.InstancedMesh(fasciaGeo, fasciaMat, placements.length);
	const soffits = new THREE.InstancedMesh(soffitGeo, soffitMat, placements.length);
	const pools = new THREE.InstancedMesh(poolGeo, poolMat, placements.length);
	structs.frustumCulled = fascias.frustumCulled = soffits.frustumCulled = pools.frustumCulled = false;

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const v = new THREE.Vector3();
	const c = new THREE.Color();

	placements.forEach((pl, i) => {
		q.setFromAxisAngle(UP, pl.heading);
		m.compose(v.set(pl.x, -0.35, pl.z), q, ONE);
		structs.setMatrixAt(i, m);
		fascias.setMatrixAt(i, m);
		soffits.setMatrixAt(i, m);
		fascias.setColorAt(i, c.copy(pl.color).multiplyScalar(1.85));

		m.compose(v.set(pl.x, -0.28, pl.z), q, ONE);
		pools.setMatrixAt(i, m);
		pools.setColorAt(i, c.copy(pl.color).multiplyScalar(0.75));
	});
	structs.instanceMatrix.needsUpdate = true;
	fascias.instanceMatrix.needsUpdate = true;
	soffits.instanceMatrix.needsUpdate = true;
	pools.instanceMatrix.needsUpdate = true;
	if (fascias.instanceColor) fascias.instanceColor.needsUpdate = true;
	if (pools.instanceColor) pools.instanceColor.needsUpdate = true;

	scene.add(structs, fascias, soffits, pools);

	return {
		update(dawn: number) {
			const k = 1 - dawn * 0.72;
			poolMat.opacity = 0.42 * k;
			soffitMat.color.setRGB(2.2, 1.95, 1.55).multiplyScalar(0.35 + 0.65 * k);
		},
		dispose() {
			scene.remove(structs, fascias, soffits, pools);
			structGeo.dispose();
			fasciaGeo.dispose();
			soffitGeo.dispose();
			poolGeo.dispose();
			structMat.dispose();
			fasciaMat.dispose();
			soffitMat.dispose();
			poolMat.dispose();
		}
	};
}

/* --------------------------------------- curved cobra-head streetlight geo */

export function createCobraLampGeometry(): THREE.BufferGeometry {
	const base = new THREE.CylinderGeometry(0.18, 0.24, 0.7, 6).translate(0, 0.35, 0);
	const shaft = new THREE.CylinderGeometry(0.08, 0.14, 7.6, 6).translate(0, 4.1, 0);
	const armCurve = new THREE.CatmullRomCurve3([
		new THREE.Vector3(0, 7.5, 0),
		new THREE.Vector3(-0.7, 8.15, 0),
		new THREE.Vector3(-1.7, 8.22, 0),
		new THREE.Vector3(-2.45, 7.98, 0)
	]);
	const arm = new THREE.TubeGeometry(armCurve, 8, 0.055, 5, false);
	const hood = new THREE.BoxGeometry(0.95, 0.16, 0.38).translate(-2.45, 7.95, 0);
	return mergeClean([base, shaft, arm, hood]);
}

export { glowTexture };
