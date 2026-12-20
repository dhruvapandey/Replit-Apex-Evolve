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
  // Only the GPS transmission applies to a lone rival. Don't play squad
  // recordings about finding bodies or sending three hunters into a duel.
  if (enemies === 1 && shot === 'drone') return {
    title: 'Watch the sky',
    clip: null,
    line: 'Four drones. One in each sector. If a drone or your rival spots you, the alarm sounds. Shoot a drone down and it stays down for the round.',
    hint: infantry ? 'Hide under solid roof panels   /   Avoid skylights' : 'Break sight behind buildings   /   Deploy smoke',
  };
  if (enemies === 1 && shot === 'escape') return {
    title: 'Break contact',
    clip: null,
    line: 'A red beam means your rival has your position. Get off that street, Kite. Let them search the spot you just left.',
    hint: 'Break line of sight   /   Stay hidden for ' + LOST_SECONDS + ' seconds',
  };
  const strength = enemies === 8 ? 'Eight' : String(enemies);
  switch (shot) {
    case 'insertion': return {
      title: 'Behind the lines',
      clip: enemies === 8 ? 'insertion' : null,
      line: 'Kite, it’s Rao. You’re through the last checkpoint. Delhi fell just before dawn. '
        + strength + ' hostiles are still out there on patrol. Take them out. Quietly.',
      hint: 'Objective   /   Eliminate ' + enemies + ' ' + (infantry ? 'hostiles' : 'tanks') + ' undetected',
    };
    case 'gps': return {
      title: enemies === 1 ? 'One target' : 'Eyes on Delhi',
      clip: 'gps',
      line: 'See that gold arrow? That’s you. We’ve tapped their radios, so your GPS tracks every patrol. Watch where they’re looking, then mark your route.',
      hint: touch ? 'Tap to plot a route   /   Tap the map in combat' : 'Click to plot a route   /   M opens the map in combat',
    };
    case 'cover': return infantry ? {
      title: 'Leave no trace',
      clip: 'cover',
      line: 'See that doorway with the teal paint? That’s where you hide the bodies. Pick them up, carry them inside, and drop them out of sight. And Kite? Keep that suppressor on.',
      hint: touch ? 'Near a body   /   Tap Carry body, then Drop body' : 'G   Carry or drop a body     /     B   Toggle suppressor',
    } : {
      title: 'Stay mobile',
      clip: 'armour',
      line: 'Stay close to the buildings. Pick off one tank at a time. You can’t hide a wreck, so be gone before the next patrol gets there.',
      hint: touch ? 'Use smoke to break sight' : 'C   Deploy smoke',
    };
    case 'drone': return {
      title: 'Watch the sky',
      clip: enemies === 8 ? (infantry ? 'drone-infantry' : 'drone-armour') : null,
      line: (enemies === 8 ? 'Four drones. One in each sector.' : 'Watch for faster drones roaming between sectors.')
        + ' Shoot one down, and it stays down. '
        + (infantry ? 'If they find a body' : 'If they spot a wreck')
        + ', the alarm brings the others in, one by one.',
      hint: 'Spotted by a patrol or drone? Instant alarm.' + (infantry ? ' Stay out of skylight beams.' : ''),
    };
    case 'escape': return {
      title: 'Break contact',
      clip: 'escape',
      line: 'If it turns red, you’ve been spotted. Up to three hunters will head straight for your last known position. Shoot it down and move, Kite. Get off that street!',
      hint: 'Break line of sight   /   Stay hidden for ' + LOST_SECONDS + ' seconds',
    };
  }
}
