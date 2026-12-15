import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { DriveIn, Track } from '../2026';
import { buildDriveIn } from './drivein';
import { quadToMatrix3d, type ScreenPoint } from './homography';
import { DRIVEIN_EMBED_H, DRIVEIN_EMBED_W, hasDriveIn } from './layout';
import { GLASSES } from './glasses';
import {
	buildCitySkyline,
	buildLastCallBar,
	buildRoadsideVignettes,
	buildTrafficCar,
	createCarAssets,
	createCobraLampGeometry
} from './models';
import { neonMat, neonStrokes, neonText, type NeonPart } from './neon';
import { makeRoadShader, skyShader, rainShader, gradeShader } from './shaders';
import { START_Z, along, curveGLSL, frameAt, setEnding, turnRate } from './curve';
import { TUNNEL_SPACING, buildWorld } from './world';
import { buildAmbience } from './ambience';
import { FONTS, glowTexture, mileMarkerTexture } from './textures';

export interface DriveFrame {
	/** Scroll progress 0..1 after smoothing. */
	progress: number;
	/** Float segment index 0..SEGMENTS. */
	segment: number;
	/** Index into the countdown-ordered tracks of the sign we're at, or -1. */
	focusIndex: number;
	/** Index of the next upcoming sign (switches the instant you pass the previous billboard). */
	activeTrackIndex: number;
	/** 0..1, how centered we are on that sign. */
	focus: number;
	mph: number;
	dawn: number;
	/** 0..1 through the intro segment (parked → first sign). */
	intro: number;
	/** 0..1, how centered we are on the drive-in stop. */
	driveIn: number;
	/** CSS matrix3d() locking the YouTube embed onto the 3D Drive-In screen quad. */
	driveInMatrix: string | null;
	/** True while inside the Warped Tunnel. */
	inTunnel: boolean;
	/** 0..1 pulse when an oncoming car passes the camera. */
	passingCar: number;
	/** True once ignition/wipers have been triggered or driving began. */
	ignited: boolean;
}

export interface DriveOptions {
	/** Tracks in the order they appear on the road (countdown: last rank first). */
	tracks: Track[];
	/** Favorite live performance, shown at a drive-in partway through. */
	driveIn?: DriveIn;
	quality: 'high' | 'low';
	onFrame: (f: DriveFrame) => void;
}

export interface Drive {
	setProgress(p: number): void;
	setPointer(x: number, y: number): void;
	triggerIgnition(): void;
	resize(): void;
	dispose(): void;
}

/* ------------------------------------------------------------- layout */

const LANE_X = 1.9;
const EYE = 1.25;
const DRIVEIN_CENTER_Z = -72;
const FIRST_SIGN_Z = -70;
const FIRST_SIGN_AFTER_DRIVEIN = -190;
const SPACING = 100;
/** The tunnel sits between these two signs, the overpass after another. */
const TUNNEL_AFTER = 5;
const OVERPASS_AFTER = 2;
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

/* -------------------------------------------------------------- signs */

interface Sign {
	group: THREE.Group;
	boardMesh: THREE.Mesh;
	index: number;
	z: number;
	side: number;
	lat: number;
	style: SignStyle;
	accent: THREE.Color;
	parts: NeonPart[];
	board: THREE.MeshBasicMaterial;
	boardBase: THREE.Color;
	marker: { mat: THREE.MeshBasicMaterial; z: number };
	markerObj: THREE.Group;
	/** World-space center of the board, for the camera to frame. */
	center: THREE.Vector3;
	onAt: number | null;
	power: number;
	seed: number;
}

/* Billboard rigging: catwalk, gooseneck lamps, light cones and the warm wash they throw. */
const LAMP_WARM = new THREE.Color(1.0, 0.84, 0.62);

interface SignResources {
	dark: THREE.MeshBasicMaterial;
	trim: THREE.MeshBasicMaterial;
	glow: THREE.Texture;
	texCache: Map<string, THREE.Texture>;
	high: boolean;
}

function storefrontWindowTexture(texCache: Map<string, THREE.Texture>) {
	if (texCache.has('storefront')) return texCache.get('storefront')!;
	const c = document.createElement('canvas');
	c.width = 256;
	c.height = 128;
	const g = c.getContext('2d')!;
	const bg = g.createLinearGradient(0, 0, 0, 128);
	bg.addColorStop(0, '#ffaa4c');
	bg.addColorStop(0.55, '#d65238');
	bg.addColorStop(1, '#3b1530');
	g.fillStyle = bg;
	g.fillRect(0, 0, 256, 128);
	g.fillStyle = 'rgba(10, 6, 18, 0.42)';
	for (let y = 8; y < 66; y += 9) g.fillRect(0, y, 256, 3);
	g.fillStyle = 'rgba(14, 7, 22, 0.7)';
	g.fillRect(0, 102, 256, 26);
	for (let x = 26; x < 236; x += 38) {
		g.fillRect(x, 82, 14, 22);
		g.beginPath();
		g.arc(x + 7, 74, 7, 0, Math.PI * 2);
		g.fill();
	}
	g.fillStyle = 'rgba(255, 255, 255, 0.14)';
	g.beginPath();
	g.moveTo(30, 0);
	g.lineTo(72, 0);
	g.lineTo(24, 128);
	g.lineTo(-14, 128);
	g.closePath();
	g.fill();
	g.strokeStyle = '#08060e';
	g.lineWidth = 8;
	g.strokeRect(4, 4, 248, 120);
	g.beginPath();
	g.moveTo(128, 0);
	g.lineTo(128, 128);
	g.stroke();

	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	texCache.set('storefront', t);
	return t;
}

