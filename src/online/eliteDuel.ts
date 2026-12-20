import { intactHideouts, type DelhiHideout } from '../game/delhiHideouts';
import type { XzPoint } from '../game/physics';
import { createSeededRandom } from '../simulation/random';
import { delhiRoute, delhiVisible, infantryLaneClear, type DangerZone } from './delhiNavigation';
import { ambushPost } from './infantryTactics';
import type { OnlineInput, OnlinePlayer, OnlineSnapshot } from './protocol';

const distance = (a: XzPoint, b: XzPoint) => Math.hypot(a.x - b.x, a.z - b.z);
type Contact = XzPoint & { time: number };

// Use the existing shuffled lineages, including distinct tactics for the two
// marksmen and the two navigators. No additional roll on every simulation tick.
export function duelStyle(name: string) {
  switch (name) {
    case 'Ranger': return 'Sniper';
    case 'Spectre': return 'Ghost';
    case 'Flanker': case 'Dodger': return 'Flanker';
    case 'Gunner': return 'Trapper';
    case 'Scout': case 'Marshal': return 'Hunter';
    default: return 'Defender';
  }
}

/** Plan around buildings, sounds and sightings only. No hidden player coordinates. */
export function createDuelDefense(self: OnlinePlayer, state: OnlineSnapshot, skill: number,
  danger: readonly DangerZone[] = []) {
  const style = duelStyle(self.name);
  const rng = createSeededRandom(state.code + ':duel-post:' + state.round);
  const anchor = { x: self.x, z: self.z };
  const tankPeek = { x: self.x, z: self.z - Math.cos(self.yaw) * 8 };
  let site = self.infantry ? intactHideouts(state.buildings).find(h => distance(self, h.pocket) < 1) : undefined;
  let post = site && ambushPost(anchor, Math.max(.65, skill), site, state.time + rng.range(1, 3));
  let path: XzPoint[] = [];
  let changeAt = state.time + (style === 'Ghost' ? 12 : style === 'Hunter' ? 17 : Infinity);
  let lastHit = self.lives, lastEscort = -Infinity, lastMove = -Infinity;
  let alertUntil = 0, holdUntil = 0;
  let previous: DelhiHideout | undefined;

  function relocate(s: OnlineSnapshot, unit: OnlinePlayer, contact?: Contact) {
    // Prefer a different angle and a short, sheltered run over crossing a
    // whole district. Avoid the lane that cost this lineage its previous duel.
    const sites = intactHideouts(s.buildings).filter(h => h !== site && h !== previous)
      .map(h => ({ h, cost: distance(h.pocket, unit) + rng.range(0, 14)
        + (contact && delhiVisible(h.entry, contact, s.buildings, [], true) ? 32 : 0)
        + (danger.some(z => distance(h.pocket, z) < z.radius) ? 40 : 0) }))
      .sort((a, b) => a.cost - b.cost);
    for (const { h } of sites.slice(0, 4)) {
      const route = delhiRoute(unit, h.pocket, s.buildings, true, danger).slice(1);
      if (!route.length) continue;
      previous = site;
      site = h;
      post = ambushPost(h.pocket, Math.max(.65, skill), h);
      path = route;
      lastMove = s.time;
      changeAt = Infinity;
      return;
    }
    changeAt = s.time + 4;
  }

  function update(unit: OnlinePlayer, s: OnlineSnapshot, contact?: Contact) {
    const hit = unit.lives < lastHit;
    lastHit = unit.lives;
    const lost = (s.escortDownAt ?? -Infinity) > lastEscort;
    if (lost) {
      lastEscort = s.escortDownAt!;
      alertUntil = s.time + 6;
    }
    const demolished = site && !intactHideouts(s.buildings).includes(site);
    const exposed = hit || lost || (contact && distance(contact, unit) < 18 && !s.guardSight);
    if (demolished || (exposed && s.time - lastMove > 8 && !path.length)) {
      // Briefly break contact, then cover a new angle before re-engaging.
      holdUntil = s.time + rng.range(1.1, 2.1);
      if (site && (demolished || hit || lost || style === 'Ghost')) {
        changeAt = Math.min(changeAt, demolished ? s.time : holdUntil);
      }
      lastMove = s.time;
    }
    if (site && s.time >= changeAt && (!s.guardSight || demolished)) relocate(s, unit, contact);
    if (!site && !unit.infantry && lost) holdUntil = s.time + 4;
  }

  function defend(unit: OnlinePlayer, s: OnlineSnapshot, input: OnlineInput,
    contact: Contact | undefined, visible: boolean, pace: number) {
    if (!site || !post) return;
    if (path.length) {
      while (path.length && distance(unit, path[0]) < .23) path.shift();
      if (!path.length) {
        changeAt = s.time + (style === 'Ghost' ? rng.range(8, 15) : style === 'Hunter' ? 18 : Infinity);
      } else if (!visible) {
        const step = path[0];
        const speed = pace / distance(unit, step);
        input.moveX = (step.x - unit.x) * speed;
        input.moveZ = (step.z - unit.z) * speed;
        input.sprint = true;
        input.crouch = false;
        return step;
      } else {
        // Combat can push the runner past a turn. Rejoin from the new position.
        path = [];
        changeAt = s.time + 8;
        return;
      }
    }
    if (s.time < holdUntil && !visible) {
      // Feign a retreat from the doorway but keep aiming at the approach.
      const gap = distance(unit, site.pocket);
      const retreat = gap > .22 && gap < 7 && infantryLaneClear(unit, site.pocket, s.buildings);
      const speed = retreat ? pace / gap : 0;
      input.moveX = (site.pocket.x - unit.x) * speed;
      input.moveZ = (site.pocket.z - unit.z) * speed;
      input.sprint = retreat;
      input.crouch = !retreat;
      return contact ?? site.entry;
    }
    if (post(unit, s, input, contact, visible, pace)) {
      return contact ?? (site.exit && Math.sin(s.time * (s.time < alertUntil ? 2.5 : .8)) > .6
        ? site.exit : site.entry);
    }
  }
  return {
    style, update, defend,
    get home() { return site?.pocket ?? anchor; },
    get moving() { return path.length > 0; },
    get holding() { return !!site && !!post; },
    alert: (time: number) => time < alertUntil,
    ambushing: (time: number) => time < holdUntil,
    tankPost: (elapsed: number, time: number) => time < holdUntil || elapsed % 7 < 4.5 ? anchor : tankPeek,
  };
}
