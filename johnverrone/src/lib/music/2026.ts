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
	poster?: string;
	note: string;
}

export interface MusicWeek2026 {
	title: string;
	tagline: string;
	intro: string;
	signoff: string;
	playlistUrl: string;
	playlistId: string;
	/** Ordered #1 first; the drive counts down from the last rank. */
	tracks: Track[];
	albums: { blurb: string; items: Billboard[] };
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
		"Placeholder intro. It's 2am, the bar's closing, the windshield's soaked and the aux cord is mine. Pop punk always wins. Buckle up.",
	signoff: '- jv',
	playlistUrl: 'https://open.spotify.com/playlist/37i9dQZEVXgJWno2lsEmKK',
	playlistId: '37i9dQZEVXgJWno2lsEmKK',
	tracks: [
		{
			rank: 1,
			title: 'Opalite',
			artists: ['Taylor Swift'],
			album: 'The Life of a Showgirl',
			accent: NEON.cyan,
			drink: { name: 'Champagne, Straight From the Bottle', glass: 'flute', color: NEON.amber }
		},
		{
			rank: 2,
			title: 'Hit the Wall',
			artists: ['Gracie Abrams'],
			accent: NEON.pink,
			drink: { name: 'Whiskey Neat', glass: 'rocks', color: NEON.amber }
		},
		{
			rank: 3,
			title: 'DAISIES',
			artists: ['Justin Bieber'],
			album: 'SWAG',
			accent: NEON.lime,
			drink: { name: 'Aperol Spritz', glass: 'wine', color: NEON.amber }
		},
		{
			rank: 4,
			title: 'The Fate of Ophelia',
			artists: ['Taylor Swift'],
			album: 'The Life of a Showgirl',
			accent: NEON.violet,
			drink: { name: 'Gin Martini, Two Olives', glass: 'martini', color: NEON.cyan }
		},
		{
			rank: 5,
			title: 'thoughts i have while lying in bed',
			artists: ['The Maine', 'Beach Weather'],
			accent: NEON.ice,
			drink: { name: 'Gas Station Coffee', glass: 'mug', color: NEON.amber }
		},
		{
			rank: 6,
			title: 'Man I Need',
			artists: ['Olivia Dean'],
			accent: NEON.amber,
			drink: { name: 'French 75', glass: 'coupe', color: NEON.pink }
		},
		{
			rank: 7,
			title: 'Risk',
			artists: ['Gracie Abrams'],
			accent: NEON.red,
			drink: { name: 'Tequila Shot, No Lime', glass: 'shot', color: NEON.lime }
		},
		{
			rank: 8,
			title: 'SPEED DEMON',
			artists: ['Justin Bieber'],
			album: 'SWAG II',
			accent: NEON.cyan,
			drink: { name: 'Vodka Red Bull', glass: 'highball', color: NEON.red }
		},
		{
			rank: 9,
			title: 'Sally, When The Wine Runs Out',
			artists: ['ROLE MODEL'],
			accent: NEON.pink,
			drink: { name: 'Boxed Wine, Room Temp', glass: 'wine', color: NEON.violet }
		},
		{
			rank: 10,
			title: 'Backwards',
			artists: ['Jonas Brothers'],
			accent: NEON.amber,
			drink: { name: 'Ice Cold Pilsner', glass: 'pint', color: NEON.amber }
		},
		{
			rank: 11,
			title: 'drop dead',
			artists: ['Olivia Rodrigo'],
			accent: NEON.violet,
			drink: { name: 'Cherry Coke', glass: 'can', color: NEON.red }
		},
		{
			rank: 12,
			title: 'Elizabeth Taylor',
			artists: ['Taylor Swift'],
			album: 'The Life of a Showgirl',
			accent: NEON.white,
			drink: { name: 'Dirty Martini', glass: 'martini', color: NEON.lime }
		}
	],
	albums: { blurb: 'Placeholder — billboards coming in the next pass.', items: [] },
	performance: {
		title: 'Bieberchella',
		artist: 'Justin Bieber',
		venue: 'Coachella 2026',
		link: 'https://youtu.be/f_iCC1D0DT8',
		youtubeId: 'f_iCC1D0DT8',
		note: 'Placeholder note. None other than Bieberchella. Pull into the drive-in, kill the engine, and press play.'
	}
};
