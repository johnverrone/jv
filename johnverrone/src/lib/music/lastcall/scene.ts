import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Track } from '../2026';
import { GLASSES, type Stroke } from './glasses';
import { makeRoadShader, skyShader, rainShader, gradeShader } from './shaders';
import { START_Z, along, curveGLSL, frameAt, setEnding, turnRate } from './curve';
import { TUNNEL_SPACING, buildWorld } from './world';
import { FONTS, glowTexture, mileMarkerTexture, textTexture } from './textures';

export interface DriveFrame {
	/** Scroll progress 0..1 after smoothing. */
	progress: number;
	/** Index into the countdown-ordered tracks of the sign we're at, or -1. */
	focusIndex: number;
	/** 0..1, how centered we are on that sign. */
	focus: number;
	mph: number;
	dawn: number;
	/** 0..1 through the intro segment (parked → first sign). */
	intro: number;
}

export interface DriveOptions {
	/** Tracks in the order they appear on the road (countdown: last rank first). */
	tracks: Track[];
	quality: 'high' | 'low';
	onFrame: (f: DriveFrame) => void;
}

export interface Drive {
	setProgress(p: number): void;
	setPointer(x: number, y: number): void;
	resize(): void;
	dispose(): void;
}

/* ------------------------------------------------------------- layout */

const LANE_X = 1.9;
const EYE = 1.25;
const FIRST_SIGN_Z = -70;
const SPACING = 100;
/** The tunnel sits between these two signs, the overpass after another. */
const TUNNEL_AFTER = 5;
const OVERPASS_AFTER = 2;
const signZ = (i: number) => FIRST_SIGN_Z - i * SPACING;
const DWELL = 21;
const FINALE_DWELL = 38;
const LAMP_SPACING = 36;
const LAMP_START = START_Z + 30;

const NIGHT_FOG = new THREE.Color(0.045, 0.03, 0.06);
const DAWN_FOG = new THREE.Color(0.4, 0.25, 0.29);

const smoothstep = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (n: number) => {
	const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
	return s - Math.floor(s);
};

/* -------------------------------------------------------------- neon */

interface NeonPart {
	mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
	base: THREE.Color;
	gain: number;
	/** Parts that misbehave like a dying tube. */
	glitch?: boolean;
}

