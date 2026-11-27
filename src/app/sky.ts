import type { LngLat } from '@/lib/types';
import { cameraDistance, type Shot } from './flight';

/**
 * Life in the air: gulls circling over the city, a jet on its way out of the
 * Bay Area and an airliner high overhead. Everything has a real position and
 * height, and is projected through whichever camera is showing (the drawn
 * city or the photographed one), so it holds its place as the camera moves.
 * Drawn on a canvas laid over the picture.
 */

export interface SkyView {
  shot: Shot;
  width: number;
  height: number;
}

/** A kind of bird: how big it is drawn, how it is coloured and how it flies. */
interface Species {
  /** Half wingspan on screen, as a multiple of true size, and its limits in pixels. */
  size: number;
  min: number;
  max: number;
  /** Wing colour by day, and the dark edge that makes it read against a bright sky. */
  wing: string;
  edge: string;
  /** Metres per second. */
  speed: number;
  /** Wingbeats per second, and the share of the time spent beating rather than gliding. */
  beat: number;
  flapping: number;
  /** How bent the wing is: gulls are an "M", hawks and pelicans hold theirs flat. */
  bend: number;
  /** A spot of colour on the head, for the parrots. */
  cap?: string;
}

const SPECIES = {
  gull: { size: 3.4, min: 3, max: 11, wing: 'rgba(250,250,248,0.95)', edge: 'rgba(34,40,50,0.5)', speed: 9, beat: 2.4, flapping: 0.62, bend: 0.22 },
  // Brown pelicans cross the waterfront in a line, low and slow, hardly beating their wings.
  pelican: { size: 3.6, min: 4, max: 15, wing: 'rgba(92,78,66,0.96)', edge: 'rgba(30,24,20,0.5)', speed: 11, beat: 1.1, flapping: 0.3, bend: 0.1 },
  // The wild parrots of Telegraph Hill: small, green, loud and fast.
  parrot: { size: 3.2, min: 2.4, max: 7, wing: 'rgba(58,170,74,0.97)', edge: 'rgba(16,60,26,0.55)', speed: 15, beat: 6, flapping: 0.9, bend: 0.3, cap: 'rgba(214,50,44,0.95)' },
  // A red-tailed hawk turning on the updraught over the hill, wings held flat.
  hawk: { size: 4, min: 4, max: 14, wing: 'rgba(120,84,52,0.96)', edge: 'rgba(40,26,14,0.55)', speed: 8, beat: 1.4, flapping: 0.08, bend: 0.05 },
  pigeon: { size: 3, min: 2.2, max: 6.5, wing: 'rgba(138,146,160,0.96)', edge: 'rgba(40,44,54,0.55)', speed: 14, beat: 5, flapping: 0.8, bend: 0.28 },
  crow: { size: 3.2, min: 2.6, max: 8, wing: 'rgba(22,22,26,0.96)', edge: 'rgba(0,0,0,0.3)', speed: 10, beat: 3, flapping: 0.7, bend: 0.2 },
} satisfies Record<string, Species>;

interface Bird {
  kind: keyof typeof SPECIES;
  /** Where the flock circles: a fixed place, or null to drift after the camera. */
  home: LngLat | null;
  radius: number;
  /** Below 1 the circle is squashed into a long oval, so a flock passes by in a line. */
  squash: number;
  /** Compass bearing of the oval's long side. */
  along: number;
  height: number;
  angle: number;
  clockwise: number;
  wobble: number;
  flap: number;
}

interface Plane {
  from: LngLat;
  to: LngLat;
  /** Metres above the streets. */
  height: number;
  /** Metres per second. */
  speed: number;
  /** Seconds between one pass and the next, and where in that cycle it starts. */
  every: number;
  offset: number;
  /** Wingspan in metres, and whether it leaves a contrail. */
  span: number;
  trail: boolean;
}

const PLANES: Plane[] = [
  // Climbing out over the bay and the Golden Gate.
  { from: [-122.3, 37.846], to: [-122.56, 37.792], height: 1500, speed: 115, every: 250, offset: 40, span: 36, trail: false },
  // A long-haul flight at cruising height.
  { from: [-122.53, 37.69], to: [-122.31, 37.91], height: 9500, speed: 235, every: 190, offset: 120, span: 60, trail: true },
  // A small plane sightseeing along the waterfront.
  { from: [-122.47, 37.822], to: [-122.37, 37.806], height: 600, speed: 55, every: 330, offset: 200, span: 11, trail: false },
];

