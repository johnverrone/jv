import { beforeEach, describe, expect, it } from 'vitest';
import {
	isSuspiciousCover,
	overlapScore,
	resetPreviewCache,
	resolvePreview,
	resolvePreviews,
	sanitizePreviewUrl
} from './previews';

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});

describe('preview matching helpers', () => {
	it('scores exact, substring, and token overlap cleanly', () => {
		expect(overlapScore('Crash First', 'Crash First')).toBe(1);
		expect(overlapScore('Crash First (with mgk)', 'Crash First')).toBe(1);
		expect(overlapScore('Flower In A Hurricane (Radio Edit)', 'Flower In A Hurricane')).toBe(1);
		expect(overlapScore('Completely Different', 'Crash First')).toBe(0);
	});

	it('rejects karaoke/tribute covers unless explicitly requested', () => {
		expect(isSuspiciousCover('Crash First (Karaoke Version)', 'Karaoke Pro', 'Crash First')).toBe(
			true
		);
		expect(isSuspiciousCover('Tribute to Hilary Duff', 'Tribute Band', 'Mature')).toBe(true);
		expect(isSuspiciousCover('Crash First', 'honestav', 'Crash First')).toBe(false);
		expect(isSuspiciousCover('Lullaby', 'The Cure', 'Lullaby')).toBe(false);
	});

	it('only accepts strict HTTPS URLs', () => {
		expect(sanitizePreviewUrl('https://audio-ssl.itunes.apple.com/a.m4a')).toBe(
			'https://audio-ssl.itunes.apple.com/a.m4a'
		);
		expect(sanitizePreviewUrl('http://insecure.example/a.mp3')).toBeNull();
		expect(sanitizePreviewUrl('javascript:alert(1)')).toBeNull();
		expect(sanitizePreviewUrl(null)).toBeNull();
	});
});

