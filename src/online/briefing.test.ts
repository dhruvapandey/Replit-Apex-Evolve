import { expect, it } from 'vitest';
import { briefingCue, briefingSequence, sequence } from './briefing';
import { createBriefingCamera } from './briefingCamera';
import { OnlineSimulation } from './simulation';
import { operationRoster } from './squadRoles';
import { droneFan, LOST_SECONDS } from './surveillance';

it.each([1, 8])('matches the GPS explanation to the markers for %i enemies', enemies => {
  const { cues, line } = briefingCue('gps', true, false, enemies);
  expect(cues?.map(cue => cue.focus)).toEqual(['player', 'patrol', 'drone']);
  expect(cues?.map(cue => cue.at)).toEqual(enemies === 1 ? [0, 5.6, 11.38] : [0, 2.48, 8.4]);
  expect(line).toContain('gold arrow');
  expect(line).toContain(enemies === 1 ? 'red dot is your rival' : 'enemy patrols');
  expect(line).toMatch(/butterflies.*drones/);
});

it('has a recorded line for each opening scene and never voices a stale enemy count', () => {
  const files = import.meta.glob('/public/briefing/*.mp3', { query: '?url' });
  for (const infantry of [true, false]) {
    for (const squad of [true, false]) {
      for (const shot of briefingSequence(squad)) {
        const { clip } = briefingCue(shot, infantry, false, squad ? operationRoster(1).length : 1);
        expect(files['/public/briefing/' + clip + '.mp3']).toBeDefined();
      }
    }
  }
  expect(briefingCue('insertion', true, false, 9).clip).toBeNull();
});

it('briefs the actual squad size, equipment, device, and surveillance rules', () => {
  expect(briefingCue('insertion', true, false, operationRoster(1).length).line).toContain('Eight');
  expect(briefingCue('insertion', true, false, 9).line).toContain('9 hostiles');
  expect(briefingCue('cover', true, true, 8).hint).toContain('Tap Carry body');
  expect(briefingCue('cover', true, false, 8).hint).toContain('G ');
  const armour = sequence.map(shot => briefingCue(shot, false, false, 8).line).join(' ');
  expect(armour).toContain('wreck');
  expect(armour).not.toMatch(/body|suppressor/);
  expect(briefingCue('drone', true, false, 8).hint).toMatch(/instant alarm.*skylight/i);
  expect(briefingCue('drone', true, false, 9).line).toContain('roaming');
  expect(briefingCue('drone', true, false, 9).clip).toBeNull();
  expect(briefingCue('escape', true, false, 8).hint).toContain(LOST_SECONDS + ' seconds');
});

it.each([true, false])('briefs one rival with only the applicable radio and drone scenes (infantry %s)', infantry => {
  expect(briefingSequence(true)).toEqual(sequence);
  const shots = briefingSequence(false);
  expect(shots).toEqual(['gps', 'drone', 'escape']);
  const cues = shots.map(shot => briefingCue(shot, infantry, true, 1));
  expect(cues.map(cue => cue.clip)).toEqual([infantry ? 'duel-gps' : 'duel-gps-armour', 'duel-drone', 'duel-escape']);
  expect(cues[0].title).toBe('One target');
  expect(cues[0].hint).toContain('Tap');
  expect(cues[0].line.includes('dashed circle')).toBe(infantry);
  expect(cues[0].cues?.[2].at).toBe(infantry ? 11.38 : 9.5);
  expect(cues[1].line).toMatch(/Four drones.*white brackets.*escort.*alarm/);
  expect(cues[1].hint).toContain(infantry ? 'skylights' : 'smoke');
  expect(cues[2].hint).toContain(LOST_SECONDS + ' seconds');
  expect(cues.map(cue => cue.line).join(' ')).not.toMatch(/hunters|hostiles|bodies|wreck/i);
});

it.each([true, false])('previews search and lock without changing the deployment (infantry %s)', infantry => {
  const game = new OnlineSimulation('INSERT', 'delhi', true, infantry, 1);
  game.join('p1', 'Kite');
  for (const bot of operationRoster(1)) game.join(bot.id, bot.name);
  const state = game.snapshot();
  const initial = structuredClone(state);
  const camera = createBriefingCamera();
  for (const shot of sequence) {
    const cut = camera({ shot, paused: false }, 16/9, .016, state);
    const position = cut.camera.position.clone();
    const paused = camera({ shot, paused: true }, 16/9, 1, state);
    expect(paused.camera.position).toEqual(position);
    if (shot === 'drone' || shot === 'escape') {
      expect(cut.preview?.drones?.[0].tracking).toBe(shot === 'escape');
      expect(droneFan(cut.preview!, cut.preview!.drones![0]).length).toBeGreaterThan(2);
    } else expect(cut.preview).toBeUndefined();
  }
  expect(state).toEqual(initial);
});
