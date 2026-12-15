import * as THREE from 'three';
import type { DriveIn } from '../2026';
import { along } from './curve';
import { buildParkedCars, type CarAssets, type ParkedCarSpec } from './models';
import { neonMat, neonStrokes, neonText, type NeonPart } from './neon';
import { FONTS } from './textures';

/**
 * The drive-in where the favorite live performance plays. The screen in the
 * world is an abstract projector-lit concert (the real video can't be drawn
 * into WebGL); the YouTube embed opens in the HTML overlay when you pull in.
 */

const screenShader = {
	uniforms: { uTime: { value: 0 }, uPower: { value: 1 } },
	vertexShader: /* glsl */ `
		varying vec2 vUv;
		void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
	`,
	fragmentShader: /* glsl */ `
		uniform float uTime, uPower;
		varying vec2 vUv;
		float h(float x){ return fract(sin(x*127.1)*43758.5453); }
		float n1(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i+1.0), f*f*(3.0-2.0*f)); }
		void main(){
			vec2 uv = vUv;
			float t = uTime;
			vec2 q = vec2((uv.x - 0.5) * 24.0/10.5, uv.y);

			vec3 col = mix(vec3(0.18, 0.05, 0.32), vec3(0.02, 0.02, 0.08), uv.y);
			for (int i = 0; i < 5; i++){
				float fi = float(i);
				vec2 src = vec2(-0.9 + fi*0.45, 1.08);
				vec2 d = q - src;
				float ang = atan(d.x, -d.y) - 0.45*sin(t*(0.5 + fi*0.17) + fi*1.7);
				float beam = smoothstep(0.1, 0.0, abs(ang)) * smoothstep(1.3, 0.1, length(d));
				vec3 c = i == 0 ? vec3(1.0, 0.25, 0.75) : i == 1 ? vec3(0.25, 0.6, 1.0) : i == 2 ? vec3(1.0, 0.75, 0.3) : i == 3 ? vec3(0.65, 0.3, 1.0) : vec3(0.3, 1.0, 0.8);
				col += c * beam * (0.6 + 0.4*n1(t*3.0 + fi*9.0));
			}
			// backlight bloom behind the performer
			col += vec3(1.0, 0.6, 0.9) * exp(-pow(length((q - vec2(0.0, 0.3))*vec2(1.0, 1.6)), 2.0) * 9.0) * 0.9;

			// stage
			col = mix(col, vec3(0.012, 0.01, 0.02), step(uv.y, 0.2));
			// performer: one small silhouette, center stage
			vec2 p = q - vec2(0.0, 0.2);
			float body = step(abs(p.x), 0.032) * step(0.0, p.y) * step(p.y, 0.15);
			float head = step(length(p - vec2(0.0, 0.18)), 0.028);
			float arm = step(abs(p.y - 0.13 - p.x*0.9), 0.012) * step(0.0, p.x) * step(p.x, 0.09);
			col = mix(col, vec3(0.01), max(max(body, head), arm));

			// crowd heads and shoulders across the bottom
			float hx = fract(q.x*7.0 + 0.3*h(floor(q.x*7.0))) - 0.5;
			float hy = uv.y - 0.095 - 0.02*h(floor(q.x*7.0) + 3.0);
			float crowd = max(step(length(vec2(hx, hy*1.6)), 0.24/7.0*3.0), step(uv.y, 0.075));
			float hands = step(abs(hx), 0.03) * step(uv.y, 0.17 + 0.04*h(floor(q.x*7.0)+7.0)) * step(0.65, h(floor(q.x*7.0) + floor(t*0.7)));
			col = mix(col, vec3(0.005), max(crowd, hands));
			// phone lights
			vec2 g = vec2(q.x*30.0, uv.y*30.0);
			float ph = step(0.93, h(floor(g.x) + floor(g.y)*57.0)) * step(uv.y, 0.17) * step(0.09, uv.y);
			ph *= step(length(fract(g) - 0.5), 0.18) * (0.5 + 0.5*sin(t*3.0 + floor(g.x)));
			col += vec3(1.0, 0.95, 0.85) * ph * 1.2;

			col *= 0.9 + 0.1*n1(t*22.0);
			col *= 0.94 + 0.06*sin(uv.y*420.0);
			gl_FragColor = vec4(col * uPower * 1.7, 1.0);
		}
	`
};

export interface DriveInScene {
	/** Camera stop for the drive-in. */
	dwellZ: number;
	/** World position of the screen center, for the camera to look at. */
	screen: THREE.Vector3;
	/** World-space 4 corners [TL, TR, BR, BL] of the 16:9 screen quad for CSS projection. */
	corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
	/** Terrain is flattened around this. */
	clearing: { x: number; z: number; r: number };
	/** Keeps hills, palms, and chevrons clear around the roadside marquee sign. */
	marqueeClearing: { x: number; z: number; r: number };
	marqueeNoChevron: { z: number; side: number };
	parts: NeonPart[];
	update(t: number, dawn: number): void;
	dispose(): void;
}

