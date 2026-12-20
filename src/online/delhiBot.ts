import { DELHI_LIMIT, DELHI_WATER, delhiWalls } from '../game/delhi';
import { hasHideouts, intactHideouts } from '../game/delhiHideouts';
import { tankPositionBlocked, type XzPoint } from '../game/physics';
import { specialistProfile } from '../game/enemyAi';
import { DUEL_START_POWER, founderAmbush, type DelhiGenome } from './delhiSquad';
import { delhiRoute, delhiVisible } from './delhiNavigation';
import { duelCover, duelUtility, screenStep } from './duelTactics';
import { createDuelDefense } from './eliteDuel';
import { eyeHeight, INFANTRY, usableWeapon } from './infantry';
import type { SearchOrder } from './incidentSearch';
import { disorientedRun } from './infantryDisorientation';
import { ambushPost, casualtyWatch } from './infantryTactics';
import { canSquadFlash } from './squadFlash';
import { activeHunter, specialist } from './squadRoles';
import { patrolPost, sectorPatrol, steerSquad } from './squadTactics';
import { canSpot, type StealthDirector } from './stealth';
import { carBlocksStep } from './trafficPhysics';
import {
  DELHI_SWEEP_SECONDS, emptyOnlineInput, ONLINE_CANNON_SPEED, ONLINE_MORTAR_RANGE, ONLINE_TICK_RATE,
  type OnlineInput, type OnlineSnapshot, type PlayerId,
} from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);

function turn(input: OnlineInput, yaw: number, desired: number, step: number) {
  const error = Math.atan2(Math.sin(desired - yaw), Math.cos(desired - yaw));
  input.yaw = yaw + Math.min(step, Math.max(-step, error));
  return Math.abs(error);
}

// Prefer a lane looking onto the last radar dot, not the dot itself. In a
// dead end the route planner can still guide the bot to the last known street.
function approach(self: XzPoint, fix: XzPoint, state: OnlineSnapshot, offset: number) {
  const streets = [
    { x: fix.x, z: fix.z - offset }, { x: fix.x, z: fix.z + offset },
    { x: fix.x - offset, z: fix.z }, { x: fix.x + offset, z: fix.z },
  ];
  const hideouts = hasHideouts(state);
  const walls = delhiWalls(state.buildings, hideouts);
  return streets.filter(point => Math.max(Math.abs(point.x), Math.abs(point.z)) < DELHI_LIMIT - 2
    && !tankPositionBlocked(point, DELHI_WATER) && !tankPositionBlocked(point, walls)
    && delhiVisible(point, fix, state.buildings, state.smokes, hideouts))
    .sort((a, b) => distance(a, self) - distance(b, self))[0] ?? fix;
}

// Send one responder around the side of the reported position. Prefer
// perpendicular streets, then diagonal ones if a block cuts off the flank.
function intercept(self: XzPoint, fix: XzPoint, state: OnlineSnapshot, seed: number) {
  const walls = delhiWalls(state.buildings, hasHideouts(state));
  const radius = state.infantry ? INFANTRY.radius : 1.6;
  const from = Math.atan2(self.x - fix.x, self.z - fix.z);
  const side = seed % 2 ? 1 : -1;
  for (const offset of [2, -2, 1, -1, 3, -3]) {
    const angle = from + side * offset * Math.PI / 4;
    const point = { x: fix.x + 18 * Math.sin(angle), z: fix.z + 18 * Math.cos(angle) };
    if (Math.max(Math.abs(point.x), Math.abs(point.z)) < DELHI_LIMIT - 2
      && !tankPositionBlocked(point, DELHI_WATER, radius) && !tankPositionBlocked(point, walls, radius)) return point;
  }
  return fix;
}

