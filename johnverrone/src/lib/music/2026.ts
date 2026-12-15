/**
 * Music Week 2026 — "Last Call".
 *
 * The site is the 2am drive home from the afterparty. Each track is a neon
 * bar sign on the side of the highway; the sign's glass is the drink pairing.
 *
 * NOTE: tracks and drink pairings below are PLACEHOLDERS for art direction.
 */

export type Glass =
	| 'rocks'
	| 'coupe'
	| 'martini'
	| 'highball'
	| 'wine'
	| 'pint'
	| 'shot'
	| 'mug'
	| 'can'
	| 'flute';

export interface Drink {
	name: string;
	/** Which neon glass outline the sign draws. */
	glass: Glass;
	/** Neon color of the glass (defaults to the track accent). */
	color?: string;
}

export interface Track {
	rank: number;
	title: string;
	artists: string[];
	album?: string;
	/**
	 * Paste the share link (or spotify:track: URI). Title, artists, album and cover
	 * come from Spotify at request time. The text above is only the fallback.
	 */
	spotifyUrl?: string;
	/** Optional timestamp (in seconds) for `?stereo=spotify` mode (30s previews start at the label hook). */
	startSeconds?: number;
	/** Optional direct 30s audio preview URL override. */
	previewUrl?: string;
	/** Neon color for the sign title. */
	accent: string;
	drink: Drink;
	note?: string;
}

export interface DriveIn {
	/** Marquee name for the show. */
	title: string;
	artist: string;
	venue: string;
	link: string;
	youtubeId?: string;
	/** Optional start timestamp in seconds for the YouTube embed. */
	startSeconds?: number;
	poster?: string;
	note: string;
}

export interface VoiceOverLine {
	/** Seconds from start of the voice-over. */
	start: number;
	end: number;
	text: string;
}

export interface VoiceOver {
	/** Optional audio file path in /static (e.g. '/audio/lastcall-intro.mp3'). */
	audioUrl?: string;
	/** Speaker label shown in the caption bar. */
	speaker?: string;
	/** Synchronized subtitles for non-audio viewers & captioning. */
	lines: VoiceOverLine[];
}

export interface MusicWeek2026 {
	title: string;
	tagline: string;
	intro: string;
	signoff: string;
	voiceOver?: VoiceOver;
	playlistUrl: string;
	playlistId: string;
	/** Ordered #1 first; the drive counts down from the last rank. */
	tracks: Track[];
	performance?: DriveIn;
}

export const NEON = {
	pink: '#ff2e88',
	cyan: '#22e4ff',
	violet: '#a95cff',
	amber: '#ffb13b',
	lime: '#b4ff39',
	red: '#ff3b3b',
	ice: '#8fd3ff',
	white: '#fff4e6'
} as const;

