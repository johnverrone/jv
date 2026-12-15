/* GLSL for "Last Call". Shared noise helpers are inlined per shader. */

const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){
	vec2 i = floor(p), f = fract(p);
	vec2 u = f*f*(3.0-2.0*f);
	return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), u.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

/* ------------------------------------------------------------------ road */

/** Built at runtime because the road curve is baked into the GLSL. */
export const makeRoadShader = (curve: string) => ({
	name: 'WetRoad',
	uniforms: {
		color: { value: null },
		tDiffuse: { value: null },
		textureMatrix: { value: null },
		uTime: { value: 0 },
		uCam: { value: [0, 0, 0] },
		uCamF: { value: [0, 0, -1] },
		uFogColor: { value: [0, 0, 0] },
		uFogDensity: { value: 0.009 },
		uDawn: { value: 0 },
		uLampStart: { value: 0 },
		uLampSpacing: { value: 36 },
		uLampPower: { value: 1 },
		uHeadlightPower: { value: 1 },
		uTunnel: { value: [0, 0] },
		uTunnelSpacing: { value: 8 }
	},
	vertexShader: /* glsl */ `
		uniform mat4 textureMatrix;
		varying vec4 vRefl;
		varying vec3 vWorld;
		void main(){
			vRefl = textureMatrix * vec4(position, 1.0);
			vec4 w = modelMatrix * vec4(position, 1.0);
			vWorld = w.xyz;
			gl_Position = projectionMatrix * viewMatrix * w;
		}
	`,
	fragmentShader: /* glsl */ `
		uniform vec3 color;
		uniform sampler2D tDiffuse;
		uniform float uTime, uFogDensity, uDawn, uLampStart, uLampSpacing, uLampPower, uHeadlightPower, uTunnelSpacing;
		uniform vec3 uCam, uCamF, uFogColor;
		uniform vec2 uTunnel;
		varying vec4 vRefl;
		varying vec3 vWorld;
		${NOISE}
		${curve}
		float band(float x, float c, float w){ return smoothstep(w, w*0.5, abs(x-c)); }

		void main(){
			// road space: p.x = meters right of the centerline, p.y = depth
			vec2 w = vWorld.xz;
			float sl = roadX(w.y - 0.5) - roadX(w.y + 0.5);
			vec2 p = vec2((w.x - roadX(w.y)) / sqrt(1.0 + sl*sl), w.y);
			float ax = abs(p.x);
			float inT = step(uTunnel.y, p.y) * step(p.y, uTunnel.x);
			float grit = noise(p*14.0)*0.5 + noise(p*47.0)*0.5;

			float road = 1.0 - smoothstep(4.3, 4.5, ax);
			float shoulder = (1.0 - road) * (1.0 - smoothstep(5.8, 6.6, ax));
			float dirt = 1.0 - road - shoulder;

			vec3 albedo = vec3(0.05, 0.052, 0.06) * (0.7 + 0.6*grit) * road
				+ vec3(0.08, 0.075, 0.07) * (0.5 + grit) * shoulder
				+ vec3(0.03, 0.032, 0.03) * (0.5 + fbm(p*0.4)) * dirt;

			// paint: double yellow center, white edges, dashed... no, two-lane highway
			float yellow = band(p.x, -0.16, 0.07) + band(p.x, 0.16, 0.07);
			float white = band(ax, 4.1, 0.08);
			float wear = smoothstep(0.25, 0.6, noise(p*vec2(3.0, 0.6)));
			float paint = (yellow + white) * wear;
			albedo = mix(albedo, vec3(0.75, 0.55, 0.12), yellow*wear);
			albedo = mix(albedo, vec3(0.8), white*wear);

			// sodium streetlight pools, lamps alternate sides
			float jf = (uLampStart - p.y) / uLampSpacing;
			vec3 lamps = vec3(0.0);
			for (int k = -1; k <= 1; k++){
				float j = floor(jf + 0.5) + float(k);
				float side = mod(j, 2.0) < 0.5 ? 1.0 : -1.0;
				vec2 d = p - vec2(side*4.0, uLampStart - j*uLampSpacing);
				lamps += exp(-dot(d,d) / 34.0);
			}
			vec3 light = vec3(1.0, 0.52, 0.2) * lamps * 1.7 * uLampPower * (1.0 - inT);

			// tunnel: a sodium lamp on the ceiling every few meters
			float tdz = mod(p.y - uTunnel.x, uTunnelSpacing) - uTunnelSpacing*0.5;
			float tl = exp(-tdz*tdz/9.0) * exp(-p.x*p.x/40.0) * 1.5 + 0.22;
			light += vec3(1.0, 0.55, 0.22) * tl * inT;

			// our headlights point where the car points, not where the road goes
			vec2 dc = w - uCam.xz;
			float ahead = dot(dc, uCamF.xz);
			float side = dot(dc, vec2(-uCamF.z, uCamF.x));
			float beam = 0.0;
			for (int s = 0; s < 2; s++){
				float hx = (s == 0 ? -0.75 : 0.75);
				float spread = 0.5 + ahead*0.2;
				beam += exp(-(side - hx)*(side - hx) / (2.0*spread*spread));
			}
			beam *= smoothstep(1.0, 6.0, ahead) * exp(-ahead/30.0);
			light += vec3(1.0, 0.92, 0.78) * beam * 1.65 * uHeadlightPower;
			light += (vec3(0.06, 0.07, 0.11) + uDawn * vec3(0.55, 0.38, 0.4)) * (1.0 - inT*0.7);

			vec3 col = albedo * light;

			// Retroreflective cat's-eye road studs (amber center + cool edge dots) flaring in headlights
			float studHit = smoothstep(2.0, 9.0, ahead) * exp(-ahead / 58.0) * (0.25 + 0.75 * uHeadlightPower) * (1.0 - uDawn * 0.5);
			float dzC = mod(p.y, 9.0) - 4.5;
			float centerStud = smoothstep(0.16, 0.03, length(vec2(p.x, dzC)));
			float dzE = mod(p.y + 4.5, 18.0) - 9.0;
			float edgeStud = smoothstep(0.15, 0.03, length(vec2(ax - 4.1, dzE)));
			col += vec3(2.4, 1.35, 0.22) * centerStud * studHit;
			col += vec3(0.85, 1.45, 1.85) * edgeStud * studHit * 0.85;

			// wet reflection: puddles are glassy with subtle rain ripples, the rest is a streaky smear
			float puddle = smoothstep(0.48, 0.71, fbm(p*vec2(0.28, 0.18) + 4.0));
			float wet = (road*mix(0.48, 1.0, puddle) + shoulder*0.18) * (1.0 - paint*0.58) * (1.0 - inT*0.28);
			vec2 rpCell = floor(p * 1.6);
			vec2 rpF = fract(p * 1.6) - 0.5;
			float rpSeed = hash(rpCell);
			float rpT = fract(uTime * 0.55 + rpSeed * 7.0);
			float rpDist = length(rpF);
			float ripple = sin((rpDist - rpT * 0.45) * 42.0) * smoothstep(0.12, 0.0, abs(rpDist - rpT * 0.45)) * (1.0 - rpT) * puddle * (1.0 - inT);
			vec2 wob = (vec2(noise(p*vec2(1.2, 0.5) + uTime*0.05), noise(p*vec2(1.2, 0.5) + 19.0)) - 0.5) * mix(0.018, 0.003, puddle)
				+ normalize(rpF + 0.001) * ripple * 0.0045;
			// smear vertically like light on wet asphalt; per-pixel jitter hides the taps
			vec3 refl = vec3(0.0);
			float streak = mix(0.035, 0.007, puddle);
			float jit = hash(gl_FragCoord.xy + fract(uTime)*17.0);
			for (int i = 0; i < 8; i++){
				vec4 uv = vRefl;
				float o = ((float(i) + jit) / 8.0 - 0.5) * streak;
				uv.xy += (wob + vec2(0.0, o)) * uv.w;
				refl += texture2DProj(tDiffuse, uv).rgb;
			}
			refl /= 8.0;
			vec3 V = normalize(uCam - vWorld);
			float fres = 0.34 + 0.66*pow(1.0 - clamp(V.y, 0.0, 1.0), 2.8);
			col += refl * wet * fres * 1.05;

			float dist = length(vWorld - uCam);
			float f = 1.0 - exp(-pow(uFogDensity*dist, 2.0));
			col = mix(col, uFogColor, f);
			gl_FragColor = vec4(col, 1.0);
		}
	`
});

