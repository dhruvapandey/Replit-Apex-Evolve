import type { OnlinePlayer, PlayerId } from './protocol';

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

export function activeHunter(players: readonly Pick<OnlinePlayer, 'id' | 'lives'>[], infantry = false): PlayerId | undefined {
  const order = infantry ? INFANTRY_HUNTERS : HUNTER_ORDER;
  return order.find(id => players.some(player => player.id === id && player.lives > 0));
}
