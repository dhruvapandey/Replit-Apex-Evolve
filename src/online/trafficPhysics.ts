import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { segmentObstacleIntersection, tankPositionBlocked, type SpatialPoint, type XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import { INFANTRY } from './infantry';
import type { OnlinePlayer, OnlineSnapshot, Point3 } from './protocol';

// These are also the cosmetic routes in human rooms. Local AI matches drive
// them on the simulation clock so the renderer, shots and AI see the same car.
export const streetLanes = [
  { left: -78.8, top: 2.8, right: 78.8, bottom: 107.8, speed: 8.5, count: 5 },
  { left: -78.8, top: -107.8, right: 78.8, bottom: -2.8, speed: 8, count: 5 },
  { left: -165.3, top: -105.2, right: -130, bottom: 105.2, speed: 7, count: 4 },
  { left: 130, top: -105.2, right: 165.3, bottom: 105.2, speed: 7.5, count: 4 },
  { left: -170.4, top: -113.2, right: 170.4, bottom: 113.2, speed: -10, count: 8 },
];
const radius = 5, turn = radius * Math.PI / 2;
const lanes = streetLanes.map(lane => {
  const w = lane.right - lane.left - 2 * radius, h = lane.bottom - lane.top - 2 * radius;
  return { ...lane, w, h, length: 2 * (w + h + 2 * turn) };
});
export type StreetCar = XzPoint & {
  lane: number; distance: number; yaw: number; speed: number;
  damage: number; shattered?: boolean; crashed?: boolean;
  panic?: { steer: number; elapsed: number; duration: number };
  strike?: Point3 & { at: number; glass: boolean };
  roll?: { side:number; distance:number; progress:number; blast:boolean };
};
type TrafficState = Pick<OnlineSnapshot, 'time' | 'buildings' | 'players' | 'infantry' | 'operation' | 'cars'>;
type Cars = readonly StreetCar[] | undefined;

// Constant-speed straights with quarter-circle corners. Local +Z is the nose.
function onRoad(lane: number, distance: number) {
  const { left, right, bottom, top, w, h, speed, length } = lanes[lane];
  distance = (distance + length) % length;
  const reverse = distance >= length / 2;
  const d = distance % (length / 2);
  let x: number, z: number, yaw: number;
  if (d < h) {
    x = left; z = top + radius + d; yaw = 0;
  } else if (d < h + turn) {
    yaw = (d - h) / radius;
    x = left + radius * (1 - Math.cos(yaw)); z = bottom - radius * (1 - Math.sin(yaw));
  } else if (d < h + turn + w) {
    x = left + radius + d - h - turn; z = bottom; yaw = Math.PI / 2;
  } else {
    yaw = (d - h - w) / radius;
    x = right - radius * (1 + Math.cos(yaw)); z = bottom - radius * (1 - Math.sin(yaw));
  }
  if (reverse) { x = left + right - x; z = top + bottom - z; yaw += Math.PI; }
  return { x, z, yaw: yaw + (speed < 0 ? Math.PI : 0), distance };
}

const distanceSq = (a: XzPoint, b: XzPoint) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const close = (a: XzPoint, b: XzPoint, r: number) => distanceSq(a, b) < r * r;

export function createStreetCars(seed: string, players: readonly XzPoint[] = []): StreetCar[] {
  const rng = createSeededRandom('traffic:' + seed);
  return lanes.flatMap(({ count, speed, length }, lane) => {
    const start = rng.next() * length;
    return Array.from({ length: count }, (_, i) => {
      const offset = start + i * length / count;
      let p = onRoad(lane, offset);
      for (let step = 1; step <= 8 && players.some(player => close(player, p, 3)); step++) {
        p = onRoad(lane, offset + 6 * step);
      }
      return { ...p, lane, damage: 0, speed: Math.abs(speed) };
    });
  });
}

export const STREET_HEIGHT_SCALE = 1.18;
const belt = .92 * STREET_HEIGHT_SCALE;
export const CAR_ROOF = 1.51 * STREET_HEIGHT_SCALE;
const chassis = { minX: -.88, maxX: .88, minZ: -1.94, maxZ: 1.94 };

// Clip a segment in vehicle space against the belt and raked cabin separately.
// The low bonnet is not an invisible wall at eye height.
function hullHit(car: StreetCar, a: Point3, b: Point3) {
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  const x = (a.x - car.x) * c - (a.z - car.z) * s;
  const z = (a.x - car.x) * s + (a.z - car.z) * c;
  const dx = (b.x - a.x) * c - (b.z - a.z) * s;
  const dz = (b.x - a.x) * s + (b.z - a.z) * c;
  const dy = b.y - a.y;
  let enter = 0, exit = 1;
  function clip(origin: number, delta: number, min: number, max: number) {
    if (Math.abs(delta) < 1e-8) return origin >= min && origin <= max;
    const t0 = (min - origin) / delta, t1 = (max - origin) / delta;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
    return enter <= exit;
  }
  const hull = clip(a.y, dy, .16, belt) && clip(x, dx, chassis.minX, chassis.maxX) && clip(z, dz, chassis.minZ, chassis.maxZ) ? enter : Infinity;
  enter = 0; exit = 1;
  const k = (a.y - belt) / (CAR_ROOF - belt), dk = dy / (CAR_ROOF - belt);
  if (clip(k, dk, 0, 1)
    && clip(x + .14*k, dx + .14*dk, -Infinity, .82) && clip(x - .14*k, dx - .14*dk, -.82, Infinity)
    && clip(z + .61*k, dz + .61*dk, -Infinity, 1.01) && clip(z - .44*k, dz - .44*dk, -1.72, Infinity)) {
    return Math.min(hull, enter);
  }
  return hull;
}

export function carHit(cars: Cars, from: Point3, to: Point3) {
  if (!cars?.length || Math.min(from.y, to.y) > CAR_ROOF) return;
  const x0 = Math.min(from.x, to.x) - 2.2, x1 = Math.max(from.x, to.x) + 2.2;
  const z0 = Math.min(from.z, to.z) - 2.2, z1 = Math.max(from.z, to.z) + 2.2;
  let car = -1, t = Infinity;
  for (let i = 0; i < cars.length; i++) {
    const p = cars[i];
    // A tank can drive across its own wrecks. Do not catch the muzzle inside one.
    if (p.roll || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
    const hit = hullHit(p, from, to);
    if (hit < t) { car = i; t = hit; }
  }
  return car === -1 ? undefined : { car, t };
}

type Observer = SpatialPoint & { infantry?: { crouch: boolean }; lives?: number };
function eye(p: Observer) {
  const y = p.infantry ? (p.y ?? 0) + (p.lives === 0 ? .25 : p.infantry.crouch ? 1.1 : 1.65)
    : p.lives !== undefined ? (p.y ?? 0) + 1.12 : p.y ?? 1.65;
  return { x: p.x, y, z: p.z };
}
export function carsBlockSight(cars: Cars, from: Observer, to: Observer) {
  return !!cars?.length && !!carHit(cars, eye(from), eye(to));
}

function carSpace(car: StreetCar, point: XzPoint) {
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  const x = point.x - car.x, z = point.z - car.z;
  return { x: x*c - z*s, z: x*s + z*c };
}

function gapSq(car: StreetCar, point: XzPoint) {
  const { x, z } = carSpace(car, point);
  return Math.max(0, Math.abs(x) - chassis.maxX)**2 + Math.max(0, Math.abs(z) - chassis.maxZ)**2;
}

// Look along travel, not aim: strafing over a car should work too. At a
// bumper allow Jump a moment before the player starts moving forward.
export function approachingCar(cars: Cars, player: OnlinePlayer, vx: number, vz: number) {
  if (!cars?.length) return false;
  const speed = Math.hypot(vx, vz);
  const reach = INFANTRY.radius + (speed ? Math.max(2.3, speed * .32) : .55);
  const end = {
    x: player.x + reach * (speed ? vx / speed : -Math.sin(player.yaw)),
    z: player.z + reach * (speed ? vz / speed : -Math.cos(player.yaw)),
  };
  return cars.some(car => !car.roll && close(car, player, reach + 2.2)
    && segmentObstacleIntersection(carSpace(car, player), carSpace(car, end), chassis));
}

// Only support feet arriving from above. Recheck each tick so moving
// traffic can pass underneath without leaving the soldier in midair.
export function carFloor(cars: Cars, player: OnlinePlayer) {
  if (player.y < CAR_ROOF || !cars) return 0;
  return cars.some(car => !car.roll && close(car, player, 2.6)
    && gapSq(car, player) < INFANTRY.radius**2) ? CAR_ROOF : 0;
}

// Rounded corners allow sliding along the side of parked cars.
export function carBlocksStep(cars: Cars, from: SpatialPoint, to: XzPoint) {
  if (!cars || (from.y ?? 0) >= CAR_ROOF) return false;
  for (const car of cars) {
    if (car.roll || !close(car, to, 2.6)) continue;
    const distance = gapSq(car, to);
    if (distance < INFANTRY.radius**2 && distance < gapSq(car, from)) return true;
  }
  return false;
}

// Two overlapping circles approximate the tracks and corners of a tank.
export function tankBumpedCar(car: XzPoint & {yaw:number}, player: OnlinePlayer) {
  const dx = player.x - car.x, dz = player.z - car.z;
  if (player.lives <= 0 || player.y > 1.5 || dx*dx + dz*dz > 25) return false;
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  const relative = player.bodyYaw - car.yaw;
  for (let end = -1; end <= 1; end += 2) {
    const x = Math.abs(dx*c - dz*s + end*Math.sin(relative)) - .88;
    const z = Math.abs(dx*s + dz*c + end*Math.cos(relative)) - 1.94;
    if (Math.max(0,x)**2 + Math.max(0,z)**2 < 1.57**2) return true;
  }
  return false;
}

function overturn(state: TrafficState, car: StreetCar, point: Point3, blast: boolean) {
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
  const side = (car.x-point.x)*c - (car.z-point.z)*s < 0 ? -1 : 1;
  const walls = [...delhiWalls(state.buildings), ...DELHI_WATER];
  let distance = 0;
  for (let step=.25; step<=3.5; step+=.25) {
    const p = {x:car.x+step*c*side, z:car.z-step*s*side};
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) > DELHI_LIMIT-2.15 || tankPositionBlocked(p,walls,2.15)) break;
    distance = step;
  }
  car.roll = { side, distance, progress:0, blast };
  stop(car, state.time, true);
}