export const music2026: MusicWeek2026 = {
	title: 'Music Week 2026',
	tagline: 'John Verrone',
	intro:
		"That's a wrap on the year. We're finishing a cold one at the bar reminiscing on what got us through the year. Grab the keys, hop in the driver's seat, and buckle up. It's time to take a drive.",
	signoff: '- jv',
	voiceOver: {
		audioUrl: '/audio/lastcall-intro.m4a',
		speaker: 'jv',
		lines: [
			{
				start: 0,
				end: 3.8,
				text: "Whatupppppp — welcome to JV's Music Week."
			},
			{
				start: 3.8,
				end: 8.1,
				text: "26 songs for '26 on a late-night drive home from the bar."
			},
			{
				start: 8.1,
				end: 11.4,
				text: 'The genres are all over the place, but the vibes are good all the way through.'
			},
			{
				start: 11.4,
				end: 15.1,
				text: 'Every song has a drink pairing, and the full list is up in the top right.'
			},
			{
				start: 15.1,
				end: 19.3,
				text: 'Stay on Cruise to let me drive, or scroll at your own pace.'
			}
		]
	},
	playlistUrl: 'https://open.spotify.com/playlist/0BOzALAT2Nryy66uxVrKqH',
	playlistId: '0BOzALAT2Nryy66uxVrKqH',
	// Playlist order = rank (#1 first). Order isn't final. Drinks and accents are still
	// placeholders, cycled from the first pass. Spotify supplies the live title/artists.
	tracks: [
		{
			rank: 1,
			title: 'Crash First',
			artists: ['honestav', 'mgk'],
			spotifyUrl: 'https://open.spotify.com/track/5KoNZJsXDXoQrgCMoHY6FO',
			startSeconds: 103,
			accent: NEON.cyan,
			drink: { name: 'Double Jack & Coke', glass: 'rocks', color: NEON.amber }
		},
		{
			rank: 2,
			title: 'thoughts i have while lying in bed',
			artists: ['The Maine', 'Beach Weather'],
			spotifyUrl: 'https://open.spotify.com/track/1K75LoddxhlcgwPByU4CaQ',
			accent: NEON.pink,
			drink: { name: 'Gin Fizz', glass: 'highball', color: NEON.ice }
		},
		{
			rank: 3,
			title: 'Weather For Tennis',
			artists: ['Hilary Duff'],
			spotifyUrl: 'https://open.spotify.com/track/7lPuRK4llInMs7m7lGkDCM',
			startSeconds: 37,
			accent: NEON.ice,
			drink: { name: 'Coconut Water', glass: 'can', color: NEON.amber }
		},
		{
			rank: 4,
			title: 'So Far So Fake',
			artists: ['Pierce The Veil'],
			spotifyUrl: 'https://open.spotify.com/track/3fWibgdtgIie6LKTZ2rUoI',
			accent: NEON.violet,
			drink: { name: "Dark 'n' Stormy", glass: 'highball', color: NEON.amber }
		},
		{
			rank: 5,
			title: '12 to 12',
			artists: ['sombr'],
			spotifyUrl: 'https://open.spotify.com/track/05od2qm2MTSKCHxy1GBp5W',
			accent: NEON.amber,
			drink: { name: 'French 75', glass: 'coupe', color: NEON.pink }
		},
		{
			rank: 6,
			title: 'Walk This World With Me',
			artists: ['The Home Team'],
			spotifyUrl: 'https://open.spotify.com/track/3YAbKZu8vQYOg8ddPOBV3T',
			accent: NEON.red,
			drink: { name: 'Tequila Soda', glass: 'highball', color: NEON.lime }
		},
		{
			rank: 7,
			title: 'I Kinda Like That',
			artists: ['The Paradox'],
			spotifyUrl: 'https://open.spotify.com/track/0d1VAPSDzDRZMNIndiC2x2',
			accent: NEON.white,
			drink: { name: 'Whiskey on the Rocks', glass: 'rocks', color: NEON.lime }
		},
		{
			rank: 8,
			title: 'Distracted',
			artists: ['Honey Revenge'],
			spotifyUrl: 'https://open.spotify.com/track/1HoeufSZIJVVY9HVGJfSrg',
			accent: NEON.lime,
			drink: { name: 'Spicy Margarita', glass: 'coupe', color: NEON.red }
		},
		{
			rank: 9,
			title: "Thinking 'bout You",
			artists: ['STELLA LEFTY'],
			spotifyUrl: 'https://open.spotify.com/track/6pxf2SRlRfBwnQKcUZCm2s',
			accent: NEON.cyan,
			drink: { name: 'Red Wine', glass: 'wine', color: NEON.red }
		},
		{
			rank: 10,
			title: 'iloveitiloveitiloveit',
			artists: ['Bella Kay'],
			spotifyUrl: 'https://open.spotify.com/track/5IMpnpD0tQVcqWlVIgtAtV',
			accent: NEON.pink,
			drink: { name: 'Crisp White Wine', glass: 'wine', color: NEON.violet }
		},
		{
			rank: 11,
			title: 'Greener',
			artists: ['Taylor Acorn'],
			spotifyUrl: 'https://open.spotify.com/track/3xDr7dq8Om1d25IOVPKqxI',
			accent: NEON.amber,
			drink: { name: 'Ice Cold Pilsner', glass: 'pint', color: NEON.amber }
		},
		{
			rank: 12,
			title: 'Hinge Boy',
			artists: ['Julia Wolf'],
			spotifyUrl: 'https://open.spotify.com/track/3knISlkYnqF6KnFoebGx1O',
			accent: NEON.violet,
			drink: { name: 'Cherry Coke', glass: 'can', color: NEON.red }
		},
		{
			rank: 13,
			title: 'Think Twice',
			artists: ['Will Linley'],
			spotifyUrl: 'https://open.spotify.com/track/0McFWtA8kgl5Y92yAuYgwC',
			accent: NEON.pink,
			drink: { name: 'Cheap Wine', glass: 'wine', color: NEON.violet }
		},
		{
			rank: 14,
			title: 'Bad Guy',
			artists: ['Falling In Reverse', 'Saraya'],
			spotifyUrl: 'https://open.spotify.com/track/7uAWPqXthO4pO2Exc8V90t',
			accent: NEON.cyan,
			drink: { name: 'Fireball Shot', glass: 'shot', color: NEON.red }
		},
		{
			rank: 15,
			title: 'harder to lie.',
			artists: ['elijah'],
			spotifyUrl: 'https://open.spotify.com/track/45LJbBzB4myDfVRGVp69om',
			accent: NEON.pink,
			drink: { name: 'Whiskey Coke', glass: 'highball', color: NEON.amber }
		},
		{
			rank: 16,
			title: 'Stupid Questions',
			artists: ['The Band CAMINO'],
			spotifyUrl: 'https://open.spotify.com/track/0lGXV07d4gUxpnRhWv4pog',
			accent: NEON.lime,
			drink: { name: 'Aperol Spritz', glass: 'wine', color: NEON.amber }
		},
		{
			rank: 17,
			title: 'Miley',
			artists: ['Culture Wars'],
			spotifyUrl: 'https://open.spotify.com/track/4AsToD0gTVWjyzNKjp1ZzY',
			accent: NEON.violet,
			drink: { name: 'Gin Martini', glass: 'martini', color: NEON.cyan }
		},
		{
			rank: 18,
			title: "Debbie Don't Cry",
			artists: ['Ruel'],
			spotifyUrl: 'https://open.spotify.com/track/4yO2xMadKaCLKlP6gT4gVi',
			accent: NEON.ice,
			drink: { name: 'Coffee in a Diner Mug', glass: 'mug', color: NEON.amber }
		},
		{
			rank: 19,
			title: 'Last Train Home',
			artists: ['Oscar Stembridge'],
			spotifyUrl: 'https://open.spotify.com/track/48vL9BnLGjVR67iMyrj9DZ',
			accent: NEON.amber,
			drink: { name: 'Paper Plane', glass: 'coupe', color: NEON.pink }
		},
		{
			rank: 20,
			title: 'Housewife',
			artists: ['Tate McRae'],
			spotifyUrl: 'https://open.spotify.com/track/2sFepQNyl1WjpROruP8bJ0',
			accent: NEON.cyan,
			drink: { name: 'Vodka Soda', glass: 'highball', color: NEON.lime }
		},
		{
			rank: 21,
			title: 'Mature',
			artists: ['Hilary Duff'],
			spotifyUrl: 'https://open.spotify.com/track/3U50GNE6srE1cHpxbgfJa1',
			startSeconds: 35,
			accent: NEON.pink,
			drink: { name: 'Vodka Red Bull', glass: 'highball', color: NEON.red }
		},
		{
			rank: 22,
			title: 'HOW TO SAVE A LIFE',
			artists: ['Sam Tompkins'],
			spotifyUrl: 'https://open.spotify.com/track/10GIpT7gdfHaiJNCJ98Q1S',
			accent: NEON.red,
			drink: { name: 'Tequila Shot', glass: 'shot', color: NEON.lime }
		},
		{
			rank: 23,
			title: 'Flower In A Hurricane',
			artists: ['Justice', 'Tame Impala', 'SZA', 'King Gizzard & The Lizard Wizard'],
			spotifyUrl: 'https://open.spotify.com/track/4HCOHRCSQelz2GPX8iTamO',
			accent: NEON.amber,
			drink: { name: '6-pack and GTA VI', glass: 'pint', color: NEON.amber }
		},
		{
			rank: 24,
			title: 'Nicole Kidman',
			artists: ['ADÉLA'],
			spotifyUrl: 'https://open.spotify.com/track/70cHKK8bHAfJrOGVnfRG9J',
			accent: NEON.pink,
			drink: { name: 'Iced Matcha Latte', glass: 'highball', color: NEON.lime }
		},
		{
			rank: 25,
			title: 'Algo Temporal - pero en Math Pop',
			artists: ['ANIBAL', 'Jack Bones', 'Ruben Wan'],
			spotifyUrl: 'https://open.spotify.com/track/44SdldI9XU2LW9BTMGDyvL',
			accent: NEON.violet,
			drink: { name: 'Modelo', glass: 'can', color: NEON.red }
		},
		{
			rank: 26,
			title: 'Hit the Wall',
			artists: ['Gracie Abrams'],
			spotifyUrl: 'https://open.spotify.com/track/1U90UBmMrQTx9GNweUA4LZ',
			accent: NEON.white,
			drink: { name: 'Dirty Martini', glass: 'martini', color: NEON.lime }
		}
	],
	performance: {
		title: 'Bieberchella',
		artist: 'Justin Bieber',
		venue: 'Coachella 2026',
		link: 'https://youtu.be/f_iCC1D0DT8?t=3213',
		youtubeId: 'f_iCC1D0DT8',
		startSeconds: 3213,
		note: 'How could it not be? Especially this clip from Beauty and a Beat from Weekend 1.'
	}
};
