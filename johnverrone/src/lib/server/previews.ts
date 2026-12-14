/**
 * Server-side 30s audio preview resolver for seamless autoplay across mobile & web.
 *
 * iOS WebKit blocks programmatic `loadUri() → play()` inside cross-origin Spotify
 * iframes during scroll/Cruise. Fetching official 30-second previews from the
 * Apple iTunes Search API (with Deezer public search fallback) lets the custom
 * dual-deck `<audio>` player run with zero tap friction.
 *
 * Results are cached in Cloudflare's edge cache (and in-memory in dev).
 * Negative (`null`) lookups are never edge-cached so transient upstream blips
 * recover quickly.
 */

const ITUNES_TTL = 6 * 60 * 60;
/** Deezer preview URLs carry a short-lived signed `hdnea=exp=` token (~15m). */
const DEEZER_TTL = 4 * 60;
/** Brief in-memory negative TTL so transient failures don't silence a track for hours. */
const NEGATIVE_TTL = 45;
const TIMEOUT_MS = 3500;

const edgeCache = (): Cache | undefined =>
	typeof caches !== 'undefined' && 'default' in caches
		? (caches as unknown as { default: Cache }).default
		: undefined;

/** Dev/isolate in-memory cache so reloads don't re-hit iTunes/Deezer. */
const memCache = new Map<string, { url: string | null; expiresAt: number }>();
/** Deduplicates concurrent lookups for the same track on a cold isolate. */
const inFlight = new Map<string, Promise<string | null>>();

export function resetPreviewCache() {
	memCache.clear();
	inFlight.clear();
}

export const norm = (s: string) =>
	s
		.toLowerCase()
		.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

const tokens = (s: string) => new Set(norm(s).split(' ').filter(Boolean));

