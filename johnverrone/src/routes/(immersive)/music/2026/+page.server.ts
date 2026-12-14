import { env } from '$env/dynamic/private';
import { music2026 } from '$lib/music/2026';
import { shortTitle, spotifyTrackId, type SpotifyTrackMeta } from '$lib/music/spotify';
import { resolvePreviews } from '$lib/server/previews';
import { createSpotify, spotifyConfigured, SpotifyError } from '$lib/server/spotify';
import type { PageServerLoad } from './$types';

/**
 * Live Spotify metadata (title, artists, album, cover, links) plus official 30s
 * preview URLs (iTunes / Deezer) so mobile Cruise Control can autoplay reliably
 * through a single same-origin `<audio>` element.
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

	if (ids.size > 0 && spotifyConfigured(creds)) {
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
	}

	// Resolve official 30s preview streams for mobile autoplay using the live Spotify names when available
	const previews = await resolvePreviews(
		music2026.tracks.map((t) => {
			const m = spotify[t.rank];
			return {
				rank: t.rank,
				title: m ? shortTitle(m.name) : t.title,
				artists: m ? m.artists.map((a) => a.name) : t.artists,
				overrideUrl: t.previewUrl
			};
		})
	);

	// Never cache the SSR HTML document across deploys: Cloudflare Workers replaces
	// hashed `/_app/immutable/*` bundles on each deploy, so cached HTML triggers 404
	// hydration failures. Spotify & preview lookups stay fast via `caches.default`.
	setHeaders({ 'cache-control': 'no-store' });
	return { spotify, previews };
};