function washTexture(texCache: Map<string, THREE.Texture>, n: number) {
	const key = `wash${n}`;
	if (texCache.has(key)) return texCache.get(key)!;
	const c = document.createElement('canvas');
	c.width = 512;
	c.height = 256;
	const g = c.getContext('2d')!;
	g.fillStyle = '#000';
	g.fillRect(0, 0, 512, 256);
	// Keep warm wash concentrated near the top rim so neon text in the middle stays crisp.
	for (let i = 0; i < n; i++) {
		const x = ((i + 0.5) / n) * 512;
		g.save();
		g.translate(x, -26);
		g.scale(0.68, 0.68);
		const r = g.createRadialGradient(0, 0, 0, 0, 0, 210);
		r.addColorStop(0, 'rgba(255,255,255,0.85)');
		r.addColorStop(0.4, 'rgba(255,255,255,0.22)');
		r.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = r;
		g.globalCompositeOperation = 'lighter';
		g.fillRect(-350, 0, 700, 240);
		g.restore();
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	texCache.set(key, t);
	return t;
}
function beamTexture(texCache: Map<string, THREE.Texture>) {
	if (texCache.has('beam')) return texCache.get('beam')!;
	const c = document.createElement('canvas');
	c.width = 4;
	c.height = 128;
	const g = c.getContext('2d')!;
	const grad = g.createLinearGradient(0, 0, 0, 128);
	grad.addColorStop(0, 'rgba(255,255,255,1)');
	grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
	grad.addColorStop(1, 'rgba(255,255,255,0.08)');
	g.fillStyle = grad;
	g.fillRect(0, 0, 4, 128);
	const t = new THREE.CanvasTexture(c);
	texCache.set('beam', t);
	return t;
}
const additive = (map: THREE.Texture) =>
	new THREE.MeshBasicMaterial({
		map,
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false,
		side: THREE.DoubleSide
	});

function rigSign(
	group: THREE.Group,
	parts: NeonPart[],
	W: number,
	H: number,
	lift: number,
	n: number,
	res: SignResources
) {
	const top = lift + H;
	const steel: THREE.BufferGeometry[] = [];
	const heads: THREE.BufferGeometry[] = [];
	const cones: THREE.BufferGeometry[] = [];

	// catwalk + railing along the bottom edge
	steel.push(new THREE.BoxGeometry(W - 0.2, 0.06, 0.9).translate(0, lift - 0.06, 0.48));
	steel.push(new THREE.BoxGeometry(W - 0.2, 0.035, 0.035).translate(0, lift + 0.5, 0.9));
	for (let x = -W / 2 + 0.2; x <= W / 2 - 0.1; x += 1.6) {
		steel.push(new THREE.BoxGeometry(0.035, 0.56, 0.035).translate(x, lift + 0.22, 0.9));
	}
	// back bracing (visible as you pass)
	for (const y of [lift + 0.7, top - 0.7]) {
		steel.push(new THREE.BoxGeometry(W + 0.3, 0.14, 0.14).translate(0, y, -0.32));
	}

	const UPv = new THREE.Vector3(0, -1, 0);
	const qd = new THREE.Quaternion();
	for (let i = 0; i < n; i++) {
		const x = -W / 2 + ((i + 0.5) / n) * W;
		steel.push(new THREE.BoxGeometry(0.07, 0.55, 0.07).translate(x, top + 0.25, -0.05));
		steel.push(new THREE.BoxGeometry(0.07, 0.07, 1.55).translate(x, top + 0.52, 0.7));
		heads.push(new THREE.BoxGeometry(0.42, 0.16, 0.3).rotateX(0.5).translate(x, top + 0.44, 1.45));
		const from = new THREE.Vector3(x, top + 0.36, 1.45);
		const to = new THREE.Vector3(x, lift + H * 0.3, 0.17);
		const dir = to.clone().sub(from);
		const len = dir.length();
		qd.setFromUnitVectors(UPv, dir.normalize());
		cones.push(
			new THREE.CylinderGeometry(0.14, 1.05, len, 14, 1, true)
				.translate(0, -len / 2, 0)
				.applyQuaternion(qd)
				.translate(from.x, from.y, from.z)
		);
	}

	group.add(new THREE.Mesh(mergeGeometries(steel)!, res.dark));

	const headMat = new THREE.MeshBasicMaterial({ color: LAMP_WARM.clone(), toneMapped: false });
	group.add(new THREE.Mesh(mergeGeometries(heads)!, headMat));
	parts.push({ mat: headMat, base: LAMP_WARM.clone(), gain: 1.7 });

	const coneMat = additive(beamTexture(res.texCache));
	group.add(new THREE.Mesh(mergeGeometries(cones)!, coneMat));
	parts.push({ mat: coneMat, base: LAMP_WARM.clone(), gain: 0.055 });

	const washMat = additive(washTexture(res.texCache, n));
	washMat.side = THREE.FrontSide;
	const wash = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - 0.1), washMat);
	wash.position.set(0, lift + H / 2, 0.16);
	group.add(wash);
	parts.push({ mat: washMat, base: LAMP_WARM.clone(), gain: 0.1 });
}

type SignStyle = 'classic' | 'motel' | 'rooftop' | 'gantry';