export function overlapScore(a: string, b: string): number {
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
export function isSuspiciousCover(
	candidateTitle: string,
	candidateArtist: string,
	wantTitle: string
): boolean {
	const hay = `${candidateTitle} ${candidateArtist}`.toLowerCase();
	const want = wantTitle.toLowerCase();
	for (const bad of ['karaoke', 'tribute', 'lullaby', '8-bit', 'piano version', 'ringtone']) {
		if (hay.includes(bad) && !want.includes(bad)) return true;
	}
	return false;
}

const ALT_VARIANT_RE =
	/\b(remix|reimagined|acoustic|stripped|live|sped up|slowed|instrumental|demo|nightcore|lo-?fi)\b/i;

/** Deprioritize unsolicited remixes / reimagined / acoustic / live versions when the studio original exists. */
export function isAlternateVariant(candidateTitle: string, wantTitle: string): boolean {
	return ALT_VARIANT_RE.test(candidateTitle) && !ALT_VARIANT_RE.test(wantTitle);
}

function scoreCandidate(
	candTitle: string,
	candArtist: string,
	wantTitle: string,
	wantArtists: string[],
	rawCandTitle = candTitle
): number {
	if (isSuspiciousCover(rawCandTitle, candArtist, wantTitle)) return 0;
	const titleScore = overlapScore(candTitle, wantTitle);
	const artistScores = wantArtists.map((a) => overlapScore(candArtist, a));
	const combinedArtistScore =
		wantArtists.length > 1 ? overlapScore(candArtist, wantArtists.join(' ')) : 0;
	const artistScore = Math.max(combinedArtistScore, ...artistScores, 0);
	if (titleScore < 0.7 || artistScore < 0.45) return 0;

	let score = titleScore * 0.65 + artistScore * 0.35;
	if (wantArtists.length > 1) {
		// Small tiebreaker when a candidate credits multiple requested artists (e.g. "The Maine & Beach Weather")
		const avgArtist = artistScores.reduce((s, v) => s + v, 0) / artistScores.length;
		score += Math.max(avgArtist, combinedArtistScore) * 0.08;
	}
	if (isAlternateVariant(rawCandTitle, wantTitle)) {
		score -= 0.25;
	}
	return score;
}

/** Defense-in-depth: only accept strict HTTPS preview stream URLs. */
export function sanitizePreviewUrl(raw: string | undefined | null): string | null {
	if (!raw) return null;
	try {
		const u = new URL(raw);
		return u.protocol === 'https:' ? u.toString() : null;
	} catch {
		return null;
	}
}

export interface PreviewDeps {
	fetch?: typeof fetch;
	cache?: Cache | null;
	now?: () => number;
}

async function fetchJson<T>(url: string, doFetch: typeof fetch): Promise<T | null> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		const res = await doFetch(url, { signal: ctrl.signal });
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

async function lookupItunes(
	title: string,
	artists: string[],
	doFetch: typeof fetch
): Promise<string | null> {
	const primaryArtist = artists[0] ?? '';
	const term = `${title} ${primaryArtist}`.trim();
	const data = await fetchJson<{ results?: ITunesResult[] }>(
		`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=8&country=US`,
		doFetch
	);
	const items = data?.results ?? [];
	let bestUrl: string | null = null;
	let bestScore = 0;
	for (const item of items) {
		const safeUrl = sanitizePreviewUrl(item.previewUrl);
		if (!safeUrl || !item.trackName || !item.artistName) continue;
		const score = scoreCandidate(item.trackName, item.artistName, title, artists);
		if (score > bestScore) {
			bestScore = score;
			bestUrl = safeUrl;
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

async function lookupDeezer(
	title: string,
	artists: string[],
	doFetch: typeof fetch
): Promise<string | null> {
	const primaryArtist = artists[0] ?? '';
	const q = `${title} ${primaryArtist}`.trim();
	const data = await fetchJson<{ data?: DeezerResult[] }>(
		`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=6`,
		doFetch
	);
	const items = data?.data ?? [];
	let bestUrl: string | null = null;
	let bestScore = 0;
	for (const item of items) {
		const candTitle = item.title_short || item.title || '';
		const rawTitle = item.title || candTitle;
		const candArtist = item.artist?.name || '';
		const safeUrl = sanitizePreviewUrl(item.preview);
		if (!safeUrl || !candTitle || !candArtist) continue;
		const score = scoreCandidate(candTitle, candArtist, title, artists, rawTitle);
		if (score > bestScore) {
			bestScore = score;
			bestUrl = safeUrl;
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

/** Resolve one track's 30s preview URL; pass `fresh = true` to bypass cached entries (e.g. expired Deezer token). */
export async function resolvePreview(
	q: PreviewQuery,
	opts: PreviewDeps & { fresh?: boolean } = {}
): Promise<string | null> {
	const override = sanitizePreviewUrl(q.overrideUrl);
	if (override) return override;

	const doFetch = opts.fetch ?? fetch;
	const nowFn = opts.now ?? Date.now;
	const cache = 'cache' in opts ? (opts.cache ?? undefined) : edgeCache();
	const cacheId = `${norm(q.title)}::${norm(q.artists[0] ?? '')}`;
	const now = nowFn();

	if (!opts.fresh) {
		const mem = memCache.get(cacheId);
		if (mem && mem.expiresAt > now) return mem.url;
	}

	const inflightKey = opts.fresh ? `fresh:${cacheId}` : cacheId;
	const existing = inFlight.get(inflightKey);
	if (existing) return existing;

	const work = (async () => {
		const cacheKey = new Request(
			`https://preview-cache.johnverrone.com/v2/${encodeURIComponent(cacheId)}`
		);
		if (!opts.fresh) {
			try {
				const hit = await cache?.match(cacheKey);
				if (hit) {
					const body = (await hit.json()) as { url: string | null };
					const safeHit = sanitizePreviewUrl(body.url);
					if (safeHit) {
						const hitTtl = safeHit.includes('hdnea=') ? DEEZER_TTL : ITUNES_TTL;
						memCache.set(cacheId, { url: safeHit, expiresAt: now + hitTtl * 1000 });
						return safeHit;
					}
				}
			} catch {
				// ignore edge cache read error
			}
		}

		const url =
			(await lookupItunes(q.title, q.artists, doFetch)) ??
			(await lookupDeezer(q.title, q.artists, doFetch));

		if (!url) {
			// Short in-memory negative TTL only — never poison Cloudflare's edge cache with null
			memCache.set(cacheId, { url: null, expiresAt: nowFn() + NEGATIVE_TTL * 1000 });
			return null;
		}

		const ttl = url.includes('hdnea=') ? DEEZER_TTL : ITUNES_TTL;
		memCache.set(cacheId, { url, expiresAt: nowFn() + ttl * 1000 });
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
	})();

	inFlight.set(inflightKey, work);
	try {
		return await work;
	} finally {
		inFlight.delete(inflightKey);
	}
}

/** Resolve official 30s preview URLs for a list of tracks with bounded concurrency. */
export async function resolvePreviews(
	queries: PreviewQuery[],
	concurrency = 5,
	deps: PreviewDeps = {}
): Promise<Record<number, string>> {
	const out: Record<number, string> = {};
	const queue = [...queries];
	await Promise.all(
		Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
			for (let item = queue.shift(); item; item = queue.shift()) {
				const url = await resolvePreview(item, deps);
				if (url) out[item.rank] = url;
			}
		})
	);
	return out;
}