/* ------------------------------------------------------------------- sky */

export const skyShader = {
	uniforms: {
		uTime: { value: 0 },
		uDawn: { value: 0 },
		uFogColor: { value: [0, 0, 0] }
	},
	vertexShader: /* glsl */ `
		varying vec3 vDir;
		void main(){
			vDir = position;
			gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		}
	`,
	fragmentShader: /* glsl */ `
		uniform float uTime, uDawn;
		uniform vec3 uFogColor;
		varying vec3 vDir;
		float h1(float x){ return fract(sin(x*127.1)*43758.5453); }
		float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i+1.0), f*f*(3.0-2.0*f)); }
		float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x+p.y)*p.z); }

		void main(){
			vec3 d = normalize(vDir);
			float h = d.y;
			float az = atan(d.x, -d.z);

			vec3 night = mix(vec3(0.1, 0.05, 0.1), vec3(0.018, 0.022, 0.055), smoothstep(0.0, 0.16, h));
			night = mix(night, vec3(0.004, 0.005, 0.014), smoothstep(0.14, 0.7, h));
			night += vec3(0.3, 0.08, 0.13) * exp(-max(h, 0.0)*16.0) * (0.35 + 0.65*smoothstep(1.2, 0.0, abs(az)));

			// distant city: a big one dead ahead, a smaller one off to the left
			float city = smoothstep(0.8, 0.12, abs(az - 0.05)) + 0.65*smoothstep(0.32, 0.04, abs(az + 1.5));
			float night1 = 1.0 - smoothstep(0.0, 0.8, uDawn);
			// sodium/neon haze over the city
			night += vec3(0.34, 0.07, 0.24) * city * exp(-max(h, 0.0)*20.0) * night1;
			night += vec3(0.05, 0.12, 0.16) * city * exp(-max(h, 0.0)*7.0) * night1;
			// two searchlights sweeping out of downtown
			for (int k = 0; k < 2; k++) {
				float fk = float(k);
				vec2 o = vec2(0.05 + (fk - 0.5)*0.32, 0.02);
				float a = 0.42*sin(uTime*(0.21 + fk*0.07) + fk*2.1);
				vec2 dirB = vec2(sin(a), cos(a));
				vec2 pq = vec2(az, h) - o;
				float al = max(dot(pq, dirB), 0.0);
				float pe = abs(pq.x*dirB.y - pq.y*dirB.x);
				night += vec3(0.55, 0.6, 0.85) * step(0.0, dot(pq, dirB)) * exp(-pe/(0.0018 + al*0.022)) * exp(-al*2.6) * 0.085 * night1;
			}

			vec3 sp = d * 190.0;
			vec3 cell = floor(sp);
			vec3 fcell = fract(sp) - 0.5;
			float s = hash13(cell);
			vec3 jitter = (vec3(hash13(cell + 13.7), hash13(cell + 29.1), hash13(cell + 47.3)) - 0.5) * 0.55;
			float starDot = smoothstep(0.24, 0.04, length(fcell - jitter));
			float star = step(0.9965, s) * starDot * smoothstep(0.05, 0.34, h) * (0.55 + 0.45*sin(uTime*1.5 + s*300.0));
			night += vec3(0.84, 0.87, 1.0) * star * 0.75;

			vec3 dawn = mix(vec3(1.05, 0.42, 0.22), vec3(0.38, 0.18, 0.32), smoothstep(0.0, 0.2, h));
			dawn = mix(dawn, vec3(0.07, 0.08, 0.22), smoothstep(0.18, 0.8, h));
			vec3 sunDir = normalize(vec3(0.0, mix(-0.05, 0.045, uDawn), -1.0));
			float sd = max(dot(d, sunDir), 0.0);
			dawn += vec3(4.0, 1.9, 0.8) * smoothstep(0.99985, 0.9999, sd) * 3.0;
			dawn += vec3(1.4, 0.55, 0.25) * pow(sd, 18.0) * 0.6;

			vec3 col = mix(night, dawn, smoothstep(0.0, 1.0, uDawn));

			// Subtle coastal night/dawn cloud wisps catching city neon bounce & sunrise peach
			float cMask = smoothstep(0.04, 0.16, h) * smoothstep(0.58, 0.18, h);
			if (cMask > 0.001) {
				vec2 cuv = vec2(az * 2.4 + uTime * 0.006, h * 9.5);
				float cn = n1(cuv.x * 2.1 + n1(cuv.y * 1.7) * 1.8) * 0.6 + n1(cuv.x * 5.2 - cuv.y * 2.3) * 0.4;
				float wisp = smoothstep(0.46, 0.84, cn) * cMask;
				vec3 cloudNight = mix(vec3(0.16, 0.05, 0.18), vec3(0.07, 0.14, 0.22), smoothstep(-0.6, 0.6, sin(az * 2.0)));
				vec3 cloudDawn = vec3(0.95, 0.46, 0.32);
				col = mix(col, mix(cloudNight, cloudDawn, uDawn), wisp * 0.32);
			}

			// skyline (drawn before the ridge, so the hills cut off its base)
			float cols = az*46.0;
			float id = floor(cols);
			float r = h1(id + 17.0);
			float tower = step(0.9, r);
			float bh = city * (0.04 + 0.06*r*r*r + 0.015*h1(id*1.7 + 3.0) + tower*0.035);
			float inB = step(h, bh) * step(0.02, city);
			vec2 wc = vec2(floor(cols*4.0), floor(h*320.0));
			float lit = step(0.7, hash13(vec3(wc, id))) * step(0.35, fract(cols*4.0)) * step(0.4, fract(h*320.0));
			vec3 winC = mix(vec3(1.0, 0.72, 0.42), vec3(0.55, 0.9, 1.0), step(0.72, h1(wc.x + wc.y*3.1)));
			vec3 bcol = mix(vec3(0.014, 0.01, 0.028), vec3(0.17, 0.09, 0.15), uDawn) + winC*lit*0.4*night1;
			col = mix(col, bcol, inB);
			// red aircraft beacons on the tall ones
			float bx = fract(cols) - 0.5;
			float blink = step(0.5, fract(uTime*0.5 + r*7.0));
			col += vec3(1.6, 0.1, 0.08) * tower * city * blink * night1
				* exp(-(bx*9.0)*(bx*9.0)) * exp(-((h - bh - 0.003)*700.0)*((h - bh - 0.003)*700.0));

			float ridge = (0.01 + 0.03*n1(az*2.6 + 3.0) + 0.016*n1(az*9.0) + 0.005*n1(az*31.0)) * (1.0 - 0.55*min(city, 1.0));
			float m = smoothstep(ridge + 0.0015, ridge - 0.0015, h);
			col = mix(col, mix(vec3(0.008, 0.008, 0.016), vec3(0.16, 0.08, 0.12), uDawn), m);

			col = mix(col, uFogColor, smoothstep(0.0, -0.04, h));
			gl_FragColor = vec4(col, 1.0);
		}
	`
};