/** Local rival. Produces the same input packets as a human, never edits the simulation. */
export function createDelhiBot(id: PlayerId = 'p2', genome?: DelhiGenome, director?: StealthDirector) {
  const rival = id === 'p1' ? 'p2' : 'p1';
  const specialty = genome?.role ?? specialist(id)?.role;
  const genes = genome?.genes ?? (specialty && specialistProfile(specialty));
  const ambush = genome?.ambush ?? (specialty ? founderAmbush(specialty) : 0);
  let round = 0, seq = 0;
  let lastTime = 0, nextRoute = 0, nextAction = 0, nextFlash = 0, nextMortar = 0;
  let home: XzPoint = { x: 0, z: 0 };
  let homeYaw = 0, onPatrol = false, returning = false;
  let patrol: ReturnType<typeof sectorPatrol> | undefined;
  let scan: (XzPoint & { time: number }) | undefined;
  let lastSeen: (XzPoint & { time: number }) | undefined;
  let lastCorner: XzPoint | undefined;
  let start = 0, shots = 0;
  let burst = 0;
  let velocity = { x: 0, z: 0 };
  let route: XzPoint[] = [];
  let knifePost: XzPoint | undefined;
  let checkedSector: XzPoint | undefined;
  let assigned: SearchOrder | undefined;
  let crossing: XzPoint | undefined;
  let seed = 0;
  let post: ReturnType<typeof ambushPost>;
  let watch: ReturnType<typeof casualtyWatch> | undefined;
  let panic: ReturnType<typeof disorientedRun> | undefined;
  let cover: ReturnType<typeof duelCover> | undefined;
  let utility: ReturnType<typeof duelUtility> | undefined;
  let screen: ReturnType<typeof screenStep> | undefined;
  let defense: ReturnType<typeof createDuelDefense> | undefined;

  return (state: OnlineSnapshot): OnlineInput => {
    const input = emptyOnlineInput(++seq);
    if (state.infantry) input.weapon = 'rifle';
    const self = state.players.find((p) => p.id === id);
    const target = state.players.find((p) => p.id === rival);
    if (!self?.lives || !target?.lives || state.phase !== 'playing') return input;
    const time = state.time;
    const infantry = self.infantry;
    const operation = !!state.operation;
    const danger = operation ? director?.danger : undefined;
    const ranger = operation && self.name.startsWith('Ranger');
    if (infantry) input.weapon = usableWeapon(infantry, 'rifle');
    const duel = state.duelRole;
    const role = duel ?? (state.squad ? specialty : undefined);
    const stats = duel && specialty !== duel ? specialistProfile(duel) : role ? genes : undefined;
    const power = stats ? state.squadPower ?? 1 : 1;
    const elite = operation && !!duel && !state.squad;
    const relativePower = elite ? power / DUEL_START_POWER : power;
    const pace = stats ? Math.min(1, ((duel ? 0.62 : 0.4) + stats.speed * 0.09 + (role === 'sprinter' ? 0.06 : 0))
      * Math.sqrt(relativePower)) : 1;
    const space = stats ? 49 + 24 * (stats.coverDiscipline - stats.aggression)
      + (role === 'marksman' ? 22 : role === 'sprinter' ? -10 : 0) : 72;
    const standoff = (space + (duel ? 19 : 0) + (ranger ? 30 : 0)) * (infantry ? 0.46 : 1);
    if (round !== state.round || time < lastTime) {
      round = state.round;
      route = [];
      panic = undefined;
      knifePost = undefined;
      checkedSector = undefined;
      lastSeen = undefined;
      scan = undefined;
      lastCorner = undefined;
      home = { x: self.x, z: self.z };
      homeYaw = self.yaw;
      defense = elite ? createDuelDefense(self, state, ambush, danger) : undefined;
      patrol = operation && role ? sectorPatrol(home, role, state.code + ':' + round + ':' + id) : undefined;
      returning = false;
      if (hasHideouts(state)) {
        if (state.squad) post = ambushPost(home, ambush);
        if (state.squad || danger?.length) watch = casualtyWatch(ambush, danger);
      }
      shots = burst = 0;
      start = time;
      nextRoute = nextAction = nextFlash = 0;
      nextMortar = time + 6;
      seed = [...state.code].reduce((n, c) => n + c.charCodeAt(0), round) + Number(id.slice(1)) - 2;
      if (duel && stats) {
        cover = infantry ? duelCover(duel, stats, seed) : undefined;
        utility = duelUtility(duel, seed);
        screen = screenStep(seed);
      }
      // Mix the opening crossing by round; don't march down the same road
      // every rematch. Abandon the detour when the other tank comes into view.
      const side = Math.sign(self.x);
      // Approach the central bridge by different lanes in a foot duel.
      // The outer bridges are viable for squad flanks, but too far for one runner.
      crossing = state.squad || operation ? undefined : infantry
        ? [{ x: 0, z: 0 }, { x: 29, z: -54 }, { x: 0, z: 9 }][seed % 3]
        : { x: 0, z: [0, 108, -108][seed % 3] * side };
    }
    const dt = Math.min(0.1, Math.max(1 / ONLINE_TICK_RATE, time - lastTime));
    lastTime = time;
    input.yaw = self.yaw;
    if (infantry && (self.blind > 0 || self.smoked > 0)) {
      // Stop even an active burst or an ambush throw. The next clear frame
      // reacquires a target and replans from where the run actually ended.
      burst = nextRoute = 0;
      panic ??= disorientedRun(seed, time, self.yaw);
      panic(self, state, input, dt);
      return input;
    }
    panic = undefined;
    if (self.blind > 0) return input;

    const hideouts = hasHideouts(state);
    const responders = operation ? state.hunters : undefined;
    const report = responders?.includes(id) ? state.huntReport : undefined;
    const order = report && director?.searchOrder(id);
    if (assigned !== order) {
      assigned = order;
      checkedSector = undefined;
      route = [];
      nextRoute = 0;
    }
    const noise = operation ? director?.heard(id, time) : undefined;
    defense?.update(self, state, report ?? noise);
    if (defense) home = defense.home;
    const hold = defense?.holding && (defense.moving || defense.ambushing(time)
      || (report && distance(home, report) < (defense.style === 'Defender' ? 45 : defense.style === 'Sniper' ? 70 : 15)));
    const guard = !!stats && (operation ? !report || hold === true :
      !!state.squad && (state.squadHunter ?? activeHunter(state.players, hideouts)) !== id);
    if (operation && guard !== onPatrol) {
      onPatrol = guard;
      returning = guard && !defense?.moving && distance(self, home) > 12;
      checkedSector = undefined;
      route = [];
      nextRoute = 0;
      knifePost = undefined;
    }
    const inSight = operation ? canSpot(self, target, state)
      : self.smoked <= 0 && delhiVisible(self, target, state.buildings, state.smokes, hideouts);
    const radius = (role === 'marksman' ? 92 : 62) * (infantry ? 0.7 : 1);
    const visible = inSight && (operation || !guard || distance(home, target) <= radius);
    // Seeing the other bank doesn't mean we can drive straight there.
    const closing = !!stats && !guard && visible && distance(self, target) > (duel ? 150 : standoff + 22);
    if (role === 'artillery' && !infantry && inSight && !visible) {
      lastSeen = { x: target.x, z: target.z, time };
    }
    // In both operations the GPS is for the player. Only assigned responders
    // receive a fix, frozen when the last observer loses sight.
    const sweep = operation ? undefined : state.radar;
    if (!sweep) scan = undefined;
    else if (sweep.time !== scan?.time) scan = { ...sweep[rival], time: sweep.time };
    // An assigned search lane is a navigation order, never a shooting fix.
    let fix = order ? undefined : report ?? scan;
    if (lastSeen && (!fix || lastSeen.time > fix.time) && (!operation || time - lastSeen.time < 5)) fix = lastSeen;
    if (noise && (!fix || noise.time >= fix.time)) fix = noise;
    const contact = visible ? { x: target.x, z: target.z, time } : fix;
    if ((!order || contact) && watch?.(self, state, input, contact, visible, dt)) {
      burst = 0;
      nextRoute = 0;
      if (input.flash) {
        nextFlash = time + 18;
        nextAction = time + 1.45;
      }
      return input;
    }
    const alertness = hideouts ? ambush : 0;
    if (input.weapon === 'knife') {
      // A dry guard defends the post where it ran out of ammunition, including
      // an inherited ambush court. Only the active hunter leaves its sector.
      if (!knifePost) {
        knifePost = { x: self.x, z: self.z };
        nextRoute = 0;
      }
      if (visible) lastSeen = contact;
      const anchor = knifePost;
      const goal = contact && (!guard || distance(contact, anchor) <= 10) ? contact : order?.post ?? anchor;
      // Leave room for vertical separation from a crouching target.
      const strike = visible && distance(self, target) <= INFANTRY.knife.range - 0.4;
      if (!strike && time >= nextRoute) {
        route = delhiRoute(self, goal, state.buildings, hideouts, order?.danger ?? danger).slice(1);
        // A nearby radar dot can require a long detour around a city block.
        if (guard && goal !== anchor && route.some(step => distance(step, anchor) > 12)) {
          route = delhiRoute(self, anchor, state.buildings, hideouts).slice(1);
        }
        nextRoute = time + 0.3;
      }
      while (route.length && distance(self, route[0]) < 0.25) route.shift();
      if (!strike && route.length) {
        const step = route[0];
        const scale = pace / distance(self, step);
        input.moveX = (step.x - self.x) * scale;
        input.moveZ = (step.z - self.z) * scale;
        input.sprint = true;
      }
      const aim = visible ? target : route[0] ?? contact ?? order?.watch;
      if (aim) {
        const bearing = Math.atan2(self.x - aim.x, self.z - aim.z);
        const error = turn(input, self.yaw, bearing, 4.5 * dt * power);
        if (strike) {
          input.pitch = Math.atan2(target.y + eyeHeight(target) * 0.67 - self.y - 1.65, distance(self, target));
          input.fire = time >= nextAction && error < 0.15 && self.cannonCooldown <= dt + 1e-7;
        }
      }
      return input;
    }
    if (infantry && !visible) {
      input.sprint = !guard;
      input.reload = infantry.reload === 0 && (input.weapon === 'rifle'
        ? infantry.rifle < 13 && infantry.rifleReserve > 0
        : infantry.pistol < 7 && infantry.pistolReserve > 0);
      burst = 0;
    }
    let lookAt: XzPoint | undefined;
    if (visible) {
      crossing = undefined;
      if (!closing) nextRoute = 0;
      const elapsed = lastSeen ? time - lastSeen.time : Infinity;
      if (lastSeen && elapsed > 0 && elapsed <= 0.2) {
        velocity.x += 0.22 * ((target.x - lastSeen.x) / elapsed - velocity.x);
        velocity.z += 0.22 * ((target.z - lastSeen.z) / elapsed - velocity.z);
      } else if (elapsed > 0.2) {
        velocity = { x: 0, z: 0 };
        // Power already affects reaction and drift. Calibrate once, not on top of 115%.
        const reaction = stats ? (1.4 - stats.navigation * 0.65) * (elite ? 0.8 : 1) / relativePower : 0.85;
        nextAction = Math.max(nextAction, time + reaction * (1 - 0.42 * alertness));
      }
      lastSeen = { x: target.x, z: target.z, time };
      lastCorner = { x: self.x, z: self.z };
      const range = Math.max(1, distance(self, target));
      const dx = (target.x - self.x) / range;
      const dz = (target.z - self.z) / range;
      // A broad neutral band avoids the old constant rush towards 34 units.
      // Back off when pressed and vary the sideways rhythm between rivals.
      const advance = guard ? 0 : range < standoff - 8 ? Math.max(-0.9, (range - standoff + 8) / 28)
        : Math.min(0.72, Math.max(0, (range - standoff - 22) / 60));
      const evasion = stats?.evasion ?? 0.56;
      const strafe = Math.sin((time - start) * (1.1 + evasion) + seed)
        * (role === 'marksman' ? 0.25 : role === 'dodger' ? 0.97 : 0.25 + 0.6 * evasion);
      const mx = dx * advance - dz * strafe, mz = dz * advance + dx * strafe;
      const magnitude = Math.max(1, Math.hypot(mx, mz));
      input.moveX = pace * mx / magnitude;
      input.moveZ = pace * mz / magnitude;
      // Don't jitter back and forth across the same corner. If the planned
      // step loses sight, slide parallel to the street into the opening.
      const side = -Math.sign(strafe || 1);
      const keepsSight = () => delhiVisible({ x: self.x + 2 * input.moveX, z: self.z + 2 * input.moveZ },
        target, state.buildings, [], hideouts);
      if (!keepsSight()) {
        input.moveX = -dz * side * 0.45;
        input.moveZ = dx * side * 0.45;
        if (!keepsSight()) {
          input.moveX *= -1;
          input.moveZ *= -1;
        }
      }
      const lead = infantry ? 0 : Math.min(1.5, range / ONLINE_CANNON_SPEED)
        * (stats ? Math.min(1, stats.predictionLead * Math.sqrt(power) + (role === 'marksman' ? 0.2 : 0)) : 0.79);
      lookAt = { x: target.x + velocity.x * lead, z: target.z + velocity.z * lead };
    } else if (guard && role) {
      const step = defense?.holding ? undefined : defense && !infantry && (time - start < 9 || defense.alert(time))
        ? defense.tankPost(time - start, time)
        : patrol ? patrol(self, state, time - start) : patrolPost(home, state, role, time - start);
      const moving = step && distance(self, step) > 0.5;
      if (step) {
        const scale = pace / Math.max(2, distance(self, step) * (patrol ? 1.35 : 1.8));
        input.moveX = (step.x - self.x) * scale;
        input.moveZ = (step.z - self.z) * scale;
      }
      const scan = Math.sin((time - start) * (defense?.alert(time) ? 1.7 : 0.48) + seed);
      const scanYaw = moving ? Math.atan2(-input.moveX, -input.moveZ) + scan * 0.38 : homeYaw + scan * 1.22;
      lookAt = fix ?? (operation ? { x: self.x - Math.sin(scanYaw), z: self.z - Math.cos(scanYaw) } : step);
    }
    const inDuelCover = contact && !burst && cover?.(self, state, input, contact, visible, pace, shots);
    if (inDuelCover) {
      lookAt = contact;
      nextRoute = 0;
    } else if (order && !contact) {
      if (time >= nextRoute) {
        route = delhiRoute(self, order.post, state.buildings, hideouts, order.danger).slice(1);
        nextRoute = time + 1;
      }
      while (route.length && distance(self, route[0]) < .25) route.shift();
      const step = route[0];
      if (step && distance(self, order.post) > .8) {
        const scale = pace / distance(self, step);
        input.moveX = (step.x - self.x) * scale;
        input.moveZ = (step.z - self.z) * scale;
      }
      lookAt = route.length > 1 ? step : order.watch;
    } else if ((!visible && !guard) || closing) {
      const destination = closing ? target : fix;
      if (!destination) return input;
      // Briefly hold the corner if the other player ducks out of view,
      // then recheck the last visible street before resuming a route.
      if (!stats && lastSeen && lastCorner && time - lastSeen.time < 1.5) {
        const offset = distance(self, lastCorner);
        if (time - lastSeen.time > 0.6 && offset > 0.1) {
          input.moveX = (lastCorner.x - self.x) / Math.max(1, offset);
          input.moveZ = (lastCorner.z - self.z) / Math.max(1, offset);
        }
        return input;
      }
      if (crossing && (distance(self, crossing) < 2 || self.x * destination.x >= 0)) {
        crossing = undefined;
        nextRoute = 0;
      }
      if (time >= nextRoute) {
        if (checkedSector && distance(checkedSector, destination) > 16) checkedSector = undefined;
        let goal = ((state.squad || report) && !ranger) || checkedSector ? destination : crossing ?? (distance(self, destination) > 40
          ? approach(self, destination, state, standoff + 16) : destination);
        if (report && defense && !visible && !checkedSector && distance(self, destination) > 24) {
          if (defense.style === 'Flanker') goal = intercept(self, destination, state, seed);
          else if (defense.style !== 'Hunter') {
            const gap = distance(self, destination);
            const lane = approach(self, destination, state, Math.min(standoff, gap * .6));
            if (distance(lane, self) < gap) goal = lane;
          }
        }
        if (report && responders && responders.length > 1 && !visible && !checkedSector && distance(self, destination) > 24) {
          const flanker = responders.find(p => specialist(p)?.role === 'navigator') ?? responders.at(-1);
          if (flanker === id) goal = intercept(self, destination, state, seed);
        }
        // Don't oscillate back to a sniping perch after checking it.
        if (operation && !visible && distance(self, goal) < 4) {
          checkedSector = { x: destination.x, z: destination.z };
          goal = destination;
        }
        // A sector can land just outside the rear wall of a hideout.
        // Search the nearby pocket rather than circling the marker forever.
        if (operation && hideouts && !visible && !report && distance(self, destination) < 18) {
          const court = intactHideouts(state.buildings).find(h => distance(h, destination) < 9);
          if (court) goal = court.pocket;
        }
        route = delhiRoute(self, goal, state.buildings, hideouts, danger).slice(1);
        nextRoute = time + (stats ? (1.15 - 0.7 * stats.navigation) * (role === 'navigator' ? 0.5 : 1) / power : 0.55);
      }
      // Don't round a tight doorway corner before clearing its jamb.
      while (route.length && distance(self, route[0]) < (hideouts ? 0.23 : 0.65)) route.shift();
      if (route.length) {
        const waypoint = route[0];
        if (!visible) lookAt = noise && fix === noise ? noise : waypoint;
        const length = distance(self, waypoint);
        input.moveX = pace * (waypoint.x - self.x) / length;
        input.moveZ = pace * (waypoint.z - self.z) / length;
        if (role === 'sprinter' || (role === 'navigator' && route.length > 1)) input.sprint = true;
      } else if (operation && !visible) {
        // At the center of an empty search sector, actually look around.
        const yaw = self.yaw + dt * 1.8;
        lookAt = { x: self.x - Math.sin(yaw), z: self.z - Math.cos(yaw) };
      }
    }
    if (contact && !visible && state.smokes.length && screen?.(self, state, input, contact, pace)) {
      lookAt = contact;
      nextRoute = 0;
    }
    if (!lookAt) return input;

    if (returning && distance(self, home) < 6) returning = false;
    if (defense?.moving) returning = false;
    const aim = !inDuelCover && guard && !returning && defense?.defend(self, state, input, contact, visible, pace);
    if (aim && !visible) lookAt = aim;
    const inCover = inDuelCover || !!aim || (guard && !returning && post?.(self, state, input, contact, visible, pace));
    if (operation && post && inCover && !contact) lookAt = post.opening;
    if (stats && !inCover) steerSquad(input, self, state, guard ? home : undefined,
      role === 'dodger' && !infantry ? (0.24 + stats.evasion * 0.4) * power : 0);
    if (returning && !visible) {
      if (time >= nextRoute) {
        route = delhiRoute(self, home, state.buildings, hideouts, danger).slice(1);
        nextRoute = time + 1;
      }
      while (route.length && distance(self, route[0]) < 0.25) route.shift();
      if (route.length) {
        lookAt = fix ?? route[0];
        const speed = pace / distance(self, route[0]);
        input.moveX = (route[0].x - self.x) * speed;
        input.moveZ = (route[0].z - self.z) * speed;
        input.sprint = true;
      }
    }
    if (operation && self.infantry && state.cars && carBlocksStep(state.cars, self, { x: self.x + input.moveX, z: self.z + input.moveZ })) {
      const side = seed % 2 ? 1 : -1;
      const { moveX, moveZ } = input;
      input.moveX = -moveZ * side;
      input.moveZ = moveX * side;
    }

    const traverse = (stats ? 1.5 + stats.projectileSpeed / 10 : 3.7) * dt * power;
    if (contact && !burst && time >= nextAction
      && utility?.(self, state, input, contact, visible, shots, traverse)) {
      if (input.flash || input.smoke) nextAction = time + 1.45;
      return input;
    }
    // Fire a single physical arc on a recent fix. The simulation owns roof
    // collisions, blast cover, flight time and ammunition, just as for p1.
    if (role === 'artillery' && !infantry && stats && self.mortarAmmo && !self.mortarCooldown
      && time >= nextMortar && time >= nextAction && self.smoked <= 0) {
      const point = visible ? lookAt : fix && time - fix.time <= DELHI_SWEEP_SECONDS ? fix : undefined;
      const range = point ? distance(self, point) : 0;
      if (point && range >= 38 && range <= ONLINE_MORTAR_RANGE) {
        input.weapon = 'mortar';
        input.pitch = Math.PI / 4;
        input.aimDistance = range;
        const drift = Math.sin(time + seed) * (1 - stats.accuracy) * 3 / power;
        const aim = Math.atan2(self.x - point.x, self.z - point.z) + Math.atan2(drift, range);
        if (turn(input, self.yaw, aim, traverse) < 0.04) {
          input.fire = true;
          nextMortar = time + Math.max(7, (6 + stats.fireInterval) / power);
          nextAction = time + 2;
        }
        return input;
      }
    }

    const bearing = Math.atan2(self.x - lookAt.x, self.z - lookAt.z);
    const precision = (role === 'marksman' ? 0.68 : 1) * (elite ? 0.85 : 1) / relativePower;
    if (infantry && visible) {
      const range = Math.max(1, distance(self, target));
      // Hitscan needs no tank-shell lead. Aim around the chest, with a
      // bounded tracking error in world units rather than perfect aim.
      const skill = stats?.accuracy ?? 0.7;
      const drift = (0.38 + 0.57 * (1 - skill) + range * 0.002) * precision * (1 - 0.2 * alertness);
      const desired = bearing + Math.atan2(Math.sin(time * 2.3 + seed) * drift, range);
      const error = turn(input, self.yaw, desired, (2.5 + skill * 2) * dt * power);
      if (!inCover) input.crouch = !closing && !infantry.reload && range > 18 && Math.sin(time * 1.7 + seed) > 0.45;
      input.ads = !closing && (!inCover || input.crouch) && range > 14 && !infantry.reload;
      const chest = target.y + eyeHeight(target) * 0.67 + Math.cos(time * 2 + seed) * 0.12;
      input.pitch = Math.atan2(chest - self.y - (input.crouch ? 1.1 : 1.65), range);
      if (time < nextAction || error > 0.07) return input;
      // On foot the gunner screens a long approach or reload, and opens a
      // close engagement with a flash at its fixed throw distance.
      if (!duel && role === 'artillery' && time >= nextFlash && self.smoke && range > 18
        && (infantry.reload || (!burst && range >= 34 && range < 62))) {
        input.smoke = true;
        nextFlash = time + 14;
        nextAction = time + 1.4;
        return input;
      }
      if (infantry.reload || !(input.weapon === 'rifle' ? infantry.rifle : infantry.pistol)) return input;
      if (!duel && !burst && range > 12 && range < 34 && self.flash && time >= nextFlash && canSquadFlash(state)
        && (role === 'artillery' || (shots >= 2 && range < 32))) {
        input.flash = true;
        nextFlash = time + 18;
        nextAction = time + 1.4;
      } else if (range < 170 && self.cannonCooldown <= 1 / ONLINE_TICK_RATE + 1e-7) {
        if (!burst) burst = (shots++ % 2 ? 3 : 2);
        input.fire = true;
        if (--burst === 0) nextAction = time + (stats ? (0.72 + stats.fireInterval * 0.38) / power : 0.95)
          + Math.sin(time + seed) * 0.2;
      }
      return input;
    }
    const spread = stats ? (0.015 + 0.056 * (1 - stats.accuracy)) * precision : 0.032;
    const trackingError = duel && stats ? (1.3 + 1.8 * (1 - stats.accuracy)) * precision : 1.75;
    const desired = bearing + (visible ? Math.sin(time * 3 + seed) * (state.squad ? spread
      : Math.min(spread, trackingError / distance(self, target))) : 0);
    const error = turn(input, self.yaw, desired, traverse);
    if (visible && time >= nextAction && error < 0.045) {
      const range = distance(self, target);
      if (!duel && range < 32 && self.flash > 0 && time >= nextFlash && canSquadFlash(state)) {
        input.flash = true;
        nextFlash = time + 15;
      } else if (range < 210) {
        input.fire = true;
      }
      // Give the player a clear chance to regroup between exchanges.
      nextAction = time + (stats?.fireInterval ?? 1.18) / power + Math.sin(time * 2 + seed) * 0.12;
      if (++shots % 3 === 0) nextAction += 1.4 / power;
    }
    return input;
  };
}
