/**
 * Spotify Web API — app-only (Client Credentials) catalog reads for public pages.
 *
 * - The client secret only lives in server env (`.env` locally, a wrangler secret
 *   in production) and is only sent to accounts.spotify.com.
 * - Access tokens are held in memory until shortly before they expire. Client
 *   Credentials has no refresh token, so expiry just means asking for a new one.
 * - Track metadata is cached at the edge for an hour, which is temporary caching
 *   for performance. Nothing is written to D1/R2 or the repo.
 * - 429s respect Retry-After with exponential backoff. 5xx and network errors back
 *   off and retry a couple of times. Everything else surfaces Spotify's message.
 */
import type { SpotifyTrackMeta } from '$lib/music/spotify';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
/** Edge cache lifetime for track metadata. */
export const META_TTL = 60 * 60;

export interface SpotifyCreds {
	SPOTIFY_CLIENT_ID?: string;
	SPOTIFY_CLIENT_SECRET?: string;
}

export class SpotifyError extends Error {
	constructor(
		readonly status: number,
		message: string,
		/** Seconds Spotify asked us to wait (429 only). */
		readonly retryAfter?: number
	) {
		super(`Spotify ${status}: ${message}`);
		this.name = 'SpotifyError';
	}
}

export interface SpotifyDeps {
	fetch?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	/** Cloudflare's edge cache; pass `null` to skip per-track edge cache ops. */
	cache?: Cache | null;
	/** Longest Retry-After we'll wait inside a request before giving up. */
	maxWaitMs?: number;
	maxAttempts?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const edgeCache = (): Cache | undefined =>
	typeof caches !== 'undefined' && 'default' in caches
		? (caches as unknown as { default: Cache }).default
		: undefined;

let shared: { token: string; expiresAt: number } | null = null;
let inFlightToken: Promise<string> | null = null;
/** In-memory track cache (used when deps.cache isn't explicitly overridden, e.g. local Vite dev). */
const memMeta = new Map<string, { meta: SpotifyTrackMeta; expiresAt: number }>();
let rateLimitedUntil = 0;

/** Exposed for tests. */
export function resetSpotifyToken() {
	shared = null;
	inFlightToken = null;
	memMeta.clear();
	rateLimitedUntil = 0;
}

export function spotifyConfigured(env: SpotifyCreds) {
	return Boolean(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);
}

/** Read Spotify's error body, whether it's the API's `{error:{status,message}}` or OAuth's `{error,error_description}`. */
async function errorMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as {
			error?: string | { message?: string };
			error_description?: string;
		};
		if (typeof body.error === 'object' && body.error?.message) return body.error.message;
		if (body.error_description) return body.error_description;
		if (typeof body.error === 'string') return body.error;
	} catch {
		// not JSON
	}
	return res.statusText || 'request failed';
}

function retryAfterSeconds(res: Response) {
	const raw = res.headers.get('Retry-After');
	const n = raw ? Number(raw) : NaN;
	return Number.isFinite(n) && n >= 0 ? n : 1;
}