function buildSign(
	track: Track,
	index: number,
	finale: boolean,
	z: number,
	res: SignResources
): Sign {
	const side = finale ? 0 : index % 2 === 0 ? 1 : -1;
	const style: SignStyle = finale
		? 'gantry'
		: index % 3 === 1
			? 'motel'
			: index % 3 === 2
				? 'rooftop'
				: 'classic';
	const group = new THREE.Group();
	const parts: NeonPart[] = [];
	const accent = new THREE.Color(track.accent);
	const glassColor = new THREE.Color(track.drink.color ?? track.accent);

	const W = finale ? 14.2 : 12.2;
	const H = finale ? 5.6 : 5.1;
	const lift = finale ? 6.2 : style === 'rooftop' ? 3.5 : style === 'motel' ? 3.2 : 2.9;
	const boardY = lift + H / 2;

	const boardBase = new THREE.Color(0x06060b);
	const board = new THREE.MeshBasicMaterial({ color: boardBase.clone() });
	const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.3), board);
	boardMesh.position.y = boardY;
	group.add(boardMesh);

	// Architectural silhouette variety per sign style
	if (style === 'gantry') {
		const poleX = W / 2 + 1.6;
		const totalH = lift + H + 0.6;
		const truss: THREE.BufferGeometry[] = [];
		for (const s of [-1, 1]) {
			truss.push(new THREE.BoxGeometry(0.28, totalH, 0.28).translate(s * poleX, totalH / 2, -0.3));
			truss.push(
				new THREE.BoxGeometry(0.18, totalH, 0.18).translate(s * (poleX + 0.8), totalH / 2, -0.3)
			);
			for (let y = 1.4; y < totalH; y += 2.2) {
				truss.push(
					new THREE.BoxGeometry(0.9, 0.12, 0.14).translate(s * (poleX + 0.4), y, -0.3)
				);
			}
		}
		truss.push(new THREE.BoxGeometry(W + 4.4, 0.32, 0.35).translate(0, lift + H + 0.4, -0.3));
		truss.push(new THREE.BoxGeometry(W + 4.4, 0.2, 0.22).translate(0, lift - 0.35, -0.3));
		group.add(new THREE.Mesh(mergeGeometries(truss)!, res.dark));
		// Twin amber highway beacons flanking the #1 gantry
		const beaconMat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(1, 0.68, 0.2),
			toneMapped: false
		});
		const beacons = mergeGeometries([
			new THREE.BoxGeometry(0.45, 0.45, 0.35).translate(-W / 2 - 0.8, lift + H + 0.72, 0.05),
			new THREE.BoxGeometry(0.45, 0.45, 0.35).translate(W / 2 + 0.8, lift + H + 0.72, 0.05)
		])!;
		group.add(new THREE.Mesh(beacons, beaconMat));
		parts.push({ mat: beaconMat, base: new THREE.Color(1, 0.68, 0.2), gain: 1.5 });
	} else if (style === 'motel') {
		// Tall Art Deco / Googie motel pylon with twin fins, vertical neon spine & chase bulbs
		const pylon = mergeGeometries([
			new THREE.BoxGeometry(0.75, lift + 0.4, 0.55).translate(0, lift / 2, -0.2),
			new THREE.BoxGeometry(0.16, lift + 0.1, 0.85).translate(-0.56, lift / 2, -0.15),
			new THREE.BoxGeometry(0.16, lift + 0.1, 0.85).translate(0.56, lift / 2, -0.15),
			new THREE.BoxGeometry(1.5, 0.34, 0.95).translate(0, 0.17, -0.15),
			new THREE.BoxGeometry(W * 0.62, 0.65, 0.32).translate(0, lift + H + 0.32, -0.02),
			new THREE.BoxGeometry(W * 0.34, 0.42, 0.32).translate(0, lift + H + 0.84, -0.02)
		])!;
		group.add(new THREE.Mesh(pylon, res.dark));
		const spineMat = neonMat(accent);
		const spine = new THREE.Mesh(new THREE.BoxGeometry(0.08, lift - 0.5, 0.08), spineMat);
		spine.position.set(0, lift * 0.5 + 0.1, 0.12);
		group.add(spine);
		parts.push({ mat: spineMat, base: accent.clone(), gain: 1.5 });

		const bulbGeos: THREE.BufferGeometry[] = [];
		const bulbCount = 11;
		for (let b = 0; b < bulbCount; b++) {
			const bx = -W * 0.27 + (b / (bulbCount - 1)) * (W * 0.54);
			bulbGeos.push(new THREE.BoxGeometry(0.14, 0.14, 0.12).translate(bx, lift + H + 0.32, 0.18));
		}
		const bulbMat = new THREE.MeshBasicMaterial({ color: LAMP_WARM.clone(), toneMapped: false });
		group.add(new THREE.Mesh(mergeGeometries(bulbGeos)!, bulbMat));
		parts.push({ mat: bulbMat, base: LAMP_WARM.clone(), gain: 1.45 });
	} else if (style === 'rooftop') {
		// Spruced-up Neon GTA Art Deco lounge / diner tucked cleanly behind the highway guardrail
		const bW = 9.4;
		const bH = lift - 0.18;
		const bD = 4.6;
		const bZ = -2.6;
		const frontZ = bZ + bD / 2;

		const bldg = mergeGeometries([
			new THREE.BoxGeometry(bW, bH, bD).translate(0, bH / 2, bZ),
			new THREE.BoxGeometry(bW + 0.36, 0.26, bD + 0.32).translate(0, bH + 0.1, bZ),
			new THREE.BoxGeometry(bW * 0.56, 0.42, bD * 0.45).translate(0, bH + 0.36, bZ - 0.4),
			new THREE.BoxGeometry(0.22, 0.7, 0.22).translate(-W * 0.34, lift - 0.05, -0.22),
			new THREE.BoxGeometry(0.22, 0.7, 0.22).translate(W * 0.34, lift - 0.05, -0.22),
			new THREE.BoxGeometry(1.5, 0.65, 1.4).translate(-2.4, bH + 0.45, bZ - 1.1)
		])!;
		group.add(new THREE.Mesh(bldg, res.dark));

		const trim = mergeGeometries([
			new THREE.BoxGeometry(0.32, bH + 0.2, 0.24).translate(-bW / 2 + 0.18, bH / 2, frontZ + 0.06),
			new THREE.BoxGeometry(0.32, bH + 0.2, 0.24).translate(bW / 2 - 0.18, bH / 2, frontZ + 0.06),
			new THREE.BoxGeometry(0.26, bH + 0.12, 0.22).translate(-1.35, bH / 2, frontZ + 0.05),
			new THREE.BoxGeometry(0.26, bH + 0.12, 0.22).translate(1.35, bH / 2, frontZ + 0.05),
			new THREE.BoxGeometry(3.2, 0.26, 1.15).translate(0, 2.38, frontZ + 0.55),
			new THREE.BoxGeometry(bW + 0.5, 0.16, 0.75).translate(0, 0.08, frontZ + 0.36)
		])!;
		group.add(new THREE.Mesh(trim, res.trim));

		const winGeos = mergeGeometries([
			new THREE.PlaneGeometry(2.55, 1.48).translate(-2.95, 1.56, frontZ + 0.05),
			new THREE.PlaneGeometry(2.55, 1.48).translate(2.95, 1.56, frontZ + 0.05)
		])!;
		const winMat = new THREE.MeshBasicMaterial({
			map: storefrontWindowTexture(res.texCache),
			color: new THREE.Color(1.05, 0.96, 0.9),
			toneMapped: false
		});
		group.add(new THREE.Mesh(winGeos, winMat));
		parts.push({ mat: winMat, base: new THREE.Color(1.05, 0.96, 0.9), gain: 0.95 });

		const doorMat = new THREE.MeshBasicMaterial({
			color: glassColor.clone(),
			toneMapped: false
		});
		const doorMesh = new THREE.Mesh(
			new THREE.PlaneGeometry(1.35, 2.18).translate(0, 1.16, frontZ + 0.04),
			doorMat
		);
		group.add(doorMesh);
		parts.push({ mat: doorMat, base: glassColor.clone(), gain: 0.62 });

		const soffitMat = new THREE.MeshBasicMaterial({
			color: LAMP_WARM.clone(),
			toneMapped: false
		});
		const soffitMesh = new THREE.Mesh(
			new THREE.PlaneGeometry(2.7, 0.85).rotateX(Math.PI / 2).translate(0, 2.24, frontZ + 0.52),
			soffitMat
		);
		group.add(soffitMesh);
		parts.push({ mat: soffitMat, base: LAMP_WARM.clone(), gain: 1.3 });

		const roofNeonMat = neonMat(accent);
		const roofStripe = new THREE.Mesh(
			new THREE.BoxGeometry(bW + 0.42, 0.08, 0.08).translate(0, bH + 0.1, frontZ + 0.2),
			roofNeonMat
		);
		group.add(roofStripe);
		parts.push({ mat: roofNeonMat, base: accent.clone(), gain: 1.45 });

		const awningNeonMat = neonMat(glassColor);
		const awningStripe = new THREE.Mesh(
			new THREE.BoxGeometry(3.26, 0.07, 0.07).translate(0, 2.38, frontZ + 1.14),
			awningNeonMat
		);
		group.add(awningStripe);
		parts.push({ mat: awningNeonMat, base: glassColor.clone(), gain: 1.55 });

		const spillMat = new THREE.MeshBasicMaterial({
			map: res.glow,
			color: accent.clone(),
			transparent: true,
			opacity: 0.34,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		});
		const spill = new THREE.Mesh(
			new THREE.PlaneGeometry(9.5, 4.2).rotateX(-Math.PI / 2).translate(0, 0.04, frontZ + 1.25),
			spillMat
		);
		group.add(spill);
		parts.push({ mat: spillMat, base: accent.clone(), gain: 0.52 });
	} else {
		const poleX = W / 2 - 1.4;
		const poleGeo = new THREE.CylinderGeometry(0.12, 0.14, lift, 8);
		for (const s of [-1, 1]) {
			const pole = new THREE.Mesh(poleGeo, res.dark);
			pole.position.set(s * poleX, lift / 2, -0.2);
			group.add(pole);
		}
	}

	// frame tube
	const frameMat = neonMat(accent);
	const inset = 0.28;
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
		0.036,
		res.high
	);
	frame.position.set(0, boardY, 0.2);
	group.add(frame);
	parts.push({ mat: frameMat, base: accent.clone(), gain: 0.85 });

	/*
	 * Layout, left → right: green mile plate · title / artist / pairing · the drink's glass.
	 * Everything you'd read is on the board. The HTML only carries the Spotify player.
	 */
	const PAD = 0.45;
	const plateW = finale ? 1.75 : 1.6;
	const plateH = plateW * 1.9;
	const glassW = 2.0;
	const textL = -W / 2 + PAD + plateW + 0.42;
	const textR = W / 2 - PAD - glassW - 0.25;
	const textW = textR - textL;
	const textX = (textL + textR) / 2;

	// mile plate (shared texture with the roadside milepost — saves 22 canvas textures)
	const mileTex = mileMarkerTexture(track.rank);
	const plateMat = new THREE.MeshBasicMaterial({
		map: mileTex,
		color: new THREE.Color(0.86, 0.86, 0.86),
		toneMapped: false
	});
	const milePlate = new THREE.Mesh(new THREE.PlaneGeometry(plateW, plateH), plateMat);
	milePlate.position.set(-W / 2 + PAD + plateW / 2, boardY, 0.2);
	group.add(milePlate);
	parts.push({ mat: plateMat, base: new THREE.Color(0.92, 0.92, 0.92), gain: 0.88 });

	// glass
	const glassMat = neonMat(glassColor);
	const glass = neonStrokes(GLASSES[track.drink.glass], glassMat, 0.06, res.high);
	const gs = finale ? 1.18 : 1.08;
	glass.scale.setScalar(gs);
	glass.position.set(W / 2 - PAD - glassW / 2, lift + 0.55, 0.25);
	group.add(glass);
	parts.push({ mat: glassMat, base: glassColor.clone(), gain: 1.65 });

	const textResScale = res.high ? 1 : 0.62;

	// title
	const title = neonText(track.title, accent, {
		font: FONTS.neon,
		size: 156,
		maxWidth: 1350,
		scale: finale ? 0.0088 : 0.0084,
		maxW: textW,
		maxH: H * 0.42,
		resScale: textResScale
	});
	title.mesh.position.set(textX, boardY + H * 0.21, 0.22);
	group.add(title.mesh);
	parts.push({ mat: title.mat, base: accent.clone(), gain: finale ? 1.2 : 1.32, glitch: index === 3 });

	// artist(s): crisp warm-white lettering kept under the bloom threshold so it never smudges
	const ink = new THREE.Color(1, 0.95, 0.88);
	const artist = neonText(track.artists.join(', ').toUpperCase(), ink, {
		font: FONTS.display,
		size: 98,
		maxWidth: 1850,
		scale: 0.0068,
		maxW: textW,
		maxH: H * 0.21,
		tracking: 3,
		resScale: textResScale
	});
	artist.mesh.position.set(textX, boardY - H * 0.07, 0.22);
	group.add(artist.mesh);
	parts.push({ mat: artist.mat, base: ink.clone(), gain: 0.76 });

	// pairing: bolder & slightly tighter tracking so it reads effortlessly on 390px phones
	const drink = neonText(`PAIRS WITH  ${track.drink.name.toUpperCase()}`, glassColor, {
		font: FONTS.display,
		size: 90,
		maxWidth: 2500,
		scale: 0.0064,
		maxW: textW,
		maxH: H * 0.145,
		tracking: 2,
		resScale: textResScale
	});
	drink.mesh.position.set(textX, lift + 0.78, 0.22);
	group.add(drink.mesh);
	parts.push({ mat: drink.mat, base: glassColor.clone(), gain: 0.9 });

	rigSign(group, parts, W, H, lift, finale ? 4 : 3, res);

	// Keep rooftop buildings set cleanly back behind the 5.9m highway guardrail on all curves
	const lat = finale ? 0 : side * (style === 'rooftop' ? 12.2 : 11);
	const at = along(z, lat);
	group.position.set(at.x, 0, at.z);
	group.rotation.y = at.heading + (finale ? 0 : -side * 0.42);

	// mile marker on the shoulder before the sign
	const mmat = new THREE.MeshBasicMaterial({
		map: mileTex,
		color: 0x333333,
		toneMapped: false
	});
	const marker = new THREE.Group();
	const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 1.1), mmat);
	plate.position.y = 1.35;
	const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), res.dark);
	post.position.y = 0.5;
	marker.add(plate, post);
	const mside = side === 0 ? 1 : side;
	const mz = z + (finale ? FINALE_DWELL : DWELL) + 14;
	const mat = along(mz, mside * 4.9);
	marker.position.set(mat.x, 0, mat.z);
	marker.rotation.y = mat.heading - mside * 0.25;

	return {
		group,
		boardMesh,
		index,
		z,
		side,
		lat,
		style,
		accent,
		parts,
		board,
		boardBase,
		marker: { mat: mmat, z: mz },
		// added to the scene separately so it isn't rotated with the sign
		markerObj: marker,
		center: new THREE.Vector3(at.x, boardY, at.z),
		onAt: null,
		power: 0,
		seed: index * 7.13 + 1
	};
}