export function buildDriveIn(
	scene: THREE.Scene,
	show: DriveIn,
	centerZ: number,
	dark: THREE.Material,
	carAssets: CarAssets,
	glow: THREE.Texture,
	laneX = 1.9
): DriveInScene {
	const dwellZ = centerZ + 28;
	const LAT = -23;
	const c = along(centerZ, LAT);
	const viewer = along(dwellZ, laneX);
	const lot = new THREE.Group();
	lot.position.set(c.x, 0, c.z);
	// Orient the drive-in screen directly toward the car at the dwell stop for crisp video viewing
	lot.rotation.y = Math.atan2(viewer.x - c.x, viewer.z - c.z);
	scene.add(lot);

	/* 16:9 cinema screen */
	const W = 22.4;
	const H = 12.6;
	const screenY = 2.8 + H / 2;
	const screenZ = -12;
	const screenMat = new THREE.ShaderMaterial({
		...screenShader,
		uniforms: THREE.UniformsUtils.clone(screenShader.uniforms),
		toneMapped: false
	});
	const screen = new THREE.Mesh(new THREE.PlaneGeometry(W, H), screenMat);
	screen.position.set(0, screenY, screenZ);
	lot.add(screen);
	const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 1.1, H + 1.1, 0.55), dark);
	frame.position.set(0, screenY, screenZ - 0.32);
	lot.add(frame);
	// Neon perimeter glow framing the cinema screen
	const borderMat = neonMat(0xff3d9a);
	const bw = W / 2 + 0.35;
	const bh = H / 2 + 0.35;
	const border = neonStrokes(
		[
			{
				pts: [
					[-bw, -bh],
					[bw, -bh],
					[bw, bh],
					[-bw, bh]
				],
				closed: true
			}
		],
		borderMat,
		0.075
	);
	border.position.set(0, screenY, screenZ + 0.08);
	lot.add(border);
	for (const x of [-W / 2 + 2.2, 0, W / 2 - 2.2]) {
		const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.2, 0.55), dark);
		leg.position.set(x, 1.5, screenZ - 0.4);
		lot.add(leg);
	}

	/* projection booth + neon roof trim + beam (offset to the side so it never blocks the screen) */
	const boothX = -11.5;
	const boothZ = 10;
	const booth = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.9, 3.2), dark);
	booth.position.set(boothX, 1.45, boothZ);
	lot.add(booth);
	const boothTrimMat = neonMat(0x22e4ff);
	const boothTrim = new THREE.Mesh(new THREE.BoxGeometry(3.96, 0.1, 3.36), boothTrimMat);
	boothTrim.position.set(boothX, 2.86, boothZ);
	lot.add(boothTrim);
	const lens = new THREE.Mesh(
		new THREE.PlaneGeometry(0.5, 0.35),
		new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 6), toneMapped: false })
	);
	lens.position.set(boothX + 1.2, 2.1, boothZ - 1.52);
	lens.rotation.y = Math.PI + 0.42;
	lot.add(lens);
	const from = new THREE.Vector3(boothX + 1.2, 2.1, boothZ - 1.5);
	const to = new THREE.Vector3(0, screenY, screenZ);
	const len = from.distanceTo(to);
	const beamGeo = new THREE.CylinderGeometry(0.15, H * 0.48, len, 28, 1, true);
	beamGeo.rotateX(Math.PI / 2);
	const beamMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(0.32, 0.34, 0.5),
		transparent: true,
		opacity: 0.07,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		side: THREE.DoubleSide,
		toneMapped: false,
		fog: false
	});
	const beam = new THREE.Mesh(beamGeo, beamMat);
	beam.position.copy(from).lerp(to, 0.5);
	lot.add(beam);
	lot.updateMatrixWorld(true);
	beam.lookAt(lot.localToWorld(from.clone()));

	/* Instanced sculpted retro coupes facing the screen (-Z) + retro drive-in speaker posts */
	const carSpecs: ParkedCarSpec[] = [];
	const speakerMats: THREE.Matrix4[] = [];
	const sm = new THREE.Matrix4();
	const sq = new THREE.Quaternion();
	const sv = new THREE.Vector3();
	const sOne = new THREE.Vector3(1, 1, 1);
	const TINTS = [0x110e1c, 0x1a1024, 0x0c1622, 0x1e1318];
	const GLOWS = [0xff2e88, 0x22e4ff, 0xa95cff];
	let idx = 0;
	for (const [row, z] of [-2, 6].entries()) {
		for (let x = -10; x <= 10; x += 5.5) {
			if (row === 1 && x < -7) continue;
			const jitter = Math.sin(x * 3.1 + row) * 0.5;
			const cx = x + jitter;
			const cz = z + jitter * 0.45;
			carSpecs.push({
				x: cx,
				z: cz,
				rotY: Math.PI + jitter * 0.05,
				taillights: (Math.round(x) + row * 5) % 2 === 0,
				underglow: idx % 3 === 0 ? GLOWS[idx % GLOWS.length] : undefined,
				tint: TINTS[idx % TINTS.length]
			});
			sm.compose(sv.set(cx - 1.55, 0.65, cz - 0.6), sq, sOne);
			speakerMats.push(sm.clone());
			idx++;
		}
	}
	const parkedFleet = buildParkedCars(lot, carAssets, carSpecs, glow);
	const postGeo = new THREE.CylinderGeometry(0.04, 0.05, 1.3, 6);
	const speakerPosts = new THREE.InstancedMesh(postGeo, dark, Math.max(1, speakerMats.length));
	speakerMats.forEach((mm, i) => speakerPosts.setMatrixAt(i, mm));
	speakerPosts.instanceMatrix.needsUpdate = true;
	lot.add(speakerPosts);

	/* marquee by the road right before you pull up */
	const parts: NeonPart[] = [
		{ mat: borderMat, base: new THREE.Color(0xff3d9a), gain: 1.15 },
		{ mat: boothTrimMat, base: new THREE.Color(0x22e4ff), gain: 1.5 }
	];
	const mz = dwellZ + 18;
	const m = along(mz, 10.2);
	const marquee = new THREE.Group();
	marquee.position.set(m.x, 0, m.z);
	marquee.rotation.y = m.heading - 0.35;
	const board = new THREE.Mesh(new THREE.BoxGeometry(7.4, 3.6, 0.3), dark);
	board.position.y = 6.2;
	const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 4.4, 8), dark);
	pole.position.set(0, 2.2, -0.2);
	marquee.add(board, pole);
	const amber = 0xffb13b;
	const pink = 0xff2e88;
	const cyan = 0x22e4ff;
	const head = neonText('DRIVE-IN', amber, {
		font: FONTS.display,
		size: 90,
		scale: 0.0075,
		maxW: 6.4,
		tracking: 10
	});
	head.mesh.position.set(0, 7.35, 0.2);
	const name = neonText(show.title, pink, {
		font: FONTS.neon,
		size: 150,
		scale: 0.0058,
		maxW: 6.6
	});
	name.mesh.position.set(0, 6.15, 0.2);
	const when = neonText('TONIGHT ONLY', cyan, {
		font: FONTS.display,
		size: 70,
		scale: 0.0042,
		maxW: 4,
		tracking: 8
	});
	when.mesh.position.set(0, 4.95, 0.2);
	marquee.add(head.mesh, name.mesh, when.mesh);
	const arrowMat = neonMat(amber);
	const arrow = neonStrokes(
		[
			{
				pts: [
					[3.2, 0],
					[-3.2, 0]
				]
			},
			{
				pts: [
					[-2.4, 0.7],
					[-3.2, 0],
					[-2.4, -0.7]
				]
			}
		],
		arrowMat,
		0.07
	);
	arrow.position.set(0, 8.9, 0.1);
	marquee.add(arrow);
	parts.push(
		{ mat: head.mat, base: new THREE.Color(amber), gain: 2.2 },
		{ mat: name.mat, base: new THREE.Color(pink), gain: 2.4 },
		{ mat: when.mat, base: new THREE.Color(cyan), gain: 1.8, glitch: true },
		{ mat: arrowMat, base: new THREE.Color(amber), gain: 2.0 }
	);
	scene.add(marquee);

	lot.updateMatrixWorld(true);
	const screenWorld = screen.getWorldPosition(new THREE.Vector3());
	// World-space corners [TL, TR, BR, BL] of the 16:9 screen quad
	const corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
		screen.localToWorld(new THREE.Vector3(-W / 2, H / 2, 0.04)),
		screen.localToWorld(new THREE.Vector3(W / 2, H / 2, 0.04)),
		screen.localToWorld(new THREE.Vector3(W / 2, -H / 2, 0.04)),
		screen.localToWorld(new THREE.Vector3(-W / 2, -H / 2, 0.04))
	];

	return {
		dwellZ,
		screen: screenWorld,
		corners,
		clearing: { x: c.x, z: c.z, r: 34 },
		marqueeClearing: { x: m.x, z: m.z, r: 16 },
		marqueeNoChevron: { z: mz, side: 1 },
		parts,
		update(t, dawn) {
			screenMat.uniforms.uTime.value = t;
			screenMat.uniforms.uPower.value = 1 - dawn * 0.5;
		},
		dispose() {
			parkedFleet.dispose();
			postGeo.dispose();
		}
	};
}
