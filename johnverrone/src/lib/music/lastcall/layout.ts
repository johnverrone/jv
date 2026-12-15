/** Road layout shared by the page (scroll length, nav jumps) and the scene (camera stops). */

export const hasDriveIn = (trackCount: number, performance: unknown) =>
	!!performance && trackCount > 0;

/** Parked → Drive-In (live performance, first stop) → one stop per song → sunrise. */
export const segmentCount = (trackCount: number, performance: unknown) =>
	trackCount + 1 + (hasDriveIn(trackCount, performance) ? 1 : 0);

/** Stop index for the drive-in stop (first stop right after leaving the bar). */
export const driveInStop = () => 1;

/** Stop index (1..SEGMENTS-1) for a track at countdown index `roadIdx` (0 = last rank). */
export const stopForTrack = (roadIdx: number, showOnRoad: boolean) =>
	roadIdx + 1 + (showOnRoad ? 1 : 0);

/** Virtual 16:9 pixel dimensions for the CSS-projected Drive-In YouTube screen. */
export const DRIVEIN_EMBED_W = 640;
export const DRIVEIN_EMBED_H = 360;
