import { describe, expect, it } from 'vitest';
import { quadToMatrix3d } from './homography';
import { driveInStop, hasDriveIn, segmentCount, stopForTrack } from './layout';

describe('lastcall layout', () => {
	it('places Drive-In at stop 1 and shifts tracks accordingly', () => {
		expect(hasDriveIn(22, { title: 'Bieberchella' })).toBe(true);
		expect(hasDriveIn(22, undefined)).toBe(false);
		expect(driveInStop()).toBe(1);
		expect(segmentCount(22, { title: 'Bieberchella' })).toBe(24);
		expect(segmentCount(22, undefined)).toBe(23);
		expect(stopForTrack(0, true)).toBe(2);
		expect(stopForTrack(21, true)).toBe(23);
		expect(stopForTrack(0, false)).toBe(1);
	});
});

describe('quadToMatrix3d', () => {
	it('produces an identity matrix3d for an axis-aligned rectangle', () => {
		const m = quadToMatrix3d(640, 360, [
			[0, 0],
			[640, 0],
			[640, 360],
			[0, 360]
		]);
		expect(m).not.toBeNull();
		const nums = m!
			.replace(/^matrix3d\(|\)$/g, '')
			.split(',')
			.map(Number);
		expect(nums).toHaveLength(16);
		expect(nums[0]).toBeCloseTo(1, 5);
		expect(nums[5]).toBeCloseTo(1, 5);
		expect(nums[10]).toBeCloseTo(1, 5);
		expect(nums[15]).toBeCloseTo(1, 5);
		expect(nums[12]).toBeCloseTo(0, 5);
		expect(nums[13]).toBeCloseTo(0, 5);
	});

	it('solves a perspective trapezoid cleanly', () => {
		const m = quadToMatrix3d(640, 360, [
			[120, 80],
			[700, 95],
			[680, 440],
			[140, 420]
		]);
		expect(m).toMatch(/^matrix3d\(/);
	});

	it('returns null for a degenerate collapsed quad', () => {
		const m = quadToMatrix3d(640, 360, [
			[100, 100],
			[100, 100],
			[100, 100],
			[100, 100]
		]);
		expect(m).toBeNull();
	});
});
