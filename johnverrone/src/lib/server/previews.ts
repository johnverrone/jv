/**
 * Server-side 30s audio preview resolver for mobile autoplay.
 *
 * iOS WebKit blocks programmatic `loadUri() → play()` inside cross-origin Spotify
 * iframes during scroll/Cruise. Fetching official 30-second previews from the
 * Apple iTunes Search API (with Deezer public search fallback) lets mobile play
 * through a single same-origin unlocked `<audio>` element with zero tap friction.
 *
 * Results are cached in Cloudflare's edge cache (and in-memory in dev) for 6h.
 */

const ITUNES_TTL = 6 * 60 * 60;
/** Deezer preview URLs carry a short-lived signed `hdnea=exp=` token (~15m). */
const DEEZER_TTL = 8 * 60;
const TIMEOUT_MS = 3500;

const edgeCache = (): Cache | undefined =>
	typeof caches !== 'undefined' && 'default' in caches
		? (caches as unknown as { default: Cache }).default
		: undefined;

/** Dev in-memory cache so reloads don't re-hit iTunes/Deezer. */
const memCache = new Map<string, { url: string | null; expiresAt: number }>();

const norm = (s: string) =>
	s
		.toLowerCase()
		.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

const tokens = (s: string) => new Set(norm(s).split(' ').filter(Boolean));

function overlapScore(a: string, b: string): number {
	const na = norm(a);
	const nb = norm(b);
	if (!na || !nb) return 0;
	if (na === nb) return 1;
	if (na.includes(nb) || nb.includes(na)) return 0.85;
	const ta = tokens(a);
	const tb = tokens(b);
	let hits = 0;
	for (const w of ta) if (tb.has(w)) hits++;
	return hits / Math.max(ta.size, tb.size, 1);
}

/** Reject karaoke / instrumental / tribute covers unless the original asks for them. */
function isSuspiciousCover(candidateTitle: string, candidateArtist: string, wantTitle: string): boolean {
	const hay = `${candidateTitle} ${candidateArtist}`.toLowerCase();
	const want = wantTitle.toLowerCase();
	for (const bad of ['karaoke', 'tribute', 'lullaby', '8-bit', 'piano version', 'ringtone']) {
		if (hay.includes(bad) && !want.includes(bad)) return true;
	}
	return false;
}

async function fetchJson<T>(url: string): Promise<T | null> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		const res = await fetch(url, { signal: ctrl.signal });
		if (!res.ok) return null;
		return (await res.json()) as T;
	} catch {
		return null;
	} finally {
		clearTimeout(t);
	}
}

interface ITunesResult {
	trackName?: string;
	artistName?: string;
	previewUrl?: string;
}

async function lookupItunes(title: string, artists: string[]): Promise<string | null> {
	const primaryArtist = artists[0] ?? '';
	const term = `${title} ${primaryArtist}`.trim();
	const data = await fetchJson<{ results?: ITunesResult[] }>(
		`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=8&country=US`
	);
	const items = data?.results ?? [];
	let bestUrl: string | null = null;
	let bestScore = 0;
	for (const item of items) {
		if (!item.previewUrl || !item.trackName || !item.artistName) continue;
		if (isSuspiciousCover(item.trackName, item.artistName, title)) continue;
		const titleScore = overlapScore(item.trackName, title);
		const artistScore = Math.max(...artists.map((a) => overlapScore(item.artistName!, a)), 0);
		const score = titleScore * 0.65 + artistScore * 0.35;
		if (titleScore >= 0.45 && artistScore >= 0.35 && score > bestScore) {
			bestScore = score;
			bestUrl = item.previewUrl;
		}
	}
	return bestUrl;
}

interface DeezerResult {
	title?: string;
	title_short?: string;
	artist?: { name?: string };
	preview?: string;
}

async function lookupDeezer(title: string, artists: string[]): Promise<string | null> {
	const primaryArtist = artists[0] ?? '';
	const q = `${title} ${primaryArtist}`.trim();
	const data = await fetchJson<{ data?: DeezerResult[] }>(
		`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=6`
	);
	const items = data?.data ?? [];
	let bestUrl: string | null = null;
	let bestScore = 0;
	for (const item of items) {
		const candTitle = item.title_short || item.title || '';
		const candArtist = item.artist?.name || '';
		if (!item.preview || !candTitle || !candArtist) continue;
		if (isSuspiciousCover(candTitle, candArtist, title)) continue;
		const titleScore = overlapScore(candTitle, title);
		const artistScore = Math.max(...artists.map((a) => overlapScore(candArtist, a)), 0);
		const score = titleScore * 0.65 + artistScore * 0.35;
		if (titleScore >= 0.45 && artistScore >= 0.35 && score > bestScore) {
			bestScore = score;
			bestUrl = item.preview;
		}
	}
	return bestUrl;
}

export interface PreviewQuery {
	rank: number;
	title: string;
	artists: string[];
	overrideUrl?: string;
}

async function resolveOne(q: PreviewQuery): Promise<string | null> {
	if (q.overrideUrl) return q.overrideUrl;
	const cacheId = `${norm(q.title)}::${norm(q.artists[0] ?? '')}`;
	const now = Date.now();
	const mem = memCache.get(cacheId);
	if (mem && mem.expiresAt > now) return mem.url;

	const cache = edgeCache();
	const cacheKey = new Request(`https://preview-cache.johnverrone.com/v1/${encodeURIComponent(cacheId)}`);
	try {
		const hit = await cache?.match(cacheKey);
		if (hit) {
			const body = (await hit.json()) as { url: string | null };
			const hitTtl = body.url && body.url.includes('hdnea=') ? DEEZER_TTL : ITUNES_TTL;
			memCache.set(cacheId, { url: body.url, expiresAt: now + hitTtl * 1000 });
			return body.url;
		}
	} catch {
		// ignore edge cache read error
	}

	const url = (await lookupItunes(q.title, q.artists)) ?? (await lookupDeezer(q.title, q.artists));
	const ttl = url && url.includes('hdnea=') ? DEEZER_TTL : ITUNES_TTL;
	memCache.set(cacheId, { url, expiresAt: now + ttl * 1000 });
	try {
		await cache?.put(
			cacheKey,
			new Response(JSON.stringify({ url }), {
				headers: {
					'Content-Type': 'application/json',
					'Cache-Control': `public, max-age=${ttl}`
				}
			})
		);
	} catch {
		// ignore edge cache write error
	}
	return url;
}

/** Resolve official 30s preview URLs for a list of tracks with bounded concurrency. */
export async function resolvePreviews(
	queries: PreviewQuery[],
	concurrency = 5
): Promise<Record<number, string>> {
	const out: Record<number, string> = {};
	const queue = [...queries];
	await Promise.all(
		Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
			for (let item = queue.shift(); item; item = queue.shift()) {
				const url = await resolveOne(item);
				if (url) out[item.rank] = url;
			}
		})
	);
	return out;
}