/* ------------------------------------------------------ rain on the glass */

export const rainShader = {
	uniforms: {
		tDiffuse: { value: null },
		uTime: { value: 0 },
		uRain: { value: 1 },
		uWiper: { value: 0 },
		uWipeClear: { value: 0 },
		uRes: { value: [1, 1] }
	},
	vertexShader: /* glsl */ `
		varying vec2 vUv;
		void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
	`,
	fragmentShader: /* glsl */ `
		uniform sampler2D tDiffuse;
		uniform float uTime, uRain, uWiper, uWipeClear;
		uniform vec2 uRes;
		varying vec2 vUv;

		float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }

		// beads that sit on the glass, fade in and out. xy = lens offset, z = mask
		vec3 beads(vec2 uv, float scale, float t, float density){
			vec2 g = uv*scale;
			vec2 id = floor(g);
			vec2 gv = fract(g) - 0.5;
			float n = h21(id);
			vec2 c = (vec2(n, h21(id + n)) - 0.5) * 0.7;
			float size = mix(0.1, 0.32, h21(id + 7.3));
			float life = fract(t*0.07 + n*9.0);
			float fade = smoothstep(0.0, 0.02, life) * smoothstep(1.0, 0.75, life) * step(n, density);
			vec2 d = gv - c;
			float m = smoothstep(size, size*0.7, length(d*vec2(1.0, 0.9))) * fade;
			return vec3(d/size*step(0.001, m), m);
		}

		// drops that run down the glass. xy = offset, z = mask, w = wiped trail
		vec4 runners(vec2 uv, float t){
			const float COLS = 7.0;
			vec2 g = vec2(uv.x*COLS, uv.y);
			float col = floor(g.x);
			float n = h21(vec2(col, 3.7));
			if (n < 0.35) return vec4(0.0);
			float speed = 0.04 + n*0.09;
			float cyc = t*speed + n*5.0;
			float headY = 1.25 - fract(cyc)*1.7;
			float x = (fract(g.x) - 0.5) - (n - 0.5)*0.5 - sin(g.y*9.0 + n*20.0)*0.06;
			vec2 d = vec2(x, (g.y - headY)*COLS*0.9);
			float head = smoothstep(0.2, 0.13, length(d));
			float above = g.y - headY;
			float trailZone = step(0.0, above) * smoothstep(0.45, 0.0, above);
			float cy = fract(g.y*28.0) - 0.5;
			float keep = step(0.55, h21(vec2(col, floor(g.y*28.0) + floor(cyc)*31.0)));
			float bead = smoothstep(0.07, 0.04, length(vec2(x, cy*COLS/28.0*0.9*4.0))) * trailZone * keep;
			float wiped = smoothstep(0.14, 0.05, abs(x)) * trailZone;
			float m = max(head, bead);
			return vec4(d*m*3.0 + vec2(x, cy)*bead, m, wiped);
		}

		// single windshield wiper blade + cleared sweep fan
		vec2 wiperBlade(vec2 auv, vec2 pivot, float reach, float angle, float maxCleared){
			vec2 p = auv - pivot;
			float r = length(p);
			float ang = atan(p.y, p.x); // 0 = right, PI/2 = up, PI = left
			float inRadius = smoothstep(reach + 0.02, reach - 0.02, r) * smoothstep(0.08, 0.14, r);
			// blade silhouette
			float dAng = abs(ang - angle);
			float bladeW = 0.011 / max(r, 0.18);
			float blade = smoothstep(bladeW * 1.4, bladeW * 0.45, dAng) * inRadius;
			// cleared arc between resting right angle (0.14 rad) and maxCleared
			float cleared = smoothstep(0.10, 0.18, ang) * smoothstep(maxCleared + 0.05, maxCleared - 0.02, ang) * inRadius;
			return vec2(blade, cleared);
		}

		void main(){
			vec2 uv = vUv;
			vec3 base = texture2D(tDiffuse, uv).rgb;
			if (uRain < 0.002 && uWiper <= 0.001){ gl_FragColor = vec4(base, 1.0); return; }

			float aspect = uRes.x / max(uRes.y, 1.0);
			vec2 auv = vec2(uv.x * aspect, uv.y);

			// Two tandem windshield wipers sweeping from right-rest to left-up and back
			float bladeMask = 0.0;
			float wipedFan = 0.0;
			if (uWiper > 0.001 || uWipeClear > 0.001) {
				float sweepAngle = mix(0.14, 2.38, uWiper);
				float clearedAngle = mix(0.14, 2.42, uWipeClear);
				float reach = aspect < 0.8 ? 0.96 : 0.92;
				vec2 p1 = vec2(aspect * 0.30, -0.05);
				vec2 p2 = vec2(aspect * 0.78, -0.05);
				vec2 w1 = wiperBlade(auv, p1, reach, sweepAngle, clearedAngle);
				vec2 w2 = wiperBlade(auv, p2, reach * 0.94, sweepAngle, clearedAngle);
				bladeMask = clamp(max(w1.x, w2.x) * step(0.002, uWiper), 0.0, 1.0);
				wipedFan = clamp(max(w1.y, w2.y) * step(0.005, uWipeClear), 0.0, 1.0);
			}

			float rainAmt = uRain * (1.0 - wipedFan * 0.92);
			vec3 a = beads(auv, 12.0, uTime, 0.5);
			vec3 b = beads(auv + 3.1, 26.0, uTime*1.3, 0.45);
			vec4 r = runners(auv, uTime);

			vec2 off = a.xy + b.xy + r.xy*0.6;
			float mask = clamp(a.z + b.z + r.z, 0.0, 1.0) * smoothstep(0.0, 0.25, rainAmt);
			float clear = clamp(r.w + mask + wipedFan * 0.96, 0.0, 1.0);

			// each drop is a tiny fisheye: flip and widen what's behind it
			vec2 luv = uv - off*0.085;
			vec3 lens = (texture2D(tDiffuse, luv).rgb*0.5
				+ texture2D(tDiffuse, luv + vec2(0.003, 0.0)).rgb*0.25
				+ texture2D(tDiffuse, luv - vec2(0.0, 0.003)).rgb*0.25) * 1.3;
			float rim = smoothstep(0.55, 1.0, length(off)) * mask;
			float spec = smoothstep(0.25, 0.0, length(off - vec2(-0.35, 0.45))) * mask;

			vec2 px = 8.0 / uRes;
			vec3 blur = base*0.2;
			for (int i = 0; i < 12; i++){
				float a2 = float(i) * 2.39996;
				float rr = sqrt(float(i) + 0.5) / 3.5;
				blur += texture2D(tDiffuse, uv + vec2(cos(a2), sin(a2))*rr*px).rgb * (0.8/12.0);
			}
			vec3 fogged = blur*0.82 + vec3(0.008, 0.01, 0.018);

			vec3 col = mix(base, fogged, rainAmt*(1.0 - clear)*0.9);
			col = mix(col, lens, mask);
			col *= 1.0 - rim*0.4;
			col += vec3(0.35, 0.33, 0.38) * spec * rainAmt;
			// subtle dark rubber wiper blade silhouette
			col = mix(col, vec3(0.015, 0.015, 0.02), bladeMask * 0.88);
			gl_FragColor = vec4(col, 1.0);
		}
	`
};

