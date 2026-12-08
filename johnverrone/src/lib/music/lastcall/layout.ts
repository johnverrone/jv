/** Road layout shared by the page (scroll length) and the scene (camera stops). */

/** The drive-in lot sits in a longer stretch of road after this sign. */
export const DRIVEIN_AFTER = 8;

export const hasDriveIn = (trackCount: number, performance: unknown) =>
	!!performance && trackCount - 1 > DRIVEIN_AFTER;

/** Parked → one stop per sign (+ the drive-in) → sunrise. */
export const segmentCount = (trackCount: number, performance: unknown) =>
	trackCount + 1 + (hasDriveIn(trackCount, performance) ? 1 : 0);