const RAD = Math.PI / 180;

/** A projector for one camera position: world point to screen point and scale. */
function projector(view: SkyView) {
  const { shot, width, height } = view;
  const D = cameraDistance(shot, height);
  const b = shot.bearing * RAD;
  const p = Math.min(89, Math.max(0, shot.pitch)) * RAD;
  const kx = 111320 * Math.cos(shot.look[1] * RAD);
  // Camera position east, north and up of the point it looks at.
  const cx = -Math.sin(b) * D * Math.sin(p);
  const cy = -Math.cos(b) * D * Math.sin(p);
  const cz = D * Math.cos(p);
  const f = [Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p)];
  const r = [Math.cos(b), -Math.sin(b), 0];
  const u = [Math.sin(b) * Math.cos(p), Math.cos(b) * Math.cos(p), Math.sin(p)];
  const F = height / 2 / Math.tan((shot.lens * RAD) / 2);
  return (at: LngLat, up: number): { x: number; y: number; scale: number } | null => {
    const vx = (at[0] - shot.look[0]) * kx - cx;
    const vy = (at[1] - shot.look[1]) * 111320 - cy;
    const vz = up - cz;
    const z = vx * f[0] + vy * f[1] + vz * f[2];
    if (z < 4) return null;
    const x = vx * r[0] + vy * r[1];
    const y = vx * u[0] + vy * u[1] + vz * u[2];
    return { x: width / 2 + (F * x) / z, y: height / 2 - (F * y) / z, scale: F / z };
  };
}