/* -------------------------------------------- final grade (sRGB space) */

export const gradeShader = {
	uniforms: {
		tDiffuse: { value: null },
		uTime: { value: 0 },
		uRes: { value: [1, 1] },
		uCA: { value: 0.0028 },
		uGrain: { value: 0.055 }
	},
	vertexShader: rainShader.vertexShader,
	fragmentShader: /* glsl */ `
		uniform sampler2D tDiffuse;
		uniform float uTime, uCA, uGrain;
		uniform vec2 uRes;
		varying vec2 vUv;
		float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
		void main(){
			vec2 uv = vUv;
			vec2 d = uv - 0.5;
			vec2 off = d * dot(d, d) * uCA * 4.0;
			vec3 col = vec3(
				texture2D(tDiffuse, uv - off).r,
				texture2D(tDiffuse, uv).g,
				texture2D(tDiffuse, uv + off).b
			);
			float vig = smoothstep(0.9, 0.3, length(d*vec2(1.0, 0.85))*1.15);
			col *= mix(0.45, 1.0, vig);
			float l = dot(col, vec3(0.299, 0.587, 0.114));
			col += vec3(-0.008, 0.0, 0.02) * (1.0 - l);
			col += (hash(floor(uv*uRes) + fract(uTime*7.0)*91.0) - 0.5) * uGrain;
			col *= 0.975 + 0.025*sin(uv.y*uRes.y*1.6);
			gl_FragColor = vec4(col, 1.0);
		}
	`
};

