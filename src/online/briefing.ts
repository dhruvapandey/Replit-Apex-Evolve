import { LOCK_SECONDS, LOST_SECONDS } from './surveillance';

export const sequence = ['insertion', 'gps', 'cover', 'drone', 'escape'] as const;
export type BriefingShot = typeof sequence[number];
export type BriefingFrame = { shot: BriefingShot; paused: boolean };

export function briefingCue(shot: BriefingShot, infantry: boolean, touch: boolean, enemies: number) {
  const strength = enemies === 8 ? 'Eight' : String(enemies);
  switch (shot) {
    case 'insertion': return {
      title: 'Behind the lines',
      line: 'Kite, this is Rao. Delhi fell before dawn. Our driver got you through the last checkpoint. '
        + strength + ' hostiles patrol the city. Take them out quietly.',
      hint: 'Objective   /   Eliminate ' + enemies + ' ' + (infantry ? 'hostiles' : 'tanks') + ' undetected',
    };
    case 'gps': return {
      title: 'Eyes on Delhi',
      line: 'We tapped their radios. Your GPS tracks every patrol, all the time. You’re the gold arrow. Watch their sight cones and mark your route.',
      hint: touch ? 'Tap to plot a route   /   Tap the map in combat' : 'Click to plot a route   /   M opens the map in combat',
    };
    case 'cover': return infantry ? {
      title: 'Leave no trace',
      line: 'Keep your suppressor on. After each kill, pick up the body. Carry it inside a hideout and drop it out of sight. Look for teal doorways.',
      hint: touch ? 'Near a body   /   Tap Carry body, then Drop body' : 'G   Carry or drop a body     /     B   Toggle suppressor',
    } : {
      title: 'Stay mobile',
      line: 'Use the buildings to mask your approach. Pick off one tank at a time. You can’t hide a wreck, so be gone before the next patrol arrives.',
      hint: touch ? 'Use smoke to break sight' : 'C   Deploy smoke',
    };
    case 'drone': return {
      title: 'Watch the sky',
      line: 'If they see you, they’ll open fire. If they spot ' + (infantry ? 'a body' : 'a wreck')
        + ', they’ll sound the alarm and launch a drone. Stay out of that beam.',
      hint: 'Surveillance   /   ' + LOCK_SECONDS + ' seconds in the beam to lock on',
    };
    case 'escape': return {
      title: 'Break contact',
      line: 'Red means it’s got you. Up to three hunters will close on your last known position. Shoot the drone down and move. Change streets, Kite. Now.',
      hint: 'Break line of sight   /   Stay hidden for ' + LOST_SECONDS + ' seconds',
    };
  }
}
