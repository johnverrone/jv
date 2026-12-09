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
	/** Optional timestamp (in seconds) to jump straight to the hook for logged-in Spotify users. */
	startSeconds?: number;
	/** Optional direct 30s audio preview URL override for mobile autoplay. */
	previewUrl?: string;
	/** Neon color for the sign title. Eventually sampled from the cover. */
	accent: string;
	drink: Drink;
	note?: string;
}

export interface Billboard {
	title: string;
	artist: string;
	cover: string;
	spotifyUrl?: string;
	blurb?: string;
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
	albums?: { blurb: string; items: Billboard[] };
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
	tagline: 'Last Call',
	intro:
		"It's 2am, the bar's closing, the windshield's soaked and the aux cord is mine. Pop punk always wins. Buckle up.",
	signoff: '- jv',
	voiceOver: {
		// Drop your recorded voice-over file at static/audio/lastcall-intro.mp3 and uncomment:
		// audioUrl: '/audio/lastcall-intro.mp3',
		speaker: 'jv',
		lines: [
			{
				start: 0,
				end: 3.8,
				text: "Hey—glad you made it. It's 2:07 AM, the bar just called last call, and it's pouring."
			},
			{
				start: 3.8,
				end: 8.2,
				text: 'Before we head out, welcome to Music Week 2026—twenty-two tracks that defined my year.'
			},
			{
				start: 8.2,
				end: 12.6,
				text: 'Every sign on the highway home has a song, a drink pairing, and a quick note from me on why it hit.'
			},
			{
				start: 12.6,
				end: 16.5,
				text: 'Hop in, turn the key, and let the aux cord take us all the way to sunrise.'
			}
		]
	},
	playlistUrl: 'https://open.spotify.com/playlist/37i9dQZEVXgJWno2lsEmKK',
	playlistId: '37i9dQZEVXgJWno2lsEmKK',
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
			drink: { name: 'Champagne, Straight From the Bottle', glass: 'flute', color: NEON.amber },
			note: 'My undisputed #1 of 2026. The hook hits like 5am headlights on an empty highway—loud, reckless, and impossible not to scream along to.'
		},
		{
			rank: 2,
			title: 'thoughts i have while lying in bed',
			artists: ['The Maine', 'Beach Weather'],
			spotifyUrl: 'https://open.spotify.com/track/1K75LoddxhlcgwPByU4CaQ',
			accent: NEON.pink,
			drink: { name: 'Whiskey Neat', glass: 'rocks', color: NEON.amber }
		},
		{
			rank: 3,
			title: 'Distracted',
			artists: ['Honey Revenge'],
			spotifyUrl: 'https://open.spotify.com/track/1HoeufSZIJVVY9HVGJfSrg',
			accent: NEON.lime,
			drink: { name: 'Aperol Spritz', glass: 'wine', color: NEON.amber }
		},
		{
			rank: 4,
			title: 'So Far So Fake',
			artists: ['Pierce The Veil'],
			spotifyUrl: 'https://open.spotify.com/track/3fWibgdtgIie6LKTZ2rUoI',
			accent: NEON.violet,
			drink: { name: 'Gin Martini, Two Olives', glass: 'martini', color: NEON.cyan }
		},
		{
			rank: 5,
			title: 'Weather For Tennis',
			artists: ['Hilary Duff'],
			spotifyUrl: 'https://open.spotify.com/track/7lPuRK4llInMs7m7lGkDCM',
			startSeconds: 37,
			accent: NEON.ice,
			drink: { name: 'Gas Station Coffee', glass: 'mug', color: NEON.amber }
		},
		{
			rank: 6,
			title: '12 to 12',
			artists: ['sombr'],
			spotifyUrl: 'https://open.spotify.com/track/05od2qm2MTSKCHxy1GBp5W',
			accent: NEON.amber,
			drink: { name: 'French 75', glass: 'coupe', color: NEON.pink }
		},
		{
			rank: 7,
			title: 'Walk This World With Me',
			artists: ['The Home Team'],
			spotifyUrl: 'https://open.spotify.com/track/3YAbKZu8vQYOg8ddPOBV3T',
			accent: NEON.red,
			drink: { name: 'Tequila Shot, No Lime', glass: 'shot', color: NEON.lime }
		},
		{
			rank: 8,
			title: "Thinking 'bout You",
			artists: ['STELLA LEFTY'],
			spotifyUrl: 'https://open.spotify.com/track/6pxf2SRlRfBwnQKcUZCm2s',
			accent: NEON.cyan,
			drink: { name: 'Vodka Red Bull', glass: 'highball', color: NEON.red }
		},
		{
			rank: 9,
			title: 'iloveitiloveitiloveit',
			artists: ['Bella Kay'],
			spotifyUrl: 'https://open.spotify.com/track/5IMpnpD0tQVcqWlVIgtAtV',
			accent: NEON.pink,
			drink: { name: 'Boxed Wine, Room Temp', glass: 'wine', color: NEON.violet }
		},
		{
			rank: 10,
			title: 'Greener',
			artists: ['Taylor Acorn'],
			spotifyUrl: 'https://open.spotify.com/track/3xDr7dq8Om1d25IOVPKqxI',
			accent: NEON.amber,
			drink: { name: 'Ice Cold Pilsner', glass: 'pint', color: NEON.amber }
		},
		{
			rank: 11,
			title: 'Hinge Boy',
			artists: ['Julia Wolf'],
			spotifyUrl: 'https://open.spotify.com/track/3knISlkYnqF6KnFoebGx1O',
			accent: NEON.violet,
			drink: { name: 'Cherry Coke', glass: 'can', color: NEON.red }
		},
		{
			rank: 12,
			title: 'Do Me Like That',
			artists: ['The Paradox'],
			spotifyUrl: 'https://open.spotify.com/track/1y6lq1wrAspWEgRJmYb11S',
			accent: NEON.white,
			drink: { name: 'Dirty Martini', glass: 'martini', color: NEON.lime }
		},
		{
			rank: 13,
			title: 'Bad Guy',
			artists: ['Falling In Reverse', 'Saraya'],
			spotifyUrl: 'https://open.spotify.com/track/7uAWPqXthO4pO2Exc8V90t',
			accent: NEON.cyan,
			drink: { name: 'Champagne, Straight From the Bottle', glass: 'flute', color: NEON.amber }
		},
		{
			rank: 14,
			title: 'harder to lie.',
			artists: ['elijah'],
			spotifyUrl: 'https://open.spotify.com/track/45LJbBzB4myDfVRGVp69om',
			accent: NEON.pink,
			drink: { name: 'Whiskey Neat', glass: 'rocks', color: NEON.amber }
		},
		{
			rank: 15,
			title: 'Stupid Questions',
			artists: ['The Band CAMINO'],
			spotifyUrl: 'https://open.spotify.com/track/0lGXV07d4gUxpnRhWv4pog',
			accent: NEON.lime,
			drink: { name: 'Aperol Spritz', glass: 'wine', color: NEON.amber }
		},
		{
			rank: 16,
			title: 'Miley',
			artists: ['Culture Wars'],
			spotifyUrl: 'https://open.spotify.com/track/4AsToD0gTVWjyzNKjp1ZzY',
			accent: NEON.violet,
			drink: { name: 'Gin Martini, Two Olives', glass: 'martini', color: NEON.cyan }
		},
		{
			rank: 17,
			title: "Debbie Don't Cry",
			artists: ['Ruel'],
			spotifyUrl: 'https://open.spotify.com/track/4yO2xMadKaCLKlP6gT4gVi',
			accent: NEON.ice,
			drink: { name: 'Gas Station Coffee', glass: 'mug', color: NEON.amber }
		},
		{
			rank: 18,
			title: 'Last Train Home',
			artists: ['Oscar Stembridge'],
			spotifyUrl: 'https://open.spotify.com/track/48vL9BnLGjVR67iMyrj9DZ',
			accent: NEON.amber,
			drink: { name: 'French 75', glass: 'coupe', color: NEON.pink }
		},
		{
			rank: 19,
			title: 'HOW TO SAVE A LIFE',
			artists: ['Sam Tompkins'],
			spotifyUrl: 'https://open.spotify.com/track/10GIpT7gdfHaiJNCJ98Q1S',
			accent: NEON.red,
			drink: { name: 'Tequila Shot, No Lime', glass: 'shot', color: NEON.lime }
		},
		{
			rank: 20,
			title: 'Mature',
			artists: ['Hilary Duff'],
			spotifyUrl: 'https://open.spotify.com/track/3U50GNE6srE1cHpxbgfJa1',
			startSeconds: 35,
			accent: NEON.cyan,
			drink: { name: 'Vodka Red Bull', glass: 'highball', color: NEON.red }
		},
		{
			rank: 21,
			title: 'Think Twice',
			artists: ['Will Linley'],
			spotifyUrl: 'https://open.spotify.com/track/0McFWtA8kgl5Y92yAuYgwC',
			accent: NEON.pink,
			drink: { name: 'Boxed Wine, Room Temp', glass: 'wine', color: NEON.violet }
		},
		{
			rank: 22,
			title: 'Flower In A Hurricane',
			artists: ['Justice', 'Tame Impala', 'SZA', 'King Gizzard & The Lizard Wizard'],
			spotifyUrl: 'https://open.spotify.com/track/4HCOHRCSQelz2GPX8iTamO',
			accent: NEON.amber,
			drink: { name: 'Ice Cold Pilsner', glass: 'pint', color: NEON.amber },
			note: 'The perfect kickoff for the drive home—lush, hypnotic, and massive through car speakers when the road is still wet.'
		}
	],
	performance: {
		title: 'Bieberchella',
		artist: 'Justin Bieber',
		venue: 'Coachella 2026',
		link: 'https://youtu.be/f_iCC1D0DT8?t=3213',
		youtubeId: 'f_iCC1D0DT8',
		startSeconds: 3213,
		note: 'None other than Bieberchella. Pull into the drive-in, kill the engine, and press play.'
	}
};
