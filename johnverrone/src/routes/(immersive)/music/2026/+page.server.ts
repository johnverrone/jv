import { env } from '$env/dynamic/private';
import { music2026 } from '$lib/music/2026';
import { spotifyTrackId, type SpotifyTrackMeta } from '$lib/music/spotify';
import { createSpotify, spotifyConfigured, SpotifyError } from '$lib/server/spotify';
import type { PageServerLoad } from './$types';

/**
 * Live Spotify metadata (title, artists, album, cover, links) for every track
 * that has a `spotifyUrl`. The repo only holds IDs. Spotify stays the source of
 * truth, and the page falls back to the repo's placeholder text on any failure.
 */
export const load: PageServerLoad = async ({ setHeaders }) => {
	const creds = {
		SPOTIFY_CLIENT_ID: env.SPOTIFY_CLIENT_ID,
		SPOTIFY_CLIENT_SECRET: env.SPOTIFY_CLIENT_SECRET
	};
	const spotify: Record<number, SpotifyTrackMeta> = {};
	const ids = new Map<number, string>();
	for (const t of music2026.tracks) {
		const id = spotifyTrackId(t.spotifyUrl);
		if (id) ids.set(t.rank, id);
		else if (t.spotifyUrl) console.warn(`[music/2026] #${t.rank}: not a Spotify track link`);
	}
	if (ids.size === 0 || !spotifyConfigured(creds)) return { spotify };

	try {
		const results = await createSpotify(creds).tracks([...ids.values()]);
		for (const [rank, id] of ids) {
			const r = results.get(id);
			if (r instanceof SpotifyError) console.warn(`[music/2026] #${rank} ${id}: ${r.message}`);
			else if (r) spotify[rank] = r;
		}
	} catch (err) {
		console.warn(`[music/2026] Spotify unavailable: ${(err as Error).message}`);
	}

	// The HTML is public; let the edge reuse it briefly. Metadata is cached for 1h upstream.
	setHeaders({ 'cache-control': 'public, max-age=300' });
	return { spotify };
};