function stop(car: StreetCar, time: number, crash: boolean) {
  car.speed = 0;
  if (!crash) return;
  car.crashed = true;
  car.damage = Math.max(car.damage, 3);
  car.shattered = true;
  car.strike = { x: car.x + Math.sin(car.yaw) * .7, z: car.z + Math.cos(car.yaw) * .7,
    y: 1.42, at: time, glass: true };
}

export function damageCar(state: TrafficState, index: number, point: Point3, rocket = false) {
  const car = state.cars?.[index];
  if (!car || car.roll) return;
  if (state.operation && !state.infantry) return overturn(state, car, point, true);
  car.damage++;
  const glass = point.y > belt && point.y < 1.45 * STREET_HEIGHT_SCALE;
  if (glass) car.shattered = true;
  car.strike = { x: point.x, y: point.y, z: point.z, at: state.time, glass };
  if (!car.panic) {
    const rng = createSeededRandom(car.lane + ':' + car.distance + ':' + index);
    car.panic = { steer: rng.pick([-1, 1]) * rng.range(.7, 1.75), duration: rng.range(.75, 1.7), elapsed: 0 };
  }
  if (rocket || car.damage >= 4) stop(car, state.time, true);
}

export function moveStreetCars(state: TrafficState, dt: number) {
  const cars = state.cars;
  if (!cars?.length || dt <= 0) return;
  let walls: ReturnType<typeof delhiWalls> | undefined;
  for (const car of cars) {
    if (car.roll) {
      const { progress, distance, side } = car.roll;
      if (progress >= 1) continue;
      const next = Math.min(1, progress + dt / .85);
      const slide = side * distance * ((1-progress)**2 - (1-next)**2);
      const yaw = car.yaw - side * progress * .33;
      car.x += Math.cos(yaw)*slide;
      car.z -= Math.sin(yaw)*slide;
      car.yaw = yaw + side * next * .33;
      car.roll.progress = next;
      continue;
    }
    let next: XzPoint & { yaw: number; distance?: number };
    if (car.panic) {
      if (!car.speed) continue;
      const panic = car.panic;
      panic.elapsed += dt;
      const progress = Math.min(1, panic.elapsed / panic.duration);
      const yaw = car.yaw + dt * panic.steer * (1 - progress * .6);
      car.speed = Math.abs(lanes[car.lane].speed) * (1 - progress ** 3);
      next = { x: car.x + Math.sin(yaw) * car.speed * dt, z: car.z + Math.cos(yaw) * car.speed * dt, yaw };
      walls ??= delhiWalls(state.buildings, true);
      if (Math.max(Math.abs(next.x), Math.abs(next.z)) > DELHI_LIMIT - 2.15
        || tankPositionBlocked(next, DELHI_WATER, 2.15) || tankPositionBlocked(next, walls, 2.15)) {
        stop(car, state.time, true);
        continue;
      }
    } else {
      const speed = lanes[car.lane].speed;
      car.speed = Math.min(Math.abs(speed), car.speed + dt * 5);
      next = onRoad(car.lane, car.distance + Math.sign(speed) * car.speed * dt);
    }
    // Yield to people and queue behind wrecks instead of passing through them.
    if (state.operation && !state.infantry) {
      const tank = state.players.find(p => tankBumpedCar(car, p));
      if (tank) overturn(state, car, tank, false);
      else Object.assign(car, next);
    } else if (state.players.some(p => p.lives > 0 && p.y < CAR_ROOF && close(next, p, 2.65) && distanceSq(next,p) < distanceSq(car,p))) {
      car.speed = 0;
    } else if (cars.some(other => other !== car && close(next, other, 4.4))) {
      stop(car, state.time, !!car.panic);
    } else Object.assign(car, next);
  }
}