describe('resolvePreview', () => {
	beforeEach(() => {
		resetPreviewCache();
	});

	it('prefers iTunes and ignores suspicious covers', async () => {
		const calls: string[] = [];
		const fn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			calls.push(url);
			return json(200, {
				results: [
					{
						trackName: 'Crash First (Karaoke)',
						artistName: 'honestav',
						previewUrl: 'https://cdn.example/karaoke.m4a'
					},
					{
						trackName: 'Crash First',
						artistName: 'honestav & mgk',
						previewUrl: 'https://audio-ssl.itunes.apple.com/real.m4a'
					}
				]
			});
		}) as typeof fetch;

		const url = await resolvePreview(
			{ rank: 1, title: 'Crash First', artists: ['honestav', 'mgk'] },
			{ fetch: fn, cache: null }
		);
		expect(url).toBe('https://audio-ssl.itunes.apple.com/real.m4a');
		expect(calls).toHaveLength(1);
		expect(calls[0]).toContain('itunes.apple.com');
	});

	it('falls back to Deezer when iTunes has no match', async () => {
		const fn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('itunes.apple.com')) return json(200, { results: [] });
			return json(200, {
				data: [
					{
						title: 'Distracted',
						artist: { name: 'Honey Revenge' },
						preview: 'https://cdnt-preview.dzcdn.net/track.mp3?hdnea=exp=999'
					}
				]
			});
		}) as typeof fetch;

		const url = await resolvePreview(
			{ rank: 3, title: 'Distracted', artists: ['Honey Revenge'] },
			{ fetch: fn, cache: null }
		);
		expect(url).toBe('https://cdnt-preview.dzcdn.net/track.mp3?hdnea=exp=999');
	});

	it('never writes null failures to the edge cache and supports fresh bypass', async () => {
		const puts: string[] = [];
		const fakeCache = {
			match: async () => undefined,
			put: async (req: Request) => {
				puts.push(req.url);
			}
		} as unknown as Cache;

		let attempt = 0;
		const fn = (async () => {
			attempt++;
			if (attempt <= 2) return json(503, {});
			return json(200, {
				results: [
					{
						trackName: 'Mature',
						artistName: 'Hilary Duff',
						previewUrl: 'https://audio-ssl.itunes.apple.com/mature.m4a'
					}
				]
			});
		}) as typeof fetch;

		const first = await resolvePreview(
			{ rank: 20, title: 'Mature', artists: ['Hilary Duff'] },
			{ fetch: fn, cache: fakeCache }
		);
		expect(first).toBeNull();
		expect(puts).toHaveLength(0);

		const refreshed = await resolvePreview(
			{ rank: 20, title: 'Mature', artists: ['Hilary Duff'] },
			{ fetch: fn, cache: fakeCache, fresh: true }
		);
		expect(refreshed).toBe('https://audio-ssl.itunes.apple.com/mature.m4a');
		expect(puts).toHaveLength(1);
	});

	it('rejects partial same-artist title false positives and falls back to Deezer', async () => {
		const fn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('itunes.apple.com')) {
				return json(200, {
					results: [
						{
							trackName: 'Do Me Like That',
							artistName: 'The Paradox',
							previewUrl: 'https://audio-ssl.itunes.apple.com/wrong.m4a'
						}
					]
				});
			}
			return json(200, {
				data: [
					{
						title: 'I Kinda Like That',
						artist: { name: 'The Paradox' },
						preview: 'https://cdnt-preview.dzcdn.net/kinda.mp3?hdnea=exp=999'
					}
				]
			});
		}) as typeof fetch;

		const url = await resolvePreview(
			{ rank: 12, title: 'I Kinda Like That', artists: ['The Paradox'] },
			{ fetch: fn, cache: null }
		);
		expect(url).toBe('https://cdnt-preview.dzcdn.net/kinda.mp3?hdnea=exp=999');
	});

	it('prefers the studio original over unsolicited remix/reimagined variants and matches featured artists', async () => {
		const fn = (async () =>
			json(200, {
				results: [
					{
						trackName: 'thoughts i have while lying in bed (John the Ghost Remix)',
						artistName: 'The Maine',
						previewUrl: 'https://audio-ssl.itunes.apple.com/remix.m4a'
					},
					{
						trackName: 'thoughts i have while lying in bed',
						artistName: 'The Maine',
						previewUrl: 'https://audio-ssl.itunes.apple.com/solo.m4a'
					},
					{
						trackName: 'thoughts i have while lying in bed',
						artistName: 'The Maine & Beach Weather',
						previewUrl: 'https://audio-ssl.itunes.apple.com/collab.m4a'
					}
				]
			})) as typeof fetch;

		const url = await resolvePreview(
			{
				rank: 2,
				title: 'thoughts i have while lying in bed',
				artists: ['The Maine', 'Beach Weather']
			},
			{ fetch: fn, cache: null }
		);
		expect(url).toBe('https://audio-ssl.itunes.apple.com/collab.m4a');
	});

	it('bundles resolvePreviews into a single edge-cache match/put and only refreshes expired Deezer entries', async () => {
		let matches = 0;
		let puts = 0;
		let stored: Response | undefined;
		const fakeCache = {
			match: async () => {
				matches++;
				return stored?.clone();
			},
			put: async (_req: Request, res: Response) => {
				puts++;
				stored = res.clone();
			}
		} as unknown as Cache;

		let t = 1_000_000;
		const now = () => t;
		const fetched: string[] = [];
		const fn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			fetched.push(url);
			if (url.includes('Housewife') && url.includes('itunes.apple.com')) {
				return json(200, {
					results: [
						{
							trackName: 'Housewife',
							artistName: 'Tate McRae',
							previewUrl: 'https://audio-ssl.itunes.apple.com/housewife.m4a'
						}
					]
				});
			}
			if (url.includes('Crash%20First') && url.includes('api.deezer.com')) {
				return json(200, {
					data: [
						{
							title: 'Crash First',
							artist: { name: 'honestav' },
							preview: `https://cdnt-preview.dzcdn.net/crash.mp3?hdnea=exp=${t}`
						}
					]
				});
			}
			return json(200, { results: [], data: [] });
		}) as typeof fetch;

		const list = [
			{ rank: 25, title: 'Housewife', artists: ['Tate McRae'] },
			{ rank: 1, title: 'Crash First', artists: ['honestav'] }
		];

		const first = await resolvePreviews(list, 2, { fetch: fn, cache: fakeCache, now });
		expect(first[25]).toBe('https://audio-ssl.itunes.apple.com/housewife.m4a');
		expect(first[1]).toContain('hdnea=exp=1000000');
		expect(matches).toBe(1);
		expect(puts).toBe(1);

		// Simulate a cold isolate 5 minutes later: iTunes (#25) stays cached from bundle, only Deezer (#1) refreshes
		resetPreviewCache();
		t += 5 * 60 * 1000;
		fetched.length = 0;
		const second = await resolvePreviews(list, 2, { fetch: fn, cache: fakeCache, now });
		expect(second[25]).toBe('https://audio-ssl.itunes.apple.com/housewife.m4a');
		expect(second[1]).toContain(`hdnea=exp=${t}`);
		expect(fetched.some((u) => u.includes('Housewife'))).toBe(false);
		expect(matches).toBe(2);
		expect(puts).toBe(2);
	});
});