export function startSky(canvas: HTMLCanvasElement, view: () => SkyView | null, night: () => boolean): () => void {
  const g = canvas.getContext('2d');
  if (!g) return () => undefined;
  const birds: Bird[] = [];
  let seed = 11;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const flock = (kind: Bird['kind'], count: number, home: LngLat | null, radius: [number, number], height: [number, number], shape?: { squash: number; along: number; line?: boolean }) => {
    const turnsClockwise = rand() < 0.5 ? 1 : -1;
    const lead = rand() * Math.PI * 2;
    for (let i = 0; i < count; i++)
      birds.push({
        kind,
        home,
        // In a line, each bird follows the one in front around the same oval.
        radius: shape?.line ? radius[0] : radius[0] + rand() * (radius[1] - radius[0]),
        squash: shape?.squash ?? 1,
        along: shape?.along ?? 0,
        height: shape?.line ? height[0] + i * 0.6 : height[0] + rand() * (height[1] - height[0]),
        angle: shape?.line ? lead - i * 0.035 * turnsClockwise : rand() * Math.PI * 2,
        clockwise: shape?.line ? turnsClockwise : rand() < 0.5 ? 1 : -1,
        wobble: shape?.line ? 0 : rand() * 10,
        flap: rand() * 10,
      });
  };
  // Gulls over the camera, the shore and Telegraph Hill.
  flock('gull', 7, null, [55, 225], [35, 110]);
  flock('gull', 6, [-122.4235, 37.8083], [55, 225], [35, 110]);
  flock('gull', 5, [-122.4059, 37.8025], [55, 225], [35, 110]);
  // A squadron of pelicans working along the northern waterfront.
  flock('pelican', 7, [-122.4135, 37.8098], [620, 620], [14, 14], { squash: 0.12, along: 80, line: true });
  // The Telegraph Hill parrots, in a tight noisy flock.
  flock('parrot', 9, [-122.4058, 37.8018], [40, 95], [30, 55]);
  // Hawks high over Russian Hill, and one that follows the camera.
  flock('hawk', 2, [-122.4186, 37.8012], [140, 240], [190, 260]);
  flock('hawk', 1, null, [220, 260], [230, 250]);
  // Pigeons wheeling low over the streets, and a few crows.
  flock('pigeon', 11, null, [35, 80], [18, 34]);
  flock('pigeon', 9, [-122.4104, 37.7986], [30, 70], [16, 30]);
  flock('crow', 3, null, [70, 150], [25, 60]);

  let follow: LngLat | null = null;
  let raf = 0;
  let last = performance.now();
  let sizedFor = '';

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const t = now / 1000;
    const v = view();
    if (!v || v.width < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = `${v.width}x${v.height}x${dpr}`;
    if (size !== sizedFor) {
      sizedFor = size;
      canvas.width = Math.round(v.width * dpr);
      canvas.height = Math.round(v.height * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, v.width, v.height);
    // Looking straight down there is no sky to put anything in.
    if (v.shot.pitch < 20) return;
    const project = projector(v);
    const dark = night();
    const inView = (q: { x: number; y: number }, pad: number) => q.x > -pad && q.x < v.width + pad && q.y > -pad && q.y < v.height + pad;

    // Planes first, so the gulls pass in front of them.
    for (const plane of PLANES) {
      const kx = 111320 * Math.cos(plane.from[1] * RAD);
      const dx = (plane.to[0] - plane.from[0]) * kx;
      const dy = (plane.to[1] - plane.from[1]) * 111320;
      const length = Math.hypot(dx, dy);
      const s = ((t + plane.offset) % plane.every) * plane.speed;
      if (s > length) continue;
      const at = (m: number): LngLat => [plane.from[0] + ((dx / length) * m) / kx, plane.from[1] + ((dy / length) * m) / 111320];
      const here = project(at(s), plane.height);
      const ahead = project(at(s + 150), plane.height);
      if (!here || !ahead || !inView(here, 60)) continue;
      const angle = Math.atan2(ahead.y - here.y, ahead.x - here.x);
      const span = Math.max(dark ? 3 : 4.5, Math.min(30, here.scale * plane.span * 2.2));
      if (plane.trail && !dark) {
        // The contrail: a pale line that widens and fades behind the plane.
        let prev = here;
        for (let i = 1; i <= 14; i++) {
          const q = project(at(Math.max(0, s - i * 420)), plane.height);
          if (!q) break;
          g.strokeStyle = `rgba(255,255,255,${0.5 * (1 - i / 15)})`;
          g.lineWidth = 1 + i * 0.22;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(prev.x, prev.y);
          g.lineTo(q.x, q.y);
          g.stroke();
          prev = q;
          if (s - i * 420 <= 0) break;
        }
      }
      g.save();
      g.translate(here.x, here.y);
      g.rotate(angle);
      if (dark) {
        // At night a plane is its lights: steady red and green on the wingtips, a white strobe.
        const dot = (x: number, y: number, radius: number, colour: string) => {
          g.fillStyle = colour;
          g.beginPath();
          g.arc(x, y, radius, 0, Math.PI * 2);
          g.fill();
        };
        dot(0, -span * 0.5, 1.3, 'rgba(255,70,60,0.95)');
        dot(0, span * 0.5, 1.3, 'rgba(90,255,140,0.95)');
        if ((t * 1.1 + plane.offset) % 1 < 0.12) {
          dot(-span * 0.2, 0, 5, 'rgba(255,255,255,0.25)');
          dot(-span * 0.2, 0, 2, 'rgba(255,255,255,1)');
        }
      } else {
        g.lineCap = 'round';
        g.lineJoin = 'round';
        const body = (colour: string, grow: number) => {
          g.strokeStyle = colour;
          g.lineWidth = Math.max(1.2, span * 0.11) + grow;
          g.beginPath();
          g.moveTo(-span * 0.55, 0);
          g.lineTo(span * 0.55, 0);
          g.stroke();
          g.lineWidth = Math.max(1, span * 0.075) + grow;
          g.beginPath(); // swept wings
          g.moveTo(-span * 0.12, -span * 0.5);
          g.lineTo(span * 0.1, 0);
          g.lineTo(-span * 0.12, span * 0.5);
          g.stroke();
          g.beginPath(); // tailplane
          g.moveTo(-span * 0.56, -span * 0.18);
          g.lineTo(-span * 0.46, 0);
          g.lineTo(-span * 0.56, span * 0.18);
          g.stroke();
        };
        body('rgba(40,52,70,0.55)', 1.4);
        body('rgba(250,251,252,0.98)', 0);
      }
      g.restore();
    }

    // The camera's flock drifts after it rather than snapping, so it reads as birds, not a HUD.
    const c = v.shot.look;
    follow = follow ? [follow[0] + (c[0] - follow[0]) * Math.min(1, dt * 0.5), follow[1] + (c[1] - follow[1]) * Math.min(1, dt * 0.5)] : c;
    for (const b of birds) {
      const kind: Species = SPECIES[b.kind];
      const home = b.home ?? follow;
      const r = b.radius + (b.wobble ? 22 * Math.sin(t * 0.21 + b.wobble) : 0);
      b.angle += (b.clockwise * kind.speed * dt) / r;
      const kx = 111320 * Math.cos(home[1] * RAD);
      const tilt = b.along * RAD;
      const spot = (a: number): LngLat => {
        // A circle, or an oval laid along a compass bearing.
        const long = r * Math.cos(a);
        const short = r * b.squash * Math.sin(a);
        return [home[0] + (long * Math.sin(tilt) + short * Math.cos(tilt)) / kx, home[1] + (long * Math.cos(tilt) - short * Math.sin(tilt)) / 111320];
      };
      const height = b.height + (b.wobble ? 9 * Math.sin(t * 0.4 + b.wobble * 2) : 0);
      const here = project(spot(b.angle), height);
      const ahead = project(spot(b.angle + (b.clockwise * 12) / r), height);
      if (!here || !ahead || !inView(here, 40) || here.scale > 30) continue;
      // Drawn a few times life size, or they would be specks.
      const span = Math.max(kind.min, Math.min(kind.max, here.scale * kind.size));
      // Birds bank a little into their turn.
      const bank = Math.max(-0.45, Math.min(0.45, ((ahead.x - here.x) / 12) * 0.12)) * b.clockwise;
      // Flap in bursts, then glide.
      const cycle = (t * 0.33 + b.flap) % 1;
      const beat = cycle < kind.flapping ? Math.sin((t * kind.beat * 3.1 + b.flap) * 2) : 0.3;
      const lift = span * 0.42 * beat;
      g.save();
      g.translate(here.x, here.y);
      g.rotate(bank);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const wing = (colour: string, width: number) => {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(-span, -lift);
        g.quadraticCurveTo(-span * 0.45, -lift * 0.2 - span * kind.bend, 0, 0);
        g.quadraticCurveTo(span * 0.45, -lift * 0.2 - span * kind.bend, span, -lift);
        g.stroke();
      };
      const thick = b.kind === 'hawk' || b.kind === 'pelican' ? 0.2 : 0.13;
      if (dark) wing('rgba(190,200,225,0.4)', Math.max(0.8, span * thick)); // a pale shape against the night
      else {
        wing(kind.edge, Math.max(1.5, span * thick * 2));
        wing(kind.wing, Math.max(0.8, span * thick));
        if (kind.cap && span > 3) {
          g.fillStyle = kind.cap;
          g.beginPath();
          g.arc(0, -span * 0.12, Math.max(0.9, span * 0.16), 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
    }
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
  };
}

/** How far down the picture the horizon sits, in pixels from the top; negative when no sky shows. */
export function horizonY(view: SkyView): number {
  const f = view.height / 2 / Math.tan((view.shot.lens * RAD) / 2);
  return view.height / 2 - f * Math.tan((90 - view.shot.pitch) * RAD);
}

/** Where something in the sky (the moon) sits on screen, or null when it is out of view. */
export function skySpot(view: SkyView, azimuth: number, altitude: number): { x: number; y: number } | null {
  if (altitude < 2) return null;
  const f = view.height / 2 / Math.tan((view.shot.lens * RAD) / 2);
  const delta = ((azimuth - view.shot.bearing + 540) % 360) - 180;
  if (Math.abs(delta) > 70) return null;
  const lift = altitude + (90 - view.shot.pitch);
  if (lift >= 85) return null;
  const x = view.width / 2 + f * Math.tan(delta * RAD);
  const y = view.height / 2 - f * Math.tan(lift * RAD);
  if (x < -40 || x > view.width + 40 || y < 10 || y > horizonY(view)) return null;
  return { x, y };
}
