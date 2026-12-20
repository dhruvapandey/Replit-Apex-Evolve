import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';
import { CityMap } from './CityMap';
import { OnlineSimulation } from './simulation';
import { DELHI_SQUAD, operationRoster } from './squadRoles';

describe('Delhi radar', () => {
  it.each([true, false])('does not promise fixed spawns in randomized previews (infantry: %s)', infantry => {
    const map = renderToStaticMarkup(<CityMap expanded previewSquad previewInfantry={infantry}/>);
    expect(map).toContain('Starting positions change');
    expect(map).not.toContain('<circle');
    expect(map.includes('Teal brackets mark hideouts')).toBe(infantry);
    const duel = renderToStaticMarkup(<CityMap expanded previewInfantry={infantry}/>);
    expect(duel).toContain('fill="#ff493c"');
    expect(duel).not.toContain('hunter');
    expect(duel).not.toContain('city-cover');
    const solo = renderToStaticMarkup(<CityMap expanded previewInfantry={infantry} previewDuel/>);
    expect(solo.includes('Teal brackets mark hideouts')).toBe(infantry);
    expect(solo).not.toContain('hunter');
  });

  it('draws live vision and multiple hunter rings for the whole operation without a radar scan', () => {
    const game = new OnlineSimulation('LIVE', 'delhi', true, true, 1);
    game.join('p1','You');
    for (const unit of operationRoster(1)) game.join(unit.id, unit.name);
    game.state.hunters = ['p3', 'p8'];
    const map = renderToStaticMarkup(<CityMap expanded snapshot={game.snapshot()}/>);
    expect(map.match(/class="sight-cone"/g)).toHaveLength(8);
    expect(map.match(/stroke="white"/g)).toHaveLength(2);
    for (const { name, color } of operationRoster(1)) expect(map).toContain('fill="' + color + '">' + name + '</text>');
  });

  it.each([true, false])('shows nearby infantry cover on radar and all hideouts on the map (squad: %s)', squad => {
    const game = new OnlineSimulation('123456', 'delhi', squad, true);
    if (!squad) game.state.duelRole = 'dodger';
    game.join('p1', 'Player');
    const snapshot = game.snapshot();
    const radar = renderToStaticMarkup(<CityMap snapshot={snapshot}/>);
    const map = renderToStaticMarkup(<CityMap snapshot={snapshot} expanded/>);
    const [self] = snapshot.players;
    for (const { x, z } of DELHI_HIDEOUTS) {
      const marker = `translate(${x} ${z}) rotate(`;
      expect(map).toContain(marker);
      expect(radar.includes(marker)).toBe(Math.hypot(x-self.x, z-self.z) <= 80);
    }
    const { pocket } = DELHI_HIDEOUTS[0];
    const pinned = renderToStaticMarkup(<CityMap snapshot={snapshot} expanded waypoint={pocket}/>);
    expect(pinned).toContain(`${pocket.x},${pocket.z}" stroke="#7ce4ff"`);
  });

  it('shows the new hunter at the last scan, removing downed and unscanned contacts', () => {
    const game = new OnlineSimulation('123456', 'delhi', true);
    game.join('p1', 'Player');
    for (const unit of DELHI_SQUAD) game.join(unit.id, unit.name);
    const snapshot = game.snapshot();
    snapshot.radar = { time: 0, p1: { x: 0, z: 0 }, p2: { x: 7, z: 8 }, p4: { x: 70, z: -32 } };
    snapshot.players.find(p => p.id === 'p2')!.lives = 0;
    snapshot.squadHunter = 'p4';
    const map = renderToStaticMarkup(<CityMap snapshot={snapshot}/>);
    expect(map).toContain('last radar fixes: Flanker.');
    expect(map).toContain('active hunter, Flanker');
    expect(map).toContain('cx="70" cy="-32" r="9" fill="#559bff"');
    expect(map).not.toContain('Sentinel');
  });
});