function neonMat(color: THREE.ColorRepresentation, map?: THREE.Texture) {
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

function strokeGeometry(s: Stroke, radius: number) {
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

function neonStrokes(strokes: Stroke[], mat: THREE.Material, radius = 0.05) {
	const g = new THREE.Group();
	for (const s of strokes) g.add(new THREE.Mesh(strokeGeometry(s, radius), mat));
	return g;
}

function neonText(
	text: string,
	color: THREE.ColorRepresentation,
	opts: {
		font: string;
		size: number;
		maxWidth?: number;
		scale: number;
		maxW: number;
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
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
	return { mesh, mat, w, h };
}

/* -------------------------------------------------------------- signs */

interface Sign {
	group: THREE.Group;
	z: number;
	side: number;
	parts: NeonPart[];
	board: THREE.MeshBasicMaterial;
	boardBase: THREE.Color;
	marker: { mat: THREE.MeshBasicMaterial; z: number };
	markerObj: THREE.Group;
	onAt: number | null;
	power: number;
	seed: number;
}

const DARK = new THREE.MeshBasicMaterial({ color: 0x060609 });

function buildSign(track: Track, index: number, finale: boolean): Sign {
	const side = finale ? 0 : index % 2 === 0 ? 1 : -1;
	const z = signZ(index);
	const group = new THREE.Group();
	const parts: NeonPart[] = [];
	const accent = new THREE.Color(track.accent);
	const glassColor = new THREE.Color(track.drink.color ?? track.accent);

	const W = finale ? 13 : 10;
	const H = finale ? 5.2 : 4.6;
	const lift = finale ? 6.2 : 2.9;
	const boardY = lift + H / 2;

	const boardBase = new THREE.Color(0x07070c);
	const board = new THREE.MeshBasicMaterial({ color: boardBase.clone() });
	const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.3), board);
	boardMesh.position.y = boardY;
	group.add(boardMesh);

	const poleX = finale ? W / 2 + 1.5 : W / 2 - 1.4;
	const poleGeo = new THREE.CylinderGeometry(0.12, 0.14, finale ? lift + H : lift, 8);
	for (const s of [-1, 1]) {
		const pole = new THREE.Mesh(poleGeo, DARK);
		pole.position.set(s * poleX, (finale ? lift + H : lift) / 2, -0.2);
		group.add(pole);
	}
	if (finale) {
		const beam = new THREE.Mesh(new THREE.BoxGeometry(W + 3.4, 0.35, 0.35), DARK);
		beam.position.set(0, lift + H + 0.1, -0.2);
		group.add(beam);
	}

	// frame tube
	const frameMat = neonMat(accent);
	const inset = 0.3;
	const fw = W / 2 - inset;
	const fh = H / 2 - inset;
	const frame = neonStrokes(
		[
			{
				pts: [
					[-fw, -fh],
					[fw, -fh],
					[fw, fh],
					[-fw, fh]
				],
				closed: true
			}
		],
		frameMat,
		0.035
	);
	frame.position.set(0, boardY, 0.2);
	group.add(frame);
	parts.push({ mat: frameMat, base: accent.clone(), gain: 0.9 });

	// glass
	const glassMat = neonMat(glassColor);
	const glass = neonStrokes(GLASSES[track.drink.glass], glassMat, 0.06);
	const gs = finale ? 1.15 : 1;
	glass.scale.setScalar(gs);
	glass.position.set(-W / 2 + (finale ? 2.4 : 2.0), lift + 0.5, 0.25);
	group.add(glass);
	parts.push({ mat: glassMat, base: glassColor.clone(), gain: 2.0 });

	// title + drink line
	const textX = finale ? 1.4 : 1.25;
	const textW = W - (finale ? 5.6 : 4.6);
	const title = neonText(track.title, accent, {
		font: FONTS.neon,
		size: 150,
		maxWidth: 1050,
		scale: finale ? 0.0085 : 0.0072,
		maxW: textW
	});
	title.mesh.position.set(textX, boardY + 0.55, 0.22);
	group.add(title.mesh);
	parts.push({ mat: title.mat, base: accent.clone(), gain: 1.7, glitch: index === 3 });

	const drink = neonText(track.drink.name.toUpperCase(), glassColor, {
		font: FONTS.display,
		size: 80,
		scale: 0.0056,
		maxW: textW,
		tracking: 6
	});
	drink.mesh.position.set(textX, lift + 0.75, 0.22);
	group.add(drink.mesh);
	parts.push({ mat: drink.mat, base: glassColor.clone(), gain: 1.1 });

	const at = along(z, finale ? 0 : side * 11);
	group.position.set(at.x, 0, at.z);
	group.rotation.y = at.heading + (finale ? 0 : -side * 0.42);

	// mile marker on the shoulder before the sign
	const mmat = new THREE.MeshBasicMaterial({
		map: mileMarkerTexture(track.rank),
		color: 0x333333,
		toneMapped: false
	});
	const marker = new THREE.Group();
	const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 1.1), mmat);
	plate.position.y = 1.35;
	const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), DARK);
	post.position.y = 0.5;
	marker.add(plate, post);
	const mside = side === 0 ? 1 : side;
	const mz = z + (finale ? FINALE_DWELL : DWELL) + 14;
	const mat = along(mz, mside * 4.9);
	marker.position.set(mat.x, 0, mat.z);
	marker.rotation.y = mat.heading - mside * 0.25;

	return {
		group,
		z,
		side,
		parts,
		board,
		boardBase,
		marker: { mat: mmat, z: mz },
		// added to the scene separately so it isn't rotated with the sign
		markerObj: marker,
		onAt: null,
		power: 0,
		seed: index * 7.13 + 1
	};
}

/* ------------------------------------------------------------- world */

