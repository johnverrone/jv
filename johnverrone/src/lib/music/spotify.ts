/** Client-safe Spotify helpers (no secrets here). */

const ID = /^[0-9A-Za-z]{22}$/;

/**
 * Pull a track ID out of anything you'd paste: an open.spotify.com link (with or
 * without `intl-xx/` and `?si=`), a `spotify:track:` URI, or a bare ID.
 */
export function spotifyTrackId(input: string | undefined): string | null {
	if (!input) return null;
	const s = input.trim();
	if (ID.test(s)) return s;
	const uri = s.match(/^spotify:track:([0-9A-Za-z]{22})$/);
	if (uri) return uri[1];
	try {
		const url = new URL(s);
		if (!/(^|\.)spotify\.com$/.test(url.hostname)) return null;
		const m = url.pathname.match(/\/track\/([0-9A-Za-z]{22})(?:\/|$)/);
		return m ? m[1] : null;
	} catch {
		return null;
	}
}

/** What the page gets per track. Only what's displayed, nothing more. */
export interface SpotifyTrackMeta {
	id: string;
	uri: string;
	/** Link back to the track on Spotify (required attribution). */
	url: string;
	name: string;
	artists: { name: string; url?: string }[];
	album: { name: string; url?: string };
	/** Album art, shown unmodified with rounded corners. */
	cover?: { url: string; width: number; height: number };
	explicit: boolean;
}

/**
 * Sign-friendly title: drops "(with …)", "(feat. …)", "- with …" and "[From …]".
 * The featured artists are already in `artists`.
 */
export function shortTitle(name: string): string {
	return (
		name
			.replace(/\s*\[[^\]]*\]/g, '')
			.replace(/\s*\((?:with|feat\.?|ft\.?)\s[^)]*\)/gi, '')
			.replace(/\s+-\s+with\s.*$/i, '')
			.trim() || name
	);
}
