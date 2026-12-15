/**
 * The road's centerline. The ground stays a flat plane so the wet-road
 * reflection (a planar Reflector) keeps working; the road bends left/right.
 *
 * cx(z) is the centerline's x at depth z (we drive toward -z). The same
 * formula is mirrored in GLSL so the road shader can paint lanes in road
 * space. Keep the two in sync.
 */

export const START_Z = 34;

const A1 = 34;
const K1 = (2 * Math.PI) / 520;
const A2 = 10;
const K2 = (2 * Math.PI) / 220;
const P2 = 1.3;

/** Straight out of the bar, and straight into the sunrise. */
const ENV_IN_A = START_Z - 40;
const ENV_IN_B = START_Z - 200;
let envOutA = -1020;
let envOutB = -1260;

export function setEnding(z: number) {
	envOutA = z + 320;
	envOutB = z + 80;
}

const ss = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

export function cx(z: number) {
	const env = ss(ENV_IN_A, ENV_IN_B, z) * ss(envOutB, envOutA, z);
	const s = z - START_Z;
	return env * (A1 * Math.sin(K1 * s) + A2 * Math.sin(K2 * s + P2));
}

export interface RoadFrame {
	x: number;
	z: number;
	/** Unit right vector (xz). */
	rx: number;
	rz: number;
	/** Unit forward (direction of travel, xz). */
	fx: number;
	fz: number;
	/** Camera/object yaw that faces down the road. */
	heading: number;
}

export function frameAt(z: number): RoadFrame {
	const e = 0.5;
	const s = (cx(z - e) - cx(z + e)) / (2 * e);
	const n = Math.hypot(s, 1);
	const fx = s / n;
	const fz = -1 / n;
	return { x: cx(z), z, rx: -fz, rz: fx, fx, fz, heading: -Math.atan(s) };
}

/** World position `lat` meters right of the centerline at depth z. */
export function along(z: number, lat: number) {
	const f = frameAt(z);
	return { x: f.x + f.rx * lat, z: f.z + f.rz * lat, heading: f.heading };
}

/** Signed turn rate (rad/m). Negative = turning right. */
export function turnRate(z: number) {
	return (frameAt(z - 1).heading - frameAt(z + 1).heading) / 2;
}

export const curveGLSL = () => /* glsl */ `
float roadX(float z){
	float a = clamp((z - ${ENV_IN_A.toFixed(2)}) / (${(ENV_IN_B - ENV_IN_A).toFixed(2)}), 0.0, 1.0);
	float b = clamp((z - ${envOutB.toFixed(2)}) / (${(envOutA - envOutB).toFixed(2)}), 0.0, 1.0);
	float env = a*a*(3.0-2.0*a) * b*b*(3.0-2.0*b);
	float s = z - ${START_Z.toFixed(2)};
	return env * (${A1.toFixed(2)} * sin(${K1.toFixed(6)} * s) + ${A2.toFixed(2)} * sin(${K2.toFixed(6)} * s + ${P2.toFixed(2)}));
}
`;