/* ----------------------------------------------------------- tunnel walls */

export const tunnelShader = {
	uniforms: {
		uCam: { value: [0, 0, 0] },
		uFogColor: { value: [0, 0, 0] },
		uFogDensity: { value: 0.009 },
		uZ0: { value: 0 },
		uSpacing: { value: 8 }
	},
	vertexShader: /* glsl */ `
		attribute vec2 aRoad;
		varying vec2 vRoad;
		varying vec3 vWorld;
		void main(){
			vRoad = aRoad;
			vec4 w = modelMatrix * vec4(position, 1.0);
			vWorld = w.xyz;
			gl_Position = projectionMatrix * viewMatrix * w;
		}
	`,
	fragmentShader: /* glsl */ `
		uniform vec3 uCam, uFogColor;
		uniform float uFogDensity, uZ0, uSpacing;
		varying vec2 vRoad;
		varying vec3 vWorld;
		void main(){
			float z = vRoad.x;
			float u = vRoad.y;
			float h = vWorld.y;
			float dz = mod(z - uZ0, uSpacing) - uSpacing*0.5;
			float lamp = exp(-dz*dz / mix(10.0, 3.0, smoothstep(4.5, 6.6, h)));
			float l = 0.05 + lamp * mix(0.25, 1.6, smoothstep(0.5, 6.6, h));

			vec2 tile = vec2(u*70.0, z*3.2);
			float grout = max(smoothstep(0.86, 1.0, fract(tile.x)), smoothstep(0.84, 1.0, fract(tile.y)));
			float id = fract(sin(dot(floor(tile), vec2(12.9898, 78.233))) * 43758.5453);
			// soot streaks run down from the ceiling, grime builds up near the road
			float soot = fract(sin(floor(z*0.7)*91.7)*4375.5) * smoothstep(3.0, 6.6, h);
			vec3 base = vec3(0.13, 0.125, 0.115) * (0.8 + 0.35*id) * (1.0 - grout*0.6) * (1.0 - soot*0.5);
			float stripe = step(1.1, h) * step(h, 1.55);
			base = mix(base, vec3(0.02, 0.14, 0.15), stripe);
			base *= mix(0.25, 1.0, smoothstep(0.0, 2.8, h));
			vec3 col = base * vec3(1.0, 0.56, 0.26) * l * 1.4;

			float dist = length(vWorld - uCam);
			col = mix(col, uFogColor, 1.0 - exp(-pow(uFogDensity*dist, 2.0)));
			gl_FragColor = vec4(col, 1.0);
		}
	`
};

