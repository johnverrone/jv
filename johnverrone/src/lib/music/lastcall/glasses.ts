import type { Glass } from '../2026';

/**
 * Neon tube outlines for each drink glass. Units are roughly meters in sign
 * space: origin at bottom-center, glasses are ~3 tall.
 */
export interface Stroke {
	pts: [number, number][];
	closed?: boolean;
	/** Catmull-Rom through the points instead of straight segments. */
	smooth?: boolean;
}

const arc = (
	cx: number,
	cy: number,
	rx: number,
	ry: number,
	from: number,
	to: number,
	steps = 14
): [number, number][] => {
	const pts: [number, number][] = [];
	for (let i = 0; i <= steps; i++) {
		const t = from + ((to - from) * i) / steps;
		pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
	}
	return pts;
};

const circle = (cx: number, cy: number, r: number): Stroke => ({
	pts: arc(cx, cy, r, r, 0, Math.PI * 2, 10).slice(0, -1),
	closed: true,
	smooth: true
});

const stemAndFoot = (top: number, footW = 0.65): Stroke[] => [
	{
		pts: [
			[0, top],
			[0, 0.12]
		]
	},
	{
		pts: [
			[-footW, 0],
			[0, 0.12],
			[footW, 0]
		],
		smooth: true
	}
];

export const GLASSES: Record<Glass, Stroke[]> = {
	rocks: [
		{
			pts: [
				[-0.95, 2.0],
				[-0.78, 0],
				[0.78, 0],
				[0.95, 2.0]
			]
		},
		{
			pts: [
				[-0.86, 1.15],
				[0.86, 1.15]
			]
		},
		{
			pts: [
				[-0.4, 0.85],
				[0.02, 1.28],
				[0.42, 0.86],
				[0, 0.45]
			],
			closed: true
		}
	],
	coupe: [
		{ pts: arc(0, 2.6, 1.25, 0.95, Math.PI, Math.PI * 2, 18), smooth: true },
		{
			pts: [
				[-1.12, 2.3],
				[1.12, 2.3]
			]
		},
		...stemAndFoot(1.65)
	],
	martini: [
		{
			pts: [
				[-1.3, 2.9],
				[0, 1.5],
				[1.3, 2.9]
			]
		},
		{
			pts: [
				[-1.3, 2.9],
				[1.3, 2.9]
			]
		},
		...stemAndFoot(1.5),
		circle(0.22, 2.25, 0.2),
		{
			pts: [
				[0.32, 2.42],
				[0.85, 3.25]
			]
		}
	],
	highball: [
		{
			pts: [
				[-0.62, 3.0],
				[-0.62, 0],
				[0.62, 0],
				[0.62, 3.0]
			]
		},
		{
			pts: [
				[-0.62, 2.35],
				[0.62, 2.35]
			]
		},
		{
			pts: [
				[0.05, 0.5],
				[0.48, 3.6]
			]
		}
	],
	wine: [
		{
			pts: [[-0.72, 3.15], ...arc(0, 2.3, 0.88, 0.82, Math.PI, Math.PI * 2, 16), [0.72, 3.15]],
			smooth: true
		},
		{
			pts: [
				[-0.8, 2.1],
				[0.8, 2.1]
			]
		},
		...stemAndFoot(1.48)
	],
	pint: [
		{
			pts: [
				[-0.8, 3.1],
				[-0.62, 0],
				[0.62, 0],
				[0.8, 3.1]
			]
		},
		{
			pts: [
				[-0.77, 2.6],
				[-0.4, 2.72],
				[0, 2.58],
				[0.4, 2.72],
				[0.77, 2.6]
			],
			smooth: true
		}
	],
	shot: [
		{
			pts: [
				[-0.62, 1.7],
				[-0.46, 0],
				[0.46, 0],
				[0.62, 1.7]
			]
		},
		{
			pts: [
				[-0.58, 1.2],
				[0.58, 1.2]
			]
		}
	],
	mug: [
		{
			pts: [
				[-0.85, 2.1],
				[-0.85, 0],
				[0.85, 0],
				[0.85, 2.1]
			]
		},
		{
			pts: [
				[0.85, 1.7],
				[1.3, 1.6],
				[1.38, 1.05],
				[1.28, 0.62],
				[0.85, 0.5]
			],
			smooth: true
		},
		{
			pts: [
				[-0.3, 2.4],
				[-0.1, 2.7],
				[-0.35, 3.0],
				[-0.15, 3.35]
			],
			smooth: true
		},
		{
			pts: [
				[0.25, 2.4],
				[0.45, 2.7],
				[0.2, 3.0],
				[0.4, 3.35]
			],
			smooth: true
		}
	],
	can: [
		{
			pts: [
				[-0.65, 0.15],
				[-0.52, 0],
				[0.52, 0],
				[0.65, 0.15],
				[0.65, 2.6],
				[0.52, 2.8],
				[-0.52, 2.8],
				[-0.65, 2.6]
			],
			closed: true
		},
		{
			pts: [
				[-0.65, 1.3],
				[-0.22, 1.6],
				[0.22, 1.1],
				[0.65, 1.4]
			],
			smooth: true
		},
		{
			pts: [
				[-0.12, 2.8],
				[0.18, 3.0]
			]
		}
	],
	flute: [
		{
			pts: [
				[-0.42, 3.4],
				[-0.38, 2.3],
				[0, 1.55],
				[0.38, 2.3],
				[0.42, 3.4]
			],
			smooth: true
		},
		...stemAndFoot(1.55, 0.55),
		circle(0.02, 2.4, 0.07),
		circle(0.12, 2.75, 0.06),
		circle(-0.08, 3.05, 0.06)
	]
};
