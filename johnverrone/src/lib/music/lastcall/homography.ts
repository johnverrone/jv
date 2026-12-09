/**
 * Solves the 2D projective homography mapping a rectangle (0,0)-(w,h)
 * onto 4 arbitrary screen-space corners [TL, TR, BR, BL] and returns
 * a CSS `matrix3d(...)` string so HTML/iframes lock pixel-for-pixel
 * onto a 3D WebGL quad.
 */

export type ScreenPoint = [number, number];

export function quadToMatrix3d(
	w: number,
	h: number,
	corners: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint]
): string | null {
	const src: ScreenPoint[] = [
		[0, 0],
		[w, 0],
		[w, h],
		[0, h]
	];
	// Build 8x9 augmented matrix for Ah = b
	const A: number[][] = [];
	for (let i = 0; i < 4; i++) {
		const [sx, sy] = src[i];
		const [dx, dy] = corners[i];
		A.push([sx, sy, 1, 0, 0, 0, -sx * dx, -sy * dx, dx]);
		A.push([0, 0, 0, sx, sy, 1, -sx * dy, -sy * dy, dy]);
	}

	// Gaussian elimination with partial pivoting
	const n = 8;
	for (let col = 0; col < n; col++) {
		let pivot = col;
		let maxVal = Math.abs(A[col][col]);
		for (let row = col + 1; row < n; row++) {
			const v = Math.abs(A[row][col]);
			if (v > maxVal) {
				maxVal = v;
				pivot = row;
			}
		}
		if (maxVal < 1e-9) return null;
		if (pivot !== col) {
			const tmp = A[col];
			A[col] = A[pivot];
			A[pivot] = tmp;
		}
		const diag = A[col][col];
		for (let j = col; j <= n; j++) A[col][j] /= diag;
		for (let row = 0; row < n; row++) {
			if (row === col) continue;
			const factor = A[row][col];
			if (factor === 0) continue;
			for (let j = col; j <= n; j++) A[row][j] -= factor * A[col][j];
		}
	}

	const h0 = A[0][8];
	const h1 = A[1][8];
	const h2 = A[2][8];
	const h3 = A[3][8];
	const h4 = A[4][8];
	const h5 = A[5][8];
	const h6 = A[6][8];
	const h7 = A[7][8];

	const vals = [h0, h3, 0, h6, h1, h4, 0, h7, 0, 0, 1, 0, h2, h5, 0, 1];
	if (vals.some((v) => !Number.isFinite(v))) return null;
	return `matrix3d(${vals.map((v) => v.toFixed(7)).join(',')})`;
}