/* ------------------------------------------------------------- world */

export async function createDrive(canvas: HTMLCanvasElement, opts: DriveOptions): Promise<Drive> {
	// Never let slow mobile cellular font loads hang the 3D scene indefinitely
	await Promise.race([
		Promise.all([
			document.fonts.load(`150px "${FONTS.neon}"`),
			document.fonts.load(`80px "${FONTS.display}"`)
		]).catch(() => {}),
		new Promise((r) => setTimeout(r, 1500))
	]);

	const high = opts.quality === 'high';
	const N = opts.tracks.length;
	const hasShow = !!(opts.driveIn && hasDriveIn(N, opts.driveIn));
	const firstZ = hasShow ? FIRST_SIGN_AFTER_DRIVEIN : FIRST_SIGN_Z;
	const signZ = (i: number) => firstZ - i * SPACING;
	// the road straightens out for the sunrise; must be set before anything is placed
	const END_Z = signZ(N - 1) - 160;
	setEnding(END_Z);
	const TUNNEL: [number, number] = [signZ(TUNNEL_AFTER) - 18, signZ(TUNNEL_AFTER + 1) + 28];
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
	// Per-instance shared resources so navigating away & back never touches disposed GPU objects
	const DARK = new THREE.MeshBasicMaterial({ color: 0x060609 });
	const TRIM = new THREE.MeshBasicMaterial({ color: 0x151120 });
	const signRes: SignResources = { dark: DARK, trim: TRIM, glow, texCache: new Map(), high };
	const carAssets = createCarAssets(DARK);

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

	/* drive-in (first stop right after leaving the bar) */
	const driveIn =
		hasShow && opts.driveIn
			? buildDriveIn(scene, opts.driveIn, DRIVEIN_CENTER_Z, DARK, carAssets, glow, LANE_X)
			: null;

	/* signs (countdown order, last one is #1 and gets the overhead gantry) */
	const signs = opts.tracks.map((t, i) => buildSign(t, i, i === N - 1, signZ(i), signRes));
	for (const s of signs) {
		scene.add(s.group);
		scene.add(s.markerObj);
	}

	/* camera keyframes: parked → drive-in (live performance) → all 22 songs → sunrise */
	interface Stop {
		z: number;
		sign?: number;
		driveIn?: boolean;
	}
	const stops: Stop[] = [{ z: START_Z }];
	if (driveIn) stops.push({ z: driveIn.dwellZ, driveIn: true });
	signs.forEach((s, i) => {
		stops.push({ z: s.z + (i === N - 1 ? FINALE_DWELL : DWELL), sign: i });
	});
	stops.push({ z: END_Z });
	const SEGMENTS = stops.length - 1;
	const FINALE_STOP = SEGMENTS - 1;

	const world = buildWorld(scene, {
		startZ: START_Z,
		endZ: END_Z,
		tunnel: TUNNEL,
		overpassZ: OVERPASS_Z,
		high,
		clearings: [
			{ x: 10, z: 16, r: 22 },
			...(driveIn ? [driveIn.clearing, driveIn.marqueeClearing] : []),
			...signs.map((s) => ({
				...along(s.z, s.lat),
				r: s.style === 'rooftop' ? 24 : 20
			}))
		],
		noChevron: [
			...(driveIn ? [driveIn.marqueeNoChevron] : []),
			...signs.filter((s) => s.style === 'rooftop').map((s) => ({ z: s.z, side: s.side }))
		]
	});

	/* palms, uplights, power lines — keep the drive-in sightline clear too */
	const driveInSight = driveIn
		? (() => {
				const here = along(driveIn.dwellZ, LANE_X);
				return {
					x: (here.x + driveIn.screen.x) * 0.5,
					z: (here.z + driveIn.screen.z) * 0.5,
					r: 22
				};
			})()
		: null;
	const avoidList = [
		...signs.map((s) => ({ ...along(s.z, s.lat), r: s.style === 'rooftop' ? 11 : 8 })),
		...(driveIn ? [driveIn.clearing, driveIn.marqueeClearing] : []),
		...(driveInSight ? [driveInSight] : [])
	];
	const ambience = buildAmbience(scene, {
		startZ: START_Z,
		endZ: END_Z,
		tunnel: TUNNEL,
		overpassZ: OVERPASS_Z,
		high,
		avoid: avoidList
	});

	/* 3D Neon Vice City distant skyline + roadside neon gas canopies */
	const city = buildCitySkyline(scene, { startZ: START_Z, endZ: END_Z, high });
	const vignettes = buildRoadsideVignettes(scene, {
		startZ: START_Z,
		endZ: END_Z,
		tunnel: TUNNEL,
		overpassZ: OVERPASS_Z,
		avoid: avoidList,
		glow
	});

	/* road: one big reflective plane, shaded procedurally */
	const roadLen = START_Z + 200 - (END_Z - 900);
	const reflScale = high ? 0.5 : 0.28;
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
	roadU.uHeadlightPower.value = 0.14;
	scene.add(road);

	/* streetlights: sleek curved cobra-head lampposts + glowing luminaires + halos (3 draw calls total) */
	const lampCount = Math.ceil((LAMP_START - (END_Z - 400)) / LAMP_SPACING);
	const cobraGeo = createCobraLampGeometry();
	const headGeo = new THREE.BoxGeometry(0.82, 0.08, 0.28);
	const poles = new THREE.InstancedMesh(cobraGeo, DARK, lampCount);
	const headMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(4, 2.2, 0.9),
		toneMapped: false
	});
	const heads = new THREE.InstancedMesh(headGeo, headMat, lampCount);
	const haloMat = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: glow },
			uColor: { value: new THREE.Color(1.5, 0.72, 0.28) },
			uScale: { value: 5.0 }
		},
		vertexShader: /* glsl */ `
			uniform float uScale;
			varying vec2 vUv;
			void main() {
				vUv = uv;
				vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
				mvCenter.xy += position.xy * uScale;
				gl_Position = projectionMatrix * mvCenter;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform vec3 uColor;
			varying vec2 vUv;
			void main() {
				vec4 tx = texture2D(uMap, vUv);
				gl_FragColor = vec4(uColor * tx.rgb * tx.a, tx.a);
			}
		`,
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	const halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), haloMat, lampCount);
	halos.frustumCulled = false;
	const m4 = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const UP = new THREE.Vector3(0, 1, 0);
	const ONE = new THREE.Vector3(1, 1, 1);
	const at = (z: number, lat: number, y: number, extraYaw = 0) => {
		const a = along(z, lat);
		q.setFromAxisAngle(UP, a.heading + extraYaw);
		return m4.compose(new THREE.Vector3(a.x, y, a.z), q, ONE);
	};
	const finaleZ = signs.length > 0 ? signs[signs.length - 1].z : -Infinity;
	let placed = 0;
	for (let j = 0; j < lampCount; j++) {
		const side = j % 2 === 0 ? 1 : -1;
		const z = LAMP_START - j * LAMP_SPACING;
		// the tunnel has its own lights; keep the #1 gantry sightline unobstructed
		if (z < TUNNEL[0] + 8 && z > TUNNEL[1] - 8) continue;
		if (Math.abs(z - finaleZ) < 28) continue;
		poles.setMatrixAt(placed, at(z, side * 6.4, 0, side < 0 ? Math.PI : 0));
		heads.setMatrixAt(placed, at(z, side * 3.95, 7.86));
		halos.setMatrixAt(placed, at(z, side * 3.95, 7.55));
		placed++;
	}
	poles.count = heads.count = halos.count = placed;
	scene.add(poles, heads, halos);

	/* the Art Deco "Last Call" dive bar we're leaving */
	const bar = buildLastCallBar(scene, carAssets, glow);
	const barParts = bar.parts;

	/* oncoming traffic: sculpted Vice City sports coupes with headlight beams, crimson tailbar & neon underglow */
	const UNDERGLOWS: (number | undefined)[] = [0x22e4ff, undefined, 0xff2e88];
	const cars = Array.from({ length: 3 }, (_, i) => {
		const built = buildTrafficCar(carAssets, glow, UNDERGLOWS[i]);
		scene.add(built.group);
		return {
			g: built.group,
			z: START_Z - 200 - i * 170,
			speed: 30 + i * 6,
			dispose: built.dispose
		};
	});

	/* distant night-sky aircraft/chopper gliding across downtown with strobing red/white beacons */
	const chopperGroup = new THREE.Group();
	const chopperRedMat = new THREE.SpriteMaterial({
		map: glow,
		color: new THREE.Color(2.4, 0.16, 0.16),
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	const chopperWhiteMat = new THREE.SpriteMaterial({
		map: glow,
		color: new THREE.Color(2.6, 2.8, 3.2),
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		toneMapped: false
	});
	const chopperRed = new THREE.Sprite(chopperRedMat);
	chopperRed.scale.setScalar(6.5);
	const chopperWhite = new THREE.Sprite(chopperWhiteMat);
	chopperWhite.position.set(2.4, 0.5, 0);
	chopperWhite.scale.setScalar(5.5);
	chopperGroup.add(chopperRed, chopperWhite);
	scene.add(chopperGroup);

	/* sculpted diegetic sports-car hood & dash cowl catching live neon & passing streetlight reflections */
	const hoodMat = new THREE.ShaderMaterial({
		uniforms: {
			uAccent: { value: new THREE.Color(0xff2e88) },
			uDawn: { value: 0 },
			uHeadlight: { value: 0.14 },
			uRoadZ: { value: START_Z }
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			varying float vX;
			void main() {
				vUv = uv;
				vX = position.x;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec3 uAccent;
			uniform float uDawn, uHeadlight, uRoadZ;
			varying vec2 vUv;
			varying float vX;
			void main() {
				float cowl = smoothstep(0.32, 0.16, vUv.y);
				float crest = smoothstep(0.55, 0.96, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
				float creaseL = exp(-pow((vX + 0.68) * 4.4, 2.0));
				float creaseR = exp(-pow((vX - 0.68) * 4.4, 2.0));
				float innerL = exp(-pow((vX + 0.34) * 7.5, 2.0));
				float innerR = exp(-pow((vX - 0.34) * 7.5, 2.0));
				float creases = (creaseL + creaseR + (innerL + innerR) * 0.45) * smoothstep(0.34, 0.86, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
				float centerFade = exp(-vX * vX * 0.17);

				float lampWave = pow(max(0.0, sin((uRoadZ * 0.1745) - vUv.y * 3.1)), 5.0) * (1.0 - uDawn * 0.8);

				vec3 lacquer = vec3(0.011, 0.012, 0.02);
				vec3 dash = vec3(0.005, 0.005, 0.01);
				vec3 env = mix(uAccent * 0.14, vec3(0.32, 0.17, 0.21), uDawn);
				vec3 glint = env * (crest * 0.92 * centerFade + creases * 0.52)
					+ vec3(0.28, 0.16, 0.07) * lampWave * (crest * 0.55 + creases * 0.35) * centerFade
					+ vec3(0.14, 0.12, 0.1) * crest * uHeadlight * 0.2 * centerFade;
				float cowlLip = smoothstep(0.36, 0.29, vUv.y) * smoothstep(0.22, 0.29, vUv.y) * exp(-vX * vX * 0.6);
				dash += mix(uAccent, vec3(0.18, 0.85, 1.0), 0.5) * cowlLip * 0.07 * (1.0 - uDawn * 0.7);

				vec3 col = mix(lacquer + glint, dash, cowl);
				float topEdge = smoothstep(1.0, 0.92, vUv.y);
				gl_FragColor = vec4(col, topEdge * 0.96);
			}
		`,
		transparent: true,
		depthWrite: false,
		fog: false
	});
	// 6m wide so edges never cut off inside the viewport on ultrawide monitors or during turns
	const hoodGeo = new THREE.PlaneGeometry(6.0, 1.35, 32, 6);
	const hPos = hoodGeo.attributes.position as THREE.BufferAttribute;
	for (let i = 0; i < hPos.count; i++) {
		const hx = hPos.getX(i);
		const hy = hPos.getY(i);
		// Gentle crown arch across the hood + subtle front drop-off
		hPos.setZ(i, -0.022 * hx * hx - 0.14 * hy);
	}
	const hood = new THREE.Mesh(hoodGeo, hoodMat);
	hood.rotation.x = -1.26;
	hood.position.set(0, -0.92, -1.65);
	hood.renderOrder = 2;
	camera.add(hood);
	scene.add(camera);

	/* post */
	const canHalfFloat = renderer.capabilities.isWebGL2
		? renderer.extensions.has('EXT_color_buffer_float') ||
			renderer.extensions.has('EXT_color_buffer_half_float')
		: renderer.extensions.has('EXT_color_buffer_half_float');
	const rt = new THREE.WebGLRenderTarget(1, 1, {
		type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
		samples: high && canHalfFloat ? 4 : 0
	});
	const composer = new EffectComposer(renderer, rt);
	composer.addPass(new RenderPass(scene, camera));
	const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), high ? 0.8 : 0.7, 0.6, 0.9);
	composer.addPass(bloom);
	const rain = new ShaderPass(rainShader);
	rain.uniforms.uRes.value = new THREE.Vector2();
	composer.addPass(rain);
	const outputPass = new OutputPass();
	composer.addPass(outputPass);
	const grade = new ShaderPass(gradeShader);
	grade.uniforms.uRes.value = new THREE.Vector2();
	composer.addPass(grade);

	let baseFov = 58;
	let lastW = 0;
	let lastH = 0;
	function resize(force = false) {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		// Guard against iOS Safari URL-bar collapse/expand reallocating render targets mid-scroll
		if (!force && lastW > 0 && Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 110) return;
		lastW = w;
		lastH = h;
		renderer.setSize(w, h, false);
		composer.setSize(w, h);
		camera.aspect = w / h;
		// keep the road framed on tall phones
		baseFov = w / h < 0.8 ? 72 : 58;
		camera.fov = baseFov;
		camera.updateProjectionMatrix();
		road
			.getRenderTarget()
			.setSize(Math.round(w * dpr * reflScale), Math.round(h * dpr * reflScale));
		rain.uniforms.uRes.value.set(w * dpr, h * dpr);
		grade.uniforms.uRes.value.set(w * dpr, h * dpr);
	}
	resize(true);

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
	let ignitionAt: number | null = null;
	let wiperCleared = 0;
	const moodColor = new THREE.Color(0xff2e88);
	const targetMood = new THREE.Color(0xff2e88);
	// Scratch objects reused every frame to keep GC quiet at 60fps
	const fogScratch = new THREE.Color();
	const tmpCorner = new THREE.Vector3();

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

		const u = Math.max(0, Math.min(SEGMENTS, progress * SEGMENTS));
		const k = Math.max(0, Math.min(Math.floor(u), SEGMENTS - 1));
		const f = Math.max(0, Math.min(1, u - k));
		const fe = f - (Math.sin(2 * Math.PI * f) / (2 * Math.PI)) * 0.85;
		const z = lerp(stops[k].z, stops[k + 1].z, fe);

		// Auto-ignite if user scrolls past parked intro without tapping "turn the key"
		if (ignitionAt === null && u > 0.04) ignitionAt = t;
		const igDt = ignitionAt !== null ? Math.max(0, t - ignitionAt) : -1;
		// Headlight surge + brief warm-up flicker on ignition
		let headlightPower = 0.14;
		if (igDt >= 0) {
			const warm = smoothstep(0, 0.45, igDt);
			const flick = igDt < 0.25 ? (rand(Math.floor(igDt * 35)) > 0.35 ? 1 : 0.45) : 1;
			headlightPower = lerp(0.14, 1.0, warm) * flick;
		}
		// Animated tandem wipers: two crisp sweeps across the glass
		let wiperPhase = 0;
		if (igDt >= 0.22 && igDt < 1.82) {
			const wp = (igDt - 0.22) / 0.8; // 0..2 (two full back-and-forth sweeps)
			const cyc = wp % 1;
			wiperPhase = Math.sin(cyc * Math.PI);
			wiperCleared = Math.max(wiperCleared, wiperPhase);
		} else if (igDt >= 1.82) {
			wiperCleared = 1;
		}

		const intro = k === 0 ? f : 1;
		let lat = k === 0 ? lerp(3.8, LANE_X, smoothstep(0.12, 0.6, f)) : LANE_X;
		// look a little into the bend, like a driver does
		let yaw = frameAt(z - 12).heading + (k === 0 ? lerp(-0.5, 0, smoothstep(0.04, 0.55, f)) : 0);
		let pitch = k === 0 ? lerp(0.08, 0, smoothstep(0.04, 0.55, f)) : 0;

		// glance at whatever we've stopped for
		const m = Math.max(0, Math.min(Math.round(u), stops.length - 1));
		const stop = stops[m];
		const near = smoothstep(0.5, 0.12, Math.abs(u - m));
		let focusIndex = -1;
		let focus = 0;
		let driveInFocus = 0;
		let zoom = 0;
		if (stop?.sign !== undefined) {
			focus = near;
			focusIndex = stop.sign;
			// frame the board: turn toward it and lean in (zoom) so it reads on a phone
			const s = signs[focusIndex];
			const here = along(z, lat);
			const dx = s.center.x - here.x;
			const dz = s.center.z - here.z;
			let dy = Math.atan2(-dx, -dz) - yaw;
			dy = Math.atan2(Math.sin(dy), Math.cos(dy));
			// clamp so passing right beside a board doesn't whip the camera around
			dy = THREE.MathUtils.clamp(dy, -0.6, 0.6);
			const phone = camera.aspect < 0.8;
			yaw += dy * (phone ? 1 : 0.8) * focus;
			const up = Math.min(0.14, Math.atan2(s.center.y - EYE, Math.hypot(dx, dz)));
			pitch += up * (phone ? 0.92 : 0.75) * focus;
			// Leave comfortable edge margin around signs (and extra around the wide #1 gantry) on portrait phones
			zoom = (phone ? (s.side === 0 ? 0.06 : 0.13) : 0.16) * focus;
			targetMood.copy(s.accent);
		} else if (stop?.driveIn && driveIn) {
			driveInFocus = near;
			const here = along(z, lat);
			const dx = driveIn.screen.x - here.x;
			const dz = driveIn.screen.z - here.z;
			const dist = Math.hypot(dx, dz);
			const look = Math.atan2(-dx, -dz);
			let dy = look - yaw;
			dy = Math.atan2(Math.sin(dy), Math.cos(dy));
			const phone = camera.aspect < 0.8;
			yaw += dy * (phone ? 1.0 : 0.96) * near;
			const screenPitch = Math.atan2(driveIn.screen.y - EYE, dist);
			// Aim slightly below the screen on phones so the 16:9 cinema sits in the upper half above the info bar
			pitch += (screenPitch - (phone ? 0.14 : 0.045)) * near;
			// Zoom in on desktop for a big cinema screen; keep phone wide enough so 16:9 fits cleanly inside 390px
			zoom = (phone ? -0.04 : 0.32) * near;
			targetMood.set(0xff3d9a);
		}
		moodColor.lerp(targetMood, 1 - Math.exp(-dt * 2.4));

		const v = dt > 0 ? (lastZ - z) / dt : 0;
		lastZ = z;
		mph += (Math.min(120, Math.abs(v) * 2.237 * 1.1) - mph) * (1 - Math.exp(-dt * 3.2));

		lat += Math.sin(t * 0.35) * 0.05;
		const rumble = Math.min(1, mph / 60);
		const crankTremor =
			igDt >= 0 && igDt < 0.55 ? Math.sin(igDt * 58) * 0.014 * (1 - igDt / 0.55) : 0;
		const pos = along(z, lat);
		camera.position.set(
			pos.x,
			EYE + Math.sin(t * 23) * 0.006 * rumble + Math.sin(t * 0.8) * 0.02 + crankTremor,
			pos.z
		);
		// lean with the bend, scaled by how fast we're taking it
		const lean = turnRate(z - 6) * 3.2 * Math.min(1, mph / 45);
		camera.rotation.set(
			pitch - pointerS.y * 0.06,
			yaw - pointerS.x * 0.1,
			lean - pointerS.x * 0.01 + Math.sin(t * 0.5) * 0.004
		);
		const fov = baseFov * (1 - zoom);
		if (Math.abs(camera.fov - fov) > 0.01) {
			camera.fov = fov;
			camera.updateProjectionMatrix();
		}
		// Keep the hood anchored steadily to the bottom edge regardless of FOV zoom or aspect
		const halfH = 1.65 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
		hood.position.y = -halfH * (camera.aspect < 0.8 ? 1.08 : 1.02);
		hood.rotation.z = -lean * 0.14;
		camera.getWorldDirection(camF);
		sky.position.copy(camera.position);

		// dawn + mood-reactive atmosphere
		const dawn = smoothstep(FINALE_STOP - 0.25, FINALE_STOP + 0.95, u);
		const fogC = fogScratch
			.copy(NIGHT_FOG)
			.lerp(moodColor, 0.065 * focus * (1 - dawn))
			.lerp(DAWN_FOG, dawn);
		(scene.fog as THREE.FogExp2).color.copy(fogC);
		(scene.fog as THREE.FogExp2).density = lerp(0.0095, 0.0055, dawn);
		skyMat.uniforms.uDawn.value = dawn;
		skyMat.uniforms.uTime.value = t;
		skyMat.uniforms.uFogColor.value.copy(fogC);
		roadU.uTime.value = t;
		roadU.uDawn.value = dawn;
		roadU.uCam.value.copy(camera.position);
		roadU.uCamF.value.copy(camF);
		roadU.uHeadlightPower.value = headlightPower * (1 - dawn * 0.55);
		hoodMat.uniforms.uAccent.value.copy(moodColor);
		hoodMat.uniforms.uDawn.value = dawn;
		hoodMat.uniforms.uHeadlight.value = headlightPower;
		hoodMat.uniforms.uRoadZ.value = z;
		const fogDensity = lerp(0.0095, 0.0055, dawn);
		world.update({
			cam: camera.position,
			camF,
			fog: fogC,
			density: fogDensity,
			dawn,
			time: t
		});
		ambience.update(dawn);
		city.update(t, dawn, fogC, fogDensity);
		vignettes.update(dawn);
		const nightVis = 1 - dawn * 0.85;
		chopperGroup.position.set(
			camera.position.x + Math.sin(t * 0.07) * 210,
			86 + Math.sin(t * 0.25) * 4,
			camera.position.z - 390
		);
		chopperRedMat.opacity = (0.3 + 0.7 * (Math.sin(t * 4.2) > 0.35 ? 1 : 0)) * nightVis;
		chopperWhiteMat.opacity = (Math.sin(t * 6.5 + 1.2) > 0.82 ? 1 : 0) * nightVis;
		roadU.uFogColor.value.copy(fogC);
		roadU.uFogDensity.value = fogDensity;
		roadU.uLampPower.value = 1 - dawn * 0.85;
		headMat.color.setRGB(4, 2.2, 0.9).multiplyScalar(1 - dawn * 0.8);
		haloMat.uniforms.uColor.value.setRGB(1.5, 0.72, 0.28).multiplyScalar(1 - dawn * 0.9);
		renderer.toneMappingExposure = lerp(1.02, 0.86, dawn);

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
		if (driveIn) {
			driveIn.update(t, dawn);
			applyNeon(
				driveIn.parts,
				1,
				Math.exp(-Math.pow(Math.abs(z - driveIn.dwellZ) * 0.006, 2)),
				t,
				77
			);
		}
		applyNeon(barParts, 1, Math.exp(-Math.pow(Math.max(0, 18 - z) * 0.01, 2)), t, 99);

		// traffic + proximity pulse for passing-car Doppler whoosh
		let passingCar = 0;
		for (const c of cars) {
			c.z += c.speed * dt;
			if (c.z > z + 10 || c.z < z - 520) c.z = z - 280 - Math.random() * 200;
			const p = along(c.z, -LANE_X);
			c.g.position.set(p.x, 0, p.z);
			c.g.rotation.y = p.heading;
			const prox = Math.exp(-Math.pow((c.z - z) / 16, 2));
			if (prox > passingCar) passingCar = prox;
		}

		const inTunnel = world.inTunnel(z, 2);
		rain.uniforms.uRain.value = 1 - smoothstep(0.06, 0.52, u);
		rain.uniforms.uWiper.value = wiperPhase;
		rain.uniforms.uWipeClear.value = wiperCleared;
		rain.uniforms.uTime.value = t;
		grade.uniforms.uTime.value = t;

		composer.render(dt);

		// Project the 3D Drive-In screen's 4 corners to a CSS matrix3d() so the YouTube embed fits inside it
		let driveInMatrix: string | null = null;
		if (driveIn && driveInFocus > 0.02) {
			camera.updateMatrixWorld();
			const cw = canvas.clientWidth || window.innerWidth;
			const ch = canvas.clientHeight || window.innerHeight;
			const pts: ScreenPoint[] = [];
			let valid = true;
			for (const corner of driveIn.corners) {
				tmpCorner.copy(corner).project(camera);
				if (tmpCorner.z < -1 || tmpCorner.z > 1) {
					valid = false;
					break;
				}
				pts.push([(tmpCorner.x * 0.5 + 0.5) * cw, (-tmpCorner.y * 0.5 + 0.5) * ch]);
			}
			if (valid && pts.length === 4) {
				driveInMatrix = quadToMatrix3d(
					DRIVEIN_EMBED_W,
					DRIVEIN_EMBED_H,
					pts as [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint]
				);
			}
		}

		// Active soundtrack index: switches to the next song the instant you pass the previous billboard
		let activeTrackIndex = signs.length > 0 ? signs.length - 1 : -1;
		for (let i = 0; i < signs.length; i++) {
			if (z > signs[i].z) {
				activeTrackIndex = i;
				break;
			}
		}

		opts.onFrame({
			progress,
			segment: u,
			focusIndex,
			activeTrackIndex,
			focus,
			mph,
			dawn,
			intro,
			driveIn: driveInFocus,
			driveInMatrix,
			inTunnel,
			passingCar,
			ignited: ignitionAt !== null
		});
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
			target = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
		},
		setPointer(x, y) {
			pointer.set(x, y);
		},
		triggerIgnition() {
			if (ignitionAt === null) {
				ignitionAt = (performance.now() - clock0) / 1000;
			}
		},
		resize: () => resize(false),
		dispose() {
			cancelAnimationFrame(raf);
			document.removeEventListener('visibilitychange', onVisibility);
			const disposedGeos = new Set<THREE.BufferGeometry>();
			const disposedMats = new Set<THREE.Material>();
			const disposedTexs = new Set<THREE.Texture>();
			scene.traverse((o) => {
				const mesh = o as THREE.Mesh;
				if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
					disposedGeos.add(mesh.geometry);
					mesh.geometry.dispose();
				}
				const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
				const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
				for (const mm of mats) {
					if (disposedMats.has(mm)) continue;
					disposedMats.add(mm);
					const map = (mm as THREE.MeshBasicMaterial).map;
					if (map && !disposedTexs.has(map)) {
						disposedTexs.add(map);
						map.dispose();
					}
					mm.dispose();
				}
			});
			for (const tex of signRes.texCache.values()) {
				if (!disposedTexs.has(tex)) {
					disposedTexs.add(tex);
					tex.dispose();
				}
			}
			signRes.texCache.clear();
			if (!disposedTexs.has(glow)) glow.dispose();
			if (!disposedMats.has(DARK)) DARK.dispose();
			if (!disposedMats.has(TRIM)) TRIM.dispose();
			driveIn?.dispose();
			bar.dispose();
			city.dispose();
			vignettes.dispose();
			for (const c of cars) c.dispose();
			carAssets.dispose();
			chopperRedMat.dispose();
			chopperWhiteMat.dispose();
			road.dispose();
			world.dispose();
			ambience.dispose();
			bloom.dispose();
			rain.dispose();
			outputPass.dispose();
			grade.dispose();
			composer.dispose();
			rt.dispose();
			renderer.dispose();
		}
	};
}