export function createSpotify(env: SpotifyCreds, deps: SpotifyDeps = {}) {
	const doFetch = deps.fetch ?? fetch;
	const wait = deps.sleep ?? sleep;
	const now = deps.now ?? Date.now;
	const cache = 'cache' in deps ? (deps.cache ?? undefined) : edgeCache();
	const useMemCache = !('cache' in deps);
	const maxWaitMs = deps.maxWaitMs ?? 8000;
	const maxAttempts = deps.maxAttempts ?? 3;

	if (!spotifyConfigured(env)) {
		throw new SpotifyError(500, 'SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET are not set');
	}
	const basic = btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`);

	/** Exponential backoff with jitter: ~250ms, 500ms, 1s… */
	const backoff = (attempt: number) => 250 * 2 ** attempt * (0.75 + Math.random() * 0.5);

	/** One request with the retry policy above. `send` is re-invoked per attempt. */
	async function withRetry(send: () => Promise<Response>): Promise<Response> {
		for (let attempt = 0; ; attempt++) {
			const last = attempt >= maxAttempts - 1;
			let res: Response;
			try {
				res = await send();
			} catch (err) {
				if (last) throw new SpotifyError(503, `network error: ${(err as Error).message}`);
				await wait(backoff(attempt));
				continue;
			}
			if (res.status === 429) {
				const after = retryAfterSeconds(res);
				const ms = Math.max(after * 1000, backoff(attempt));
				if (last || ms > maxWaitMs) {
					if (useMemCache) rateLimitedUntil = now() + Math.min(after, 180) * 1000;
					throw new SpotifyError(429, await errorMessage(res), after);
				}
				await wait(ms);
				continue;
			}
			if (res.status >= 500 && !last) {
				await wait(backoff(attempt));
				continue;
			}
			return res;
		}
	}

	async function token(force = false): Promise<string> {
		if (!force && shared && shared.expiresAt > now()) return shared.token;
		if (!force && inFlightToken) return inFlightToken;
		const req = (async () => {
			const res = await withRetry(() =>
				doFetch(TOKEN_URL, {
					method: 'POST',
					headers: {
						Authorization: `Basic ${basic}`,
						'Content-Type': 'application/x-www-form-urlencoded'
					},
					body: 'grant_type=client_credentials'
				})
			);
			if (!res.ok) {
				// 400 invalid_client is a bad ID/secret. Retrying won't help.
				throw new SpotifyError(res.status, `token: ${await errorMessage(res)}`);
			}
			const body = (await res.json()) as { access_token: string; expires_in: number };
			// Renew a minute early so a token never expires mid-request.
			shared = { token: body.access_token, expiresAt: now() + (body.expires_in - 60) * 1000 };
			return shared.token;
		})();
		inFlightToken = req;
		try {
			return await req;
		} finally {
			if (inFlightToken === req) inFlightToken = null;
		}
	}

	async function get<T>(path: string): Promise<T> {
		let fresh = false;
		for (;;) {
			const bearer = await token(fresh);
			const res = await withRetry(() =>
				doFetch(`${API}${path}`, { headers: { Authorization: `Bearer ${bearer}` } })
			);
			if (res.status === 401 && !fresh) {
				// Token revoked or expired early: get a new one, once.
				fresh = true;
				continue;
			}
			if (!res.ok) throw new SpotifyError(res.status, await errorMessage(res));
			return (await res.json()) as T;
		}
	}

	/** GET /tracks/{id}, trimmed to what the page shows and cached for an hour. */
	async function track(id: string): Promise<SpotifyTrackMeta> {
		if (useMemCache) {
			const m = memMeta.get(id);
			if (m && m.expiresAt > now()) return m.meta;
		}
		const key = new Request(`${API}/tracks/${id}?lastcall=meta`);
		try {
			const hit = await cache?.match(key);
			if (hit) {
				const meta = (await hit.json()) as SpotifyTrackMeta;
				if (useMemCache) memMeta.set(id, { meta, expiresAt: now() + META_TTL * 1000 });
				return meta;
			}
		} catch {
			// ignore edge cache read error
		}
		if (useMemCache && rateLimitedUntil > now()) {
			throw new SpotifyError(429, 'rate limit cooldown');
		}

		const t = await get<SpotifyTrackApi>(`/tracks/${encodeURIComponent(id)}`);
		const meta = toMeta(t);
		if (useMemCache) memMeta.set(id, { meta, expiresAt: now() + META_TTL * 1000 });
		try {
			await cache?.put(
				key,
				new Response(JSON.stringify(meta), {
					headers: {
						'Content-Type': 'application/json',
						'Cache-Control': `public, max-age=${META_TTL}`
					}
				})
			);
		} catch {
			// ignore edge cache write error
		}
		return meta;
	}

	/** Several tracks, a few at a time. Each result settles separately so one bad ID doesn't sink the page. */
	async function tracks(ids: string[], concurrency = 3) {
		const out = new Map<string, SpotifyTrackMeta | SpotifyError>();
		const queue = [...new Set(ids)];
		await Promise.all(
			Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
				for (let id = queue.shift(); id; id = queue.shift()) {
					try {
						out.set(id, await track(id));
					} catch (err) {
						out.set(
							id,
							err instanceof SpotifyError ? err : new SpotifyError(500, (err as Error).message)
						);
					}
				}
			})
		);
		return out;
	}

	return { track, tracks };
}

/** The slice of TrackObject (OpenAPI: components/schemas/TrackObject) we read. */
interface SpotifyTrackApi {
	id: string;
	uri: string;
	name: string;
	explicit: boolean;
	external_urls: { spotify?: string };
	artists: { name: string; external_urls?: { spotify?: string } }[];
	album: {
		name: string;
		external_urls?: { spotify?: string };
		images: { url: string; width: number | null; height: number | null }[];
	};
}

function toMeta(t: SpotifyTrackApi): SpotifyTrackMeta {
	// Smallest image that's still crisp at ~2x of the 72px readout thumb.
	const imgs = [...(t.album.images ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
	const img = imgs.find((i) => (i.width ?? 0) >= 150) ?? imgs.at(-1);
	return {
		id: t.id,
		uri: t.uri,
		url: t.external_urls.spotify ?? `https://open.spotify.com/track/${t.id}`,
		name: t.name,
		explicit: t.explicit,
		artists: t.artists.map((a) => ({ name: a.name, url: a.external_urls?.spotify })),
		album: { name: t.album.name, url: t.album.external_urls?.spotify },
		cover: img ? { url: img.url, width: img.width ?? 300, height: img.height ?? 300 } : undefined
	};
}
