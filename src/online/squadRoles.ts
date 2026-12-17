import type { OnlinePlayer, PlayerId } from './protocol';
import { createSeededRandom } from '../simulation/random';

export const DELHI_SQUAD = [
  { id: 'p2', name: 'Sentinel', role: 'marksman', color: '#ff6559' },
  { id: 'p3', name: 'Scout', role: 'sprinter', color: '#ff973b' },
  { id: 'p4', name: 'Flanker', role: 'navigator', color: '#559bff' },
  { id: 'p5', name: 'Dodger', role: 'dodger', color: '#cc84ff' },
  { id: 'p6', name: 'Gunner', role: 'artillery', color: '#99d645' },
] as const;

export const HUNTER_ORDER = ['p3', 'p4', 'p5', 'p2', 'p6'] as const;
const INFANTRY_HUNTERS = ['p3', 'p4'] as const;

export function specialist(id: PlayerId) {
  return DELHI_SQUAD.find(member => member.id === id);
}

// A shuffled bag guarantees all five rivals before a repeat, including
// across losses. Don't repeat the last opponent at the boundary either.
export function duelRotation(seed: string) {
  const rng = createSeededRandom(seed + ':duel');
  const queue: number[] = [];
  function draw(previous?: number) {
    if (!queue.length) {
      const bag = DELHI_SQUAD.map((_, i) => i);
      while (bag.length) queue.push(bag.splice(rng.int(0, bag.length - 1), 1)[0]);
      if (queue[0] === previous) [queue[0], queue[1]] = [queue[1], queue[0]];
    }
    return queue.shift()!;
  }
  let current = draw(), next = draw(current);
  return {
    get index() { return current; },
    get nextName() { return DELHI_SQUAD[next].name; },
    rotate() { current = next; next = draw(current); },
  };
}

export function activeHunter(players: readonly Pick<OnlinePlayer, 'id' | 'lives'>[], infantry = false): PlayerId | undefined {
  const order = infantry ? INFANTRY_HUNTERS : HUNTER_ORDER;
  return order.find(id => players.some(player => player.id === id && player.lives > 0));
}