export async function createDrive(canvas: HTMLCanvasElement, opts: DriveOptions): Promise<Drive> {
	await Promise.all([
		document.fonts.load(`150px "${FONTS.neon}"`),
		document.fonts.load(`80px "${FONTS.display}"`)
	]).catch(() => {});

	const high = opts.quality === 'high';
	const N = opts.tracks.length;
	// the road straightens out for the sunrise; must be set before anything is placed
	const END_Z = signZ(N - 1) - 160;
	setEnding(END_Z);
	const TUNNEL: [number, number] = [signZ(TUNNEL_AFTER) - 8, signZ(TUNNEL_AFTER + 1) + 32];
	const OVERPASS_Z = signZ(OVERPASS_AFTER) - 45;

	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: false,
		powerPreference: 'high-performance'
	});
	const dpr = Math.min(window.devicePixelRatio || 1, high ? 2 : 1.5);
	renderer.setPixelRatio(dpr);
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;

	const scene = new THREE.Scene();
	scene.fog = new THREE.FogExp2(NIGHT_FOG.clone(), 0.0095);
	const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1400);
	camera.rotation.order = 'YXZ';

	const glow = glowTexture();

	/* sky */
	const skyMat = new THREE.ShaderMaterial({
		...skyShader,
		uniforms: THREE.UniformsUtils.clone(skyShader.uniforms),
		side: THREE.BackSide,
		depthWrite: false,
		fog: false
	});
	skyMat.uniforms.uFogColor.value = new THREE.Color();
	const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
	sky.renderOrder = -1;
	scene.add(sky);

	/* signs (countdown order, last one is #1 and gets the overhead gantry) */
	const signs = opts.tracks.map((t, i) => buildSign(t, i, i === N - 1));
	for (const s of signs) {
		scene.add(s.group);
		scene.add(s.markerObj);
	}

	/* camera keyframes: parked, then dwell before each sign, then sunrise */
	const stops: number[] = [START_Z];
	signs.forEach((s, i) => stops.push(s.z + (i === N - 1 ? FINALE_DWELL : DWELL)));
	stops.push(END_Z);

	const world = buildWorld(scene, {
		startZ: START_Z,
		endZ: END_Z,
		tunnel: TUNNEL,
		overpassZ: OVERPASS_Z,
		high
	});

	/* road: one big reflective plane, shaded procedurally */
	const roadLen = START_Z + 200 - (END_Z - 900);
	const reflScale = high ? 0.5 : 0.3;
	const road = new Reflector(new THREE.PlaneGeometry(260, roadLen), {
		textureWidth: 512,
		textureHeight: 512,
		clipBias: 0.003,
		shader: makeRoadShader(curveGLSL()),
		multisample: 0
	});
	road.rotation.x = -Math.PI / 2;
	road.position.z = (START_Z + 200 + (END_Z - 900)) / 2;
	const roadU = (road.material as THREE.ShaderMaterial).uniforms;
	roadU.uCam.value = new THREE.Vector3();
	roadU.uCamF.value = new THREE.Vector3(0, 0, -1);
	roadU.uTunnel.value = new THREE.Vector2(TUNNEL[0], TUNNEL[1]);
	roadU.uTunnelSpacing.value = TUNNEL_SPACING;
	roadU.uFogColor.value = new THREE.Color();
	roadU.uLampStart.value = LAMP_START;
	roadU.uLampSpacing.value = LAMP_SPACING;
	scene.add(road);

	/* streetlights */
	const lampCount = Math.ceil((LAMP_START - (END_Z - 400)) / LAMP_SPACING);
	const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 8, 6);
	poleGeo.translate(0, 4, 0);
	const armGeo = new THREE.BoxGeometry(2.6, 0.12, 0.12);
	const headGeo = new THREE.BoxGeometry(0.9, 0.12, 0.35);
	const poles = new THREE.InstancedMesh(poleGeo, DARK, lampCount);
	const arms = new THREE.InstancedMesh(armGeo, DARK, lampCount);
	const headMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(4, 2.2, 0.9),
		toneMapped: false
	});
	const heads = new THREE.InstancedMesh(headGeo, headMat, lampCount);
	const haloMat = new THREE.SpriteMaterial({
		map: glow,
		color: new THREE.Color(1.6, 0.75, 0.3),
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	const m4 = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const UP = new THREE.Vector3(0, 1, 0);
	const ONE = new THREE.Vector3(1, 1, 1);
	const at = (z: number, lat: number, y: number) => {
		const a = along(z, lat);
		q.setFromAxisAngle(UP, a.heading);
		return m4.compose(new THREE.Vector3(a.x, y, a.z), q, ONE);
	};
	let placed = 0;
	for (let j = 0; j < lampCount; j++) {
		const side = j % 2 === 0 ? 1 : -1;
		const z = LAMP_START - j * LAMP_SPACING;
		// the tunnel has its own lights
		if (z < TUNNEL[0] + 8 && z > TUNNEL[1] - 8) continue;
		poles.setMatrixAt(placed, at(z, side * 6.4, 0));
		arms.setMatrixAt(placed, at(z, side * 5.2, 7.9));
		heads.setMatrixAt(placed, at(z, side * 4.0, 7.8));
		placed++;
		const halo = new THREE.Sprite(haloMat);
		const h = along(z, side * 4.0);
		halo.position.set(h.x, 7.5, h.z);
		halo.scale.setScalar(5);
		scene.add(halo);
	}
	poles.count = arms.count = heads.count = placed;
	scene.add(poles, arms, heads);

	/* the bar we're leaving */
	const bar = new THREE.Group();
	const barParts: NeonPart[] = [];
	const facade = new THREE.Mesh(
		new THREE.BoxGeometry(8, 6, 22),
		new THREE.MeshBasicMaterial({ color: 0x0a090d })
	);
	facade.position.set(16, 3, 18);
	bar.add(facade);
	const windowMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(1.3, 0.55, 0.2),
		toneMapped: false
	});
	for (const wz of [12, 16.5, 24]) {
		const win = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), windowMat);
		win.position.set(11.95, 2.2, wz);
		win.rotation.y = -Math.PI / 2;
		bar.add(win);
	}
	const door = new THREE.Mesh(
		new THREE.PlaneGeometry(1.4, 2.6),
		new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.2, 0.25), toneMapped: false })
	);
	door.position.set(11.95, 1.3, 20.3);
	door.rotation.y = -Math.PI / 2;
	bar.add(door);
	const lastCall = neonText('Last Call', 0xff2e88, {
		font: FONTS.neon,
		size: 150,
		scale: 0.012,
		maxW: 9
	});
	lastCall.mesh.position.set(11.6, 6.6, 18);
	lastCall.mesh.rotation.y = -Math.PI / 2;
	bar.add(lastCall.mesh);
	barParts.push({ mat: lastCall.mat, base: new THREE.Color(0xff2e88), gain: 2.6 });
	const open = neonText('OPEN', 0xff3b3b, {
		font: FONTS.display,
		size: 90,
		scale: 0.006,
		maxW: 3,
		tracking: 8
	});
	open.mesh.position.set(11.9, 3.4, 24);
	open.mesh.rotation.y = -Math.PI / 2;
	bar.add(open.mesh);
	barParts.push({ mat: open.mat, base: new THREE.Color(0xff3b3b), gain: 2.2, glitch: true });
	const barGlassMat = neonMat(0x22e4ff);
	const barGlass = neonStrokes(GLASSES.martini, barGlassMat, 0.07);
	barGlass.position.set(11.6, 5.0, 11.5);
	barGlass.rotation.y = -Math.PI / 2;
	barGlass.scale.setScalar(0.9);
	bar.add(barGlass);
	barParts.push({ mat: barGlassMat, base: new THREE.Color(0x22e4ff), gain: 2.4 });
	scene.add(bar);

	/* oncoming traffic */
	const cars = Array.from({ length: 3 }, (_, i) => {
		const g = new THREE.Group();
		const mat = new THREE.SpriteMaterial({
			map: glow,
			color: new THREE.Color(1.6, 1.5, 1.3),
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		});
		for (const s of [-0.7, 0.7]) {
			const sp = new THREE.Sprite(mat);
			sp.position.set(s, 0.7, 0);
			sp.scale.setScalar(1.5);
			g.add(sp);
		}
		const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.1, 4.4), DARK);
		body.position.set(0, 0.75, -2.3);
		g.add(body);
		scene.add(g);
		return { g, z: START_Z - 200 - i * 170, speed: 30 + i * 6 };
	});

	/* post */
	const rt = new THREE.WebGLRenderTarget(1, 1, {
		type: THREE.HalfFloatType,
		samples: high ? 4 : 0
	});
	const composer = new EffectComposer(renderer, rt);
	composer.addPass(new RenderPass(scene, camera));
	const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), high ? 0.8 : 0.7, 0.6, 0.9);
	composer.addPass(bloom);
	const rain = new ShaderPass(rainShader);
	rain.uniforms.uRes.value = new THREE.Vector2();
	composer.addPass(rain);
	composer.addPass(new OutputPass());
	const grade = new ShaderPass(gradeShader);
	grade.uniforms.uRes.value = new THREE.Vector2();
	composer.addPass(grade);

	function resize() {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		renderer.setSize(w, h, false);
		composer.setSize(w, h);
		camera.aspect = w / h;
		// keep the road framed on tall phones
		camera.fov = w / h < 0.8 ? 72 : 58;
		camera.updateProjectionMatrix();
		road
			.getRenderTarget()
			.setSize(Math.round(w * dpr * reflScale), Math.round(h * dpr * reflScale));
		rain.uniforms.uRes.value.set(w * dpr, h * dpr);
		grade.uniforms.uRes.value.set(w * dpr, h * dpr);
	}
	resize();

	/* state */
	let target = 0;
	let progress = 0;
	let pointer = new THREE.Vector2();
	const pointerS = new THREE.Vector2();
	let lastZ = START_Z;
	let mph = 0;
	let raf = 0;
	let last = performance.now();
	let running = true;
	const clock0 = performance.now();
	const camF = new THREE.Vector3(0, 0, -1);

	function power(s: { onAt: number | null; seed: number }, t: number) {
		if (s.onAt === null) return 0;
		const dt = t - s.onAt;
		if (dt < 0.9) return rand(Math.floor(dt * 16) + s.seed) > 0.45 ? 1 : 0.12;
		return 1;
	}

	function applyNeon(parts: NeonPart[], p: number, fade: number, t: number, seed: number) {
		for (const part of parts) {
			let pp = p;
			if (part.glitch && p > 0.5) {
				const g = rand(Math.floor(t * 9) + seed * 3);
				if (g > 0.93) pp = 0.15;
			}
			const hum = 1 - 0.04 * Math.sin(t * 50 + seed);
			const k = (0.07 + pp * part.gain * hum) * fade;
			(part.mat.color as THREE.Color).copy(part.base).multiplyScalar(k);
		}
	}

	function frame(now: number) {
		raf = requestAnimationFrame(frame);
		const dt = Math.min(0.05, (now - last) / 1000);
		last = now;
		const t = (now - clock0) / 1000;

		progress += (target - progress) * (1 - Math.exp(-dt * 3.2));
		pointerS.lerp(pointer, 1 - Math.exp(-dt * 3));

		const u = progress * (N + 1);
		const k = Math.min(Math.floor(u), N);
		const f = Math.min(1, u - k);
		const fe = f - (Math.sin(2 * Math.PI * f) / (2 * Math.PI)) * 0.85;
		const z = lerp(stops[k], stops[k + 1], fe);

		const intro = k === 0 ? f : 1;
		let lat = k === 0 ? lerp(3.8, LANE_X, smoothstep(0.12, 0.6, f)) : LANE_X;
		// look a little into the bend, like a driver does
		let yaw = frameAt(z - 12).heading + (k === 0 ? lerp(-0.5, 0, smoothstep(0.04, 0.55, f)) : 0);
		let pitch = k === 0 ? lerp(0.08, 0, smoothstep(0.04, 0.55, f)) : 0;

		// glance at the sign we're passing
		const m = Math.round(u);
		let focusIndex = -1;
		let focus = 0;
		if (m >= 1 && m <= N) {
			focus = smoothstep(0.5, 0.12, Math.abs(u - m));
			focusIndex = m - 1;
			const s = signs[focusIndex];
			if (s.side === 0) pitch += 0.1 * focus;
			else yaw += -s.side * (camera.aspect < 0.8 ? 0.42 : 0.2) * focus;
		}

		const v = dt > 0 ? (lastZ - z) / dt : 0;
		lastZ = z;
		mph += (Math.min(120, Math.abs(v) * 2.237 * 1.1) - mph) * (1 - Math.exp(-dt * 2.5));

		lat += Math.sin(t * 0.35) * 0.05;
		const rumble = Math.min(1, mph / 60);
		const pos = along(z, lat);
		camera.position.set(
			pos.x,
			EYE + Math.sin(t * 23) * 0.006 * rumble + Math.sin(t * 0.8) * 0.02,
			pos.z
		);
		// lean with the bend, scaled by how fast we're taking it
		const lean = turnRate(z - 6) * 3.2 * Math.min(1, mph / 45);
		camera.rotation.set(
			pitch - pointerS.y * 0.06,
			yaw - pointerS.x * 0.1,
			lean - pointerS.x * 0.01 + Math.sin(t * 0.5) * 0.004
		);
		camera.getWorldDirection(camF);
		sky.position.copy(camera.position);

		// dawn + atmosphere
		const dawn = smoothstep(N - 0.25, N + 0.95, u);
		const fogC = NIGHT_FOG.clone().lerp(DAWN_FOG, dawn);
		(scene.fog as THREE.FogExp2).color.copy(fogC);
		(scene.fog as THREE.FogExp2).density = lerp(0.0095, 0.0055, dawn);
		skyMat.uniforms.uDawn.value = dawn;
		skyMat.uniforms.uTime.value = t;
		skyMat.uniforms.uFogColor.value.copy(fogC);
		roadU.uTime.value = t;
		roadU.uDawn.value = dawn;
		roadU.uCam.value.copy(camera.position);
		roadU.uCamF.value.copy(camF);
		world.update({
			cam: camera.position,
			camF,
			fog: fogC,
			density: lerp(0.0095, 0.0055, dawn),
			dawn
		});
		roadU.uFogColor.value.copy(fogC);
		roadU.uFogDensity.value = lerp(0.0095, 0.0055, dawn);
		roadU.uLampPower.value = 1 - dawn * 0.85;
		headMat.color.setRGB(4, 2.2, 0.9).multiplyScalar(1 - dawn * 0.8);
		haloMat.color.setRGB(1.6, 0.75, 0.3).multiplyScalar(1 - dawn * 0.9);
		renderer.toneMappingExposure = lerp(1.05, 0.85, dawn);

		// signs
		const neonDim = 1 - dawn * 0.35;
		for (const s of signs) {
			const ahead = z - s.z;
			const near = ahead < 190 && ahead > -60;
			if (near && s.onAt === null) s.onAt = t;
			if (!near && ahead > 260) s.onAt = null;
			const p = power(s, t);
			const dist = Math.abs(ahead);
			const fade = Math.exp(-Math.pow(dist * 0.006, 2)) * neonDim;
			applyNeon(s.parts, p, fade, t, s.seed);
			s.board.color.copy(s.boardBase).lerp(s.parts[0].base, 0.04 * p * fade);
			const d = z - s.marker.z;
			const hit = d > 2 ? Math.exp(-Math.pow((d - 18) / 16, 2)) : 0;
			s.marker.mat.color.setScalar(0.12 + hit * 1.6);
		}
		applyNeon(barParts, 1, Math.exp(-Math.pow(Math.max(0, 18 - z) * 0.01, 2)), t, 99);

		// traffic
		for (const c of cars) {
			c.z += c.speed * dt;
			if (c.z > z + 10 || c.z < z - 520) c.z = z - 280 - Math.random() * 200;
			const p = along(c.z, -LANE_X);
			c.g.position.set(p.x, 0, p.z);
			c.g.rotation.y = p.heading;
		}

		rain.uniforms.uRain.value = 1 - smoothstep(0.06, 0.5, u);
		rain.uniforms.uTime.value = t;
		grade.uniforms.uTime.value = t;

		composer.render(dt);

		opts.onFrame({ progress, focusIndex, focus, mph, dawn, intro });
	}

	function onVisibility() {
		if (document.hidden) {
			cancelAnimationFrame(raf);
			running = false;
		} else if (!running) {
			running = true;
			last = performance.now();
			raf = requestAnimationFrame(frame);
		}
	}
	document.addEventListener('visibilitychange', onVisibility);
	raf = requestAnimationFrame(frame);

	return {
		setProgress(p) {
			target = Math.min(1, Math.max(0, p));
		},
		setPointer(x, y) {
			pointer = new THREE.Vector2(x, y);
		},
		resize,
		dispose() {
			cancelAnimationFrame(raf);
			document.removeEventListener('visibilitychange', onVisibility);
			scene.traverse((o) => {
				const mesh = o as THREE.Mesh;
				mesh.geometry?.dispose();
				const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
				const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
				for (const mm of mats) {
					(mm as THREE.MeshBasicMaterial).map?.dispose();
					mm.dispose();
				}
			});
			road.dispose();
			world.dispose();
			composer.dispose();
			rt.dispose();
			renderer.dispose();
		}
	};
}
