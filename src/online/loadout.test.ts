import { describe, expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { cycleWeapon, INFANTRY, newInfantry, usableWeapon } from './infantry';
import { emptyOnlineInput, ONLINE_TICK_RATE, SQUAD_IDS, type OnlineInput } from './protocol';
import { OnlineSimulation } from './simulation';

const dt = 1 / ONLINE_TICK_RATE;
function deploy(squad = false) {
  const game = new OnlineSimulation('ARMORY', 'delhi', squad, true);
  for (const id of SQUAD_IDS.slice(0, squad ? 6 : 2)) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const [self, rival] = game.state.players;
  let seq = 0;
  function step(extra: Partial<OnlineInput>) {
    game.setInput('p1', { ...emptyOnlineInput(++seq), weapon: 'rifle', ...extra });
    game.step(dt);
  }
  return { game, self, rival, step };
}

describe('knife combat', () => {
  const slash = { weapon: 'knife', fire: true } as const;
  it('hits only the closest enemy inside a forward sweep, not someone behind them', () => {
    const { game, self, rival, step } = deploy(true);
    Object.assign(rival, { x: self.x + 0.35, z: self.z - 1.15 });
    const other = game.state.players[2];
    Object.assign(other, { x: self.x, z: self.z - 2.1 });
    step(slash);
    expect(rival.lives).toBe(0);
    expect(other.lives).toBe(55);
    expect(self.infantry).toEqual(newInfantry());
    expect(game.state.events.some(e => e.kind === 'hurt' && e.weapon === 'knife')).toBe(true);
  });

  it('does not hit through solid walls, outside reach, behind the attacker or straight above', () => {
    const { self, rival, step, game } = deploy(true);
    const court = DELHI_HIDEOUTS[0];
    Object.assign(self, hideoutPoint(court, -1, 2.1));
    Object.assign(rival, hideoutPoint(court, -1, 3.8));
    step(slash);
    expect(rival.lives).toBe(55);
    Object.assign(self, { x: -80, z: 34 });
    for (const [offset, angle] of [[-INFANTRY.knife.range - 0.01, 0], [1, 0], [-1.2, Math.PI / 2]]) {
      game.step(0.7);
      Object.assign(rival, { x: self.x, z: self.z + offset });
      step({ ...slash, pitch: angle });
      expect(rival.lives).toBe(55);
    }
    expect(game.state.events.filter(e => e.weapon === 'knife' && e.kind === 'shot')).toHaveLength(4);
  });

  it('shares the cooldown, requires two swings in duels, and refills both kits on rematch', () => {
    const { game, self, rival, step } = deploy();
    Object.assign(self.infantry!, { rifle: 0, rifleReserve: 0, pistol: 0, pistolReserve: 0 });
    Object.assign(rival, { x: self.x, z: self.z - 1.5 });
    step(slash);
    expect(rival.lives).toBe(40);
    for (let i = 0; i < 15; i++) step(slash);
    expect(rival.lives).toBe(40);
    game.step(0.15);
    expect(game.state.winner).toBe('p1');
    for (const p of game.state.players) game.requestRematch(p.id);
    for (const p of game.state.players) {
      expect(p.infantry).toEqual(newInfantry());
      expect(p.weapon).toBe('rifle');
    }
  });

  it('rejects knife controls in tank matches', () => {
    const game = new OnlineSimulation('TANK01', 'delhi');
    game.join('p1', 'Tank');
    expect(game.setInput('p1', { ...emptyOnlineInput(1), ...slash })).toBe(false);
  });
});

describe('infantry ammunition', () => {
  it('gives both duelists 300 + 90 rounds and each of five defenders 60 + 30', () => {
    const standard = { rifle: 30, rifleReserve: 270, pistol: 15, pistolReserve: 75 };
    for (const p of deploy().game.state.players) expect(p.infantry).toMatchObject(standard);
    const { game, self } = deploy(true);
    expect(self.infantry).toMatchObject(standard);
    expect(game.state.players).toHaveLength(6);
    for (const bot of game.state.players.slice(1)) {
      expect(bot.infantry).toMatchObject({ rifle: 30, rifleReserve: 30, pistol: 15, pistolReserve: 15 });
    }
  });

  it('fires exactly the allocated rounds, switches automatically and stays dry', () => {
    const { game, self, step } = deploy();
    const shots = { rifle: 0, pistol: 0, knife: 0 };
    let last = 0;
    for (let i = 0; i < 100 * ONLINE_TICK_RATE && shots.knife < 2; i++) {
      step({ fire: true, pitch: 1.5 });
      const event = game.state.events.at(-1);
      if (event && event.id > last && event.kind === 'shot') {
        if (event.weapon === 'rifle' || event.weapon === 'pistol' || event.weapon === 'knife') shots[event.weapon]++;
        last = event.id;
      }
    }
    expect(shots).toEqual({ rifle: 300, pistol: 90, knife: 2 });
    step({ weapon: 'pistol', ads: true, reload: true });
    expect(self.weapon).toBe('knife');
    expect(self.infantry).toMatchObject({
      pistol: 0, rifle: 0, pistolReserve: 0, rifleReserve: 0, ads: false, reload: 0,
    });
  });

  it('spends only the missing rounds, handles a short last magazine and never spends on cancel', () => {
    const { game, self, step } = deploy();
    Object.assign(self.infantry!, { rifle: 25, rifleReserve: 8 });
    step({ reload: true });
    step({ weapon: 'knife' });
    expect(self.infantry).toMatchObject({ reload: 0, rifle: 25, rifleReserve: 8 });
    step({ reload: true });
    game.step(2.3);
    expect(self.infantry).toMatchObject({ rifle: 30, rifleReserve: 3 });
    self.infantry!.rifle = 0;
    game.step(2.3);
    expect(self.infantry).toMatchObject({ rifle: 3, rifleReserve: 0, reload: 0 });
    step({ reload: true });
    expect(self.infantry!.reload).toBe(0);
  });

  it('cycles past spent weapons and preserves two-gun controls for old rooms', () => {
    const kit = newInfantry();
    expect(cycleWeapon(kit, 'rifle')).toBe('pistol');
    expect(cycleWeapon(kit, 'pistol')).toBe('knife');
    expect(cycleWeapon(kit, 'knife')).toBe('rifle');
    kit.rifle = 0;
    expect(usableWeapon(kit, 'rifle')).toBe('rifle');
    kit.rifleReserve = 0;
    expect(cycleWeapon(kit, 'knife')).toBe('pistol');
    kit.pistolReserve = kit.pistol = 0;
    expect(cycleWeapon(kit, 'knife')).toBe('knife');
    Reflect.deleteProperty(kit, 'rifleReserve');
    Reflect.deleteProperty(kit, 'pistolReserve');
    expect(cycleWeapon(kit, 'pistol')).toBe('rifle');
    expect(usableWeapon(kit, 'knife')).not.toBe('knife');
  });
});