/* ------------------------- retroreflective stuff that lights up in headlights */

export const retroShader = {
	uniforms: {
		uColor: { value: [1, 1, 1] },
		uGain: { value: 3 },
		uMap: { value: null },
		uCam: { value: [0, 0, 0] },
		uCamF: { value: [0, 0, -1] },
		uFogColor: { value: [0, 0, 0] },
		uFogDensity: { value: 0.009 }
	},
	vertexShader: /* glsl */ `
		attribute float aFlip;
		varying vec2 vUv;
		varying vec3 vWorld;
		void main(){
			vUv = vec2(aFlip > 0.5 ? 1.0 - uv.x : uv.x, uv.y);
			#ifdef USE_INSTANCING
				vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
			#else
				vec4 w = modelMatrix * vec4(position, 1.0);
			#endif
			vWorld = w.xyz;
			gl_Position = projectionMatrix * viewMatrix * w;
		}
	`,
	fragmentShader: /* glsl */ `
		uniform vec3 uColor, uCam, uCamF, uFogColor;
		uniform float uGain, uFogDensity;
		#ifdef USE_RETRO_MAP
			uniform sampler2D uMap;
		#endif
		varying vec2 vUv;
		varying vec3 vWorld;
		void main(){
			vec3 d = vWorld - uCam;
			float ahead = dot(d, uCamF);
			float off = length(d - uCamF*ahead);
			float spread = 1.5 + max(ahead, 0.0)*0.22;
			float hit = smoothstep(1.0, 8.0, ahead) * exp(-ahead/60.0) * exp(-off*off/(2.0*spread*spread));
			vec3 base = uColor;
			float alpha = 1.0;
			#ifdef USE_RETRO_MAP
				vec4 tx = texture2D(uMap, vUv);
				base *= tx.rgb;
				alpha = tx.a;
			#endif
			vec3 col = base * (0.04 + hit*uGain);
			float dist = length(d);
			col = mix(col, uFogColor, 1.0 - exp(-pow(uFogDensity*dist, 2.0)));
			gl_FragColor = vec4(col, alpha);
		}
	`
};
