import { json } from '@sveltejs/kit';
import { music2026 } from '$lib/music/2026';
import { resolvePreview } from '$lib/server/previews';
import type { RequestHandler } from './$types';

/**
 * On-demand single-track preview refresh endpoint.
 * Used as a silent recovery path if a signed Deezer preview URL expires mid-drive.
 */
export const GET: RequestHandler = async ({ url }) => {
	const rank = Number(url.searchParams.get('rank'));
	const track = Number.isInteger(rank) ? music2026.tracks.find((t) => t.rank === rank) : undefined;
	if (!track) {
		return json({ url: null }, { status: 404, headers: { 'cache-control': 'no-store' } });
	}
	const fresh = url.searchParams.get('fresh') === '1';
	const previewUrl = await resolvePreview(
		{
			rank: track.rank,
			title: track.title,
			artists: track.artists,
			overrideUrl: track.previewUrl
		},
		{ fresh }
	);
	return json(
		{ url: previewUrl },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
