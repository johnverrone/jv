import * as THREE from 'three';
import type { DriveIn } from '../2026';
import { along } from './curve';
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
	/** Terrain is flattened around this. */
	clearing: { x: number; z: number; r: number };
	parts: NeonPart[];
	update(t: number, dawn: number): void;
}

export function buildDriveIn(
	scene: THREE.Scene,
	show: DriveIn,
	centerZ: number,
	dark: THREE.Material
): DriveInScene {
	const LAT = -46;
	const c = along(centerZ, LAT);
	const lot = new THREE.Group();
	lot.position.set(c.x, 0, c.z);
	// face the screen back toward the road and the approaching car
	lot.rotation.y = c.heading + 0.9;
	scene.add(lot);

	/* screen */
	const W = 24;
	const H = 10.5;
	const screenMat = new THREE.ShaderMaterial({
		...screenShader,
		uniforms: THREE.UniformsUtils.clone(screenShader.uniforms),
		toneMapped: false
	});
	const screen = new THREE.Mesh(new THREE.PlaneGeometry(W, H), screenMat);
	screen.position.set(0, 3 + H / 2, -18);
	lot.add(screen);
	const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 1, H + 1, 0.5), dark);
	frame.position.set(0, 3 + H / 2, -18.3);
	lot.add(frame);
	for (const x of [-W / 2 + 2, 0, W / 2 - 2]) {
		const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.4, 0.5), dark);
		leg.position.set(x, 1.7, -18.4);
		lot.add(leg);
	}

	/* projection booth + beam */
	const booth = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3), dark);
	booth.position.set(0, 1.5, 12);
	lot.add(booth);
	const lens = new THREE.Mesh(
		new THREE.PlaneGeometry(0.5, 0.35),
		new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 7), toneMapped: false })
	);
	lens.position.set(0, 2.2, 10.48);
	lens.rotation.y = Math.PI;
	lot.add(lens);
	const from = new THREE.Vector3(0, 2.2, 10.4);
	const to = new THREE.Vector3(0, 3 + H / 2, -18);
	const len = from.distanceTo(to);
	const beamGeo = new THREE.CylinderGeometry(0.15, H * 0.62, len, 32, 1, true);
	beamGeo.rotateX(Math.PI / 2);
	const beamMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(0.32, 0.34, 0.5),
		transparent: true,
		opacity: 0.09,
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

	/* parked cars facing the screen */
	const tail = new THREE.MeshBasicMaterial({
		color: new THREE.Color(0.9, 0.05, 0.06),
		toneMapped: false
	});
	for (const [row, z] of [-4, 5].entries()) {
		for (let x = -12; x <= 12; x += 6) {
			const jitter = Math.sin(x * 3.1 + row) * 0.6;
			const car = new THREE.Group();
			const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.4), dark);
			body.position.y = 0.56;
			const cab = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 2.1), dark);
			cab.position.set(0, 1.14, 0.25);
			const glass = new THREE.Mesh(
				new THREE.PlaneGeometry(1.42, 0.36),
				new THREE.MeshBasicMaterial({ color: 0x1a1428 })
			);
			glass.position.set(0, 1.15, 1.31);
			car.add(body, cab, glass);
			if ((x + row * 6) % 12 === 0) {
				for (const s of [-0.68, 0.68]) {
					const l = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.05), tail);
					l.position.set(s, 0.7, 2.22);
					car.add(l);
				}
			}
			car.position.set(x + jitter, 0, z + jitter * 0.5);
			car.rotation.y = jitter * 0.05;
			lot.add(car);
		}
	}

	/* marquee by the road */
	const parts: NeonPart[] = [];
	const mz = centerZ + 55;
	const m = along(mz, -9.5);
	const marquee = new THREE.Group();
	marquee.position.set(m.x, 0, m.z);
	marquee.rotation.y = m.heading + 0.45;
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

	return {
		dwellZ: centerZ + 38,
		screen: screenWorld,
		clearing: { x: c.x, z: c.z, r: 34 },
		parts,
		update(t, dawn) {
			screenMat.uniforms.uTime.value = t;
			screenMat.uniforms.uPower.value = 1 - dawn * 0.5;
		}
	};
}
