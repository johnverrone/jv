/** Road layout shared by the page (scroll length, nav jumps) and the scene (camera stops). */

/** The drive-in lot sits in a longer stretch of road after this sign. */
export const DRIVEIN_AFTER = 8;

export const hasDriveIn = (trackCount: number, performance: unknown) =>
	!!performance && trackCount - 1 > DRIVEIN_AFTER;

/** Parked → one stop per sign (+ the drive-in) → sunrise. */
export const segmentCount = (trackCount: number, performance: unknown) =>
	trackCount + 1 + (hasDriveIn(trackCount, performance) ? 1 : 0);

/** Stop index (1..SEGMENTS-1) for a track at countdown index `roadIdx` (0 = last rank). */
export const stopForTrack = (roadIdx: number, showOnRoad: boolean) =>
	roadIdx + 1 + (showOnRoad && roadIdx > DRIVEIN_AFTER ? 1 : 0);

/** Stop index for the drive-in stop when present. */
export const driveInStop = () => DRIVEIN_AFTER + 2;
