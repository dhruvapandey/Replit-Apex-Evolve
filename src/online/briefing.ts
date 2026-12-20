import { LOST_SECONDS } from './surveillance';

export const sequence = ['insertion', 'gps', 'cover', 'drone', 'escape'] as const;
export type BriefingShot = typeof sequence[number];
export type BriefingFrame = { shot: BriefingShot; paused: boolean };

// A duel ends when the only rival falls, so there's no body or wreck to hide.
const duelSequence = ['gps', 'drone', 'escape'] as const;
export function briefingSequence(squad: boolean): readonly BriefingShot[] {
  return squad ? sequence : duelSequence;
}

export function briefingCue(shot: BriefingShot, infantry: boolean, touch: boolean, enemies: number) {
  if (enemies === 1 && shot === 'drone') return {
    title: 'Watch the sky',
    clip: 'duel-drone',
    line: 'Four drones, one in each sector. If a drone or your rival spots you, the alarm goes off. Shoot one down, and it stays down.',
    hint: infantry ? 'Hide under solid roof panels   /   Avoid skylights' : 'Break sight behind buildings   /   Deploy smoke',
  };
  if (enemies === 1 && shot === 'escape') return {
    title: 'Break contact',
    clip: 'duel-escape',
    line: 'See that red beam? Your rival knows where you are. Get off that street, Kite. Now! Let them search the spot you just left.',
    hint: 'Break line of sight   /   Stay hidden for ' + LOST_SECONDS + ' seconds',
  };
  const strength = enemies === 8 ? 'Eight' : String(enemies);
  switch (shot) {
    case 'insertion': return {
      title: 'Behind the lines',
      clip: enemies === 8 ? 'insertion' : null,
      line: 'Kite, it’s Rao. Good to hear your voice. You’re past the last checkpoint. We lost Delhi just before dawn. '
        + strength + ' hostiles are still out on patrol. Take them out, one at a time. And keep it quiet.',
      hint: 'Objective   /   Eliminate ' + enemies + ' ' + (infantry ? 'hostiles' : 'tanks') + ' undetected',
    };
    case 'gps': return {
      title: enemies === 1 ? 'One target' : 'Eyes on Delhi',
      clip: enemies === 1 ? 'duel-gps' : 'gps',
      line: enemies === 1
        ? 'Kite, Rao here. Just one target today. That gold arrow on your map? That’s you. We’ve got a live fix on your rival. Watch which way they’re facing.'
        : 'You see that gold arrow? That’s you. We’ve tapped their radios. Your GPS tracks every patrol. Watch which way they’re facing, then mark your route.',
      hint: touch ? 'Tap to plot a route   /   Tap the map in combat' : 'Click to plot a route   /   M opens the map in combat',
    };
    case 'cover': return infantry ? {
      title: 'Leave no trace',
      clip: 'cover',
      line: 'See that doorway? The one with the teal paint? That’s your hideout. Carry the bodies inside, out of sight. One more thing, Kite. Keep that suppressor on.',
      hint: touch ? 'Near a body   /   Tap Carry body, then Drop body' : 'G   Carry or drop a body     /     B   Toggle suppressor',
    } : {
      title: 'Stay mobile',
      clip: 'armour',
      line: 'Stay close to the buildings, Kite. One tank at a time. You can’t hide a wreck. Move before the next patrol gets there.',
      hint: touch ? 'Use smoke to break sight' : 'C   Deploy smoke',
    };
    case 'drone': return {
      title: 'Watch the sky',
      clip: enemies === 8 ? (infantry ? 'drone-infantry' : 'drone-armour') : null,
      line: (enemies === 8 ? 'Four drones, one in each sector.' : 'Watch for faster drones roaming between sectors.')
        + ' Shoot one down, and it stays down. '
        + (infantry ? 'If they find a body' : 'If they spot a wreck')
        + ', the alarm brings the others in, one by one.',
      hint: 'Spotted by a patrol or drone? Instant alarm.' + (infantry ? ' Stay out of skylight beams.' : ''),
    };
    case 'escape': return {
      title: 'Break contact',
      clip: 'escape',
      line: 'Red beam? They’ve seen you. Up to three hunters are heading for your last known position. Shoot it down, Kite. Then get off that street!',
      hint: 'Break line of sight   /   Stay hidden for ' + LOST_SECONDS + ' seconds',
    };
  }
}
