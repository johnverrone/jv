import { beforeEach, describe, expect, it } from 'vitest';
import { shortTitle, spotifyTrackId } from '../music/spotify';
import { createSpotify, resetSpotifyToken, SpotifyError } from './spotify';

const creds = { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' };
const ID = '11dFghVXANMlKmJXsNCbNl';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	});

const trackBody = {
	id: ID,
	uri: `spotify:track:${ID}`,
	name: 'Cut To The Feeling',
	explicit: false,
	external_urls: { spotify: `https://open.spotify.com/track/${ID}` },
	artists: [
		{ name: 'Carly Rae Jepsen', external_urls: { spotify: 'https://open.spotify.com/artist/x' } }
	],
	album: {
		name: 'Cut To The Feeling',
		external_urls: { spotify: 'https://open.spotify.com/album/y' },
		images: [
			{ url: 'https://i.scdn.co/640', width: 640, height: 640 },
			{ url: 'https://i.scdn.co/300', width: 300, height: 300 },
			{ url: 'https://i.scdn.co/64', width: 64, height: 64 }
		]
	}
};

type Step = (url: string, init?: RequestInit) => Response | Promise<Response>;
function fakeFetch(steps: Step[]) {
	const calls: { url: string; init?: RequestInit }[] = [];
	const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push({ url, init });
		const step = steps.shift();
		if (!step) throw new Error(`unexpected fetch ${url}`);
		return step(url, init);
	}) as typeof fetch;
	return { fn, calls };
}
const tokenOk = () => json(200, { access_token: 'tok', token_type: 'Bearer', expires_in: 3600 });

describe('spotifyTrackId', () => {
	it.each([
		[`https://open.spotify.com/track/${ID}?si=abc123`, ID],
		[`https://open.spotify.com/intl-de/track/${ID}`, ID],
		[`spotify:track:${ID}`, ID],
		[ID, ID],
		[`https://open.spotify.com/album/${ID}`, null],
		[`https://evil.example/track/${ID}`, null],
		['nope', null],
		[undefined, null]
	])('%s → %s', (input, out) => expect(spotifyTrackId(input)).toBe(out));
});

describe('shortTitle', () => {
	it.each([
		['Crash First (with mgk)', 'Crash First'],
		[
			'thoughts i have while lying in bed - with Beach Weather',
			'thoughts i have while lying in bed'
		],
		[
			'Flower In A Hurricane (feat. Tame Impala, SZA, King Gizzard & the Lizard Wizard) [From GTAVI: Original Score]',
			'Flower In A Hurricane'
		],
		["Thinking 'bout You", "Thinking 'bout You"],
		['Without Me (Remastered)', 'Without Me (Remastered)']
	])('%s → %s', (input, out) => expect(shortTitle(input)).toBe(out));
});

describe('spotify client', () => {
	let slept: number[];
	const sleep = async (ms: number) => void slept.push(ms);

	beforeEach(() => {
		resetSpotifyToken();
		slept = [];
	});

	it('gets a client-credentials token with Basic auth and maps the track', async () => {
		const f = fakeFetch([tokenOk, () => json(200, trackBody)]);
		const meta = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined }).track(ID);

		const tokenReq = f.calls[0];
		expect(tokenReq.url).toBe('https://accounts.spotify.com/api/token');
		expect((tokenReq.init?.headers as Record<string, string>).Authorization).toBe(
			`Basic ${btoa('id:secret')}`
		);
		expect(tokenReq.init?.body).toBe('grant_type=client_credentials');
		expect(f.calls[1].url).toBe(`https://api.spotify.com/v1/tracks/${ID}`);
		expect((f.calls[1].init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');

		expect(meta).toMatchObject({
			id: ID,
			name: 'Cut To The Feeling',
			artists: [{ name: 'Carly Rae Jepsen' }],
			album: { name: 'Cut To The Feeling' },
			cover: { url: 'https://i.scdn.co/300', width: 300 }
		});
	});

	it('reuses the token until it is about to expire', async () => {
		let t = 0;
		const f = fakeFetch([
			tokenOk,
			() => json(200, trackBody),
			() => json(200, trackBody),
			tokenOk,
			() => json(200, trackBody)
		]);
		const s = createSpotify(creds, { fetch: f.fn, sleep, cache: undefined, now: () => t });
		await s.track(ID);
		await s.track(ID);
		t = 3600_000; // past expires_in - 60s
		await s.track(ID);
		expect(f.calls.filter((c) => c.url.includes('/api/token'))).toHaveLength(2);
	});

	it('waits out a 429 using Retry-After, then succeeds', async () => {
		const f = fakeFetch([
			tokenOk,
			() =>
				json(
					429,
					{ error: { status: 429, message: 'API rate limit exceeded' } },
					{ 'Retry-After': '2' }
				),
			() => json(200, trackBody)
		]);
		await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined }).track(ID);
		expect(slept).toHaveLength(1);
		expect(slept[0]).toBeGreaterThanOrEqual(2000);
	});

	it('gives up instead of waiting out a long Retry-After', async () => {
		const f = fakeFetch([
			tokenOk,
			() =>
				json(
					429,
					{ error: { status: 429, message: 'API rate limit exceeded' } },
					{ 'Retry-After': '120' }
				)
		]);
		const err = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined })
			.track(ID)
			.catch((e) => e);
		expect(err).toBeInstanceOf(SpotifyError);
		expect(err).toMatchObject({ status: 429, retryAfter: 120 });
		expect(slept).toHaveLength(0);
	});

	it('backs off on 5xx and stops after maxAttempts', async () => {
		const f = fakeFetch([
			tokenOk,
			() => json(503, { error: { status: 503, message: 'Service unavailable' } }),
			() => json(503, { error: { status: 503, message: 'Service unavailable' } }),
			() => json(503, { error: { status: 503, message: 'Service unavailable' } })
		]);
		const err = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined })
			.track(ID)
			.catch((e) => e);
		expect(err).toMatchObject({ status: 503, message: 'Spotify 503: Service unavailable' });
		expect(slept).toHaveLength(2);
		expect(slept[1]).toBeGreaterThan(slept[0]);
	});

	it('refreshes the token once on a 401', async () => {
		const f = fakeFetch([
			tokenOk,
			() => json(401, { error: { status: 401, message: 'The access token expired' } }),
			tokenOk,
			() => json(200, trackBody)
		]);
		const meta = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined }).track(ID);
		expect(meta.id).toBe(ID);
	});

	it("surfaces Spotify's error message and does not retry 4xx", async () => {
		const f = fakeFetch([
			tokenOk,
			() => json(404, { error: { status: 404, message: 'Resource not found' } })
		]);
		const err = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined })
			.track(ID)
			.catch((e) => e);
		expect(err).toMatchObject({ status: 404, message: 'Spotify 404: Resource not found' });
		expect(f.calls).toHaveLength(2);
	});

	it('reports a bad client id/secret from the token endpoint', async () => {
		const f = fakeFetch([
			() => json(400, { error: 'invalid_client', error_description: 'Invalid client secret' })
		]);
		const err = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined })
			.track(ID)
			.catch((e) => e);
		expect(err).toMatchObject({
			status: 400,
			message: 'Spotify 400: token: Invalid client secret'
		});
	});

	it('settles tracks independently', async () => {
		const other = '4uLU6hMCjMI75M1A2tKUQC';
		const f = fakeFetch([
			tokenOk,
			(url) =>
				url.endsWith(ID)
					? json(200, trackBody)
					: json(404, { error: { status: 404, message: 'Resource not found' } }),
			(url) =>
				url.endsWith(ID)
					? json(200, trackBody)
					: json(404, { error: { status: 404, message: 'Resource not found' } })
		]);
		const out = await createSpotify(creds, { fetch: f.fn, sleep, cache: undefined }).tracks(
			[ID, other],
			1
		);
		expect(out.get(ID)).toMatchObject({ id: ID });
		expect(out.get(other)).toBeInstanceOf(SpotifyError);
	});

	it('serves repeat lookups from the edge cache', async () => {
		const cache = await caches.open('spotify-test');
		const f = fakeFetch([tokenOk, () => json(200, trackBody)]);
		const s = createSpotify(creds, { fetch: f.fn, sleep, cache });
		await s.track(ID);
		const again = await s.track(ID);
		expect(again.name).toBe('Cut To The Feeling');
		expect(f.calls).toHaveLength(2);
	});

	it('deduplicates concurrent token requests on a cold start', async () => {
		const other = '4uLU6hMCjMI75M1A2tKUQC';
		let tokenCalls = 0;
		const fn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/api/token')) {
				tokenCalls++;
				await new Promise((r) => setTimeout(r, 15));
				return tokenOk();
			}
			const id = url.split('/').pop()!;
			return json(200, { ...trackBody, id, uri: `spotify:track:${id}` });
		}) as typeof fetch;
		const out = await createSpotify(creds, { fetch: fn, sleep, cache: undefined }).tracks(
			[ID, other],
			3
		);
		expect(tokenCalls).toBe(1);
		expect(out.size).toBe(2);
	});

	it('refuses to start without credentials', () => {
		expect(() => createSpotify({})).toThrow(SpotifyError);
	});
});
