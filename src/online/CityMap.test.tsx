import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { CityMap } from './CityMap';
import { OnlineSimulation } from './simulation';
import { SurveillanceHud } from './SurveillanceHud';
import { SquadDebrief } from './SquadHud';
import { DELHI_SQUAD, operationRoster } from './squadRoles';

describe('Delhi radar', () => {
  it.each([false, true])('replaces concealed duel GPS, auto-route and hunter rings with an approximate area (expanded %s)', expanded => {
    const game = new OnlineSimulation('SECURE', 'delhi', false, true, 1);
    game.join('p1', 'You');
    game.join('p2', 'Rival');
    const state = game.snapshot();
    state.duelRole = 'marksman';
    state.hunters = ['p2'];
    state.squadHunter = 'p2';
    state.duelSearch = { x: 75, z: 35, radius: 20 };
    Object.assign(state.players[0], { x: -80, z: 0 });
    Object.assign(state.players[1], { x: 72, z: 38 });
    const map = () => renderToStaticMarkup(<CityMap snapshot={state} expanded={expanded}/>);
    const hidden = map();
    expect(hidden).toContain('class="map-search" pointer-events="none" transform="translate(75 35)"');
    expect(hidden).toContain('class="search-boundary" r="20"');
    expect(hidden.includes('LAST KNOWN')).toBe(expanded);
    expect(hidden).not.toMatch(/map-contact|sight-cone|polyline|stroke="white"/);
    Object.assign(state.players[1], { x: 79, z: 39, yaw: 1.2 });
    state.radar = { p1: state.players[0], p2: state.players[1], time: 0 };
    expect(map()).toBe(hidden);
    const pinned = renderToStaticMarkup(<CityMap snapshot={state} expanded={expanded} waypoint={{x: -80, z: 52}}/>);
    expect(pinned).toMatch(/<polyline[^>]*stroke="#7ce4ff"/);
    delete state.duelSearch;
    expect(map()).not.toContain('map-search');
    expect(map()).toContain('class="map-contact" cx="79" cy="39"');
    expect(map()).toContain('sight-cone');
    expect(map()).toContain('stroke="white"');
    expect(map()).toContain('<polyline');
  });

  it('highlights the search perimeter during the rival cue and brackets only the escort butterfly', () => {
    const game = new OnlineSimulation('PATROL', 'delhi', false, true, 1);
    game.join('p1', 'You');
    game.join('p2', 'Rival');
    const state = game.snapshot();
    state.duelRole = 'navigator';
    state.duelSearch = { x: 17, z: -55, radius: 20 };
    state.drones = [0, 1, 2, 3].map(id => ({ id, x: 80, z: 20 * id, y: 9,
      yaw: 0, hp: 40, range: 40, halfAngle: .42, tracking: false, mode: 'patrol', escort: id === 2 }));
    const map = (focus: 'patrol' | 'drone') =>
      renderToStaticMarkup(<CityMap snapshot={state} expanded briefingFocus={focus}/>);
    expect(map('patrol')).toContain('cx="17" cy="-55" r="20"');
    expect(map('patrol')).not.toContain('map-contact');
    expect(map('drone').match(/class="map-escort"/g)).toHaveLength(1);
    expect(map('drone').match(/class="map-drone"/g)).toHaveLength(4);
    expect(map('drone').match(/ r="14" stroke="#ffdf44"/g)).toHaveLength(4);
    state.squad = true;
    expect(map('patrol')).not.toMatch(/map-escort|map-search/);
    expect(map('patrol')).toContain('map-contact');
    state.squad = false;
    state.operation = false;
    expect(map('drone')).not.toMatch(/map-escort|map-search/);
  });

  it.each([true, false])('anchors the GPS spotlight to the real spawn, then highlights only the named group (squad %s)', squad => {
    const game = new OnlineSimulation('GPS', 'delhi', squad, true, 1);
    game.join('p1', 'You');
    if (squad) for (const unit of operationRoster(1)) game.join(unit.id, unit.name);
    else game.join('p2', 'Rival');
    const snapshot = game.snapshot();
    snapshot.operation = true;
    Object.assign(snapshot.players[0], { x: -169, z: -158, yaw: Math.PI / 2 });
    snapshot.drones = [{ id: 0, mode: 'patrol', x: 85, y: 9, z: 37, yaw: 0, range: 40,
      halfAngle: .42, hp: 40, tracking: false }];
    const map = (focus?: 'player' | 'patrol' | 'drone') => renderToStaticMarkup(
      <CityMap expanded snapshot={snapshot} briefingFocus={focus}/>);
    expect(map('player')).toContain('class="map-you" transform="translate(-169 -158)"');
    expect(map('player')).toContain('>YOU</text>');
    expect(map('player')).toContain('translate(-169 -158) rotate(-90)');
    expect(map('patrol').match(/r="10" stroke=/g)).toHaveLength(squad ? 8 : 1);
    expect(map('drone')).toContain('cx="85" cy="37" r="14"');
    expect(map()).not.toMatch(/data-focus|map-you|map-locators/);
  });

  it.each([false, true])('draws all active aircraft and beams, showing detection immediately (squad %s)', squad => {
    const game = new OnlineSimulation('RADAR', 'delhi', squad, true, 1);
    game.join('p1', 'You');
    const snapshot = game.snapshot();
    snapshot.drones = [0, 1, 2, 3].map(id => ({ id, mode: id === 2 ? 'responding' : 'patrol',
      x: id % 2 ? 80 : -80, y: 9, z: id >= 2 ? 25 : -25, yaw: 0, range: 40, halfAngle: 0.42,
      hp: 40, tracking: false }));
    const map = (expanded = false) => renderToStaticMarkup(<CityMap snapshot={snapshot} expanded={expanded}/>);
    for (const markup of [map(), map(true)]) {
      expect(markup.match(/class="drone-cone"/g)).toHaveLength(4);
      expect(markup.match(/class="map-drone"/g)).toHaveLength(4);
      expect(markup.match(/class="drone-responder"/g)).toHaveLength(1);
      expect(markup).not.toContain('fill="#ffe187"');
    }
    expect(map()).toContain('UAV 4/4');
    const hud = () => renderToStaticMarkup(<SurveillanceHud snapshot={snapshot}/>);
    expect(hud()).toBe('');
    snapshot.drones[3].tracking = true;
    snapshot.lastDroneDownAt = snapshot.time;
    snapshot.alarm = 9.5;
    snapshot.drones.shift();
    expect(map()).toContain('UAV 3/4');
    expect(map().match(/class="drone-cone"/g)).toHaveLength(3);
    expect(map().match(/fill="#ff5340"/g)).toHaveLength(1);
    expect(hud()).toContain('Detected · Break sight');
    expect(hud()).toContain('Alarm 10s');
    expect(hud()).not.toContain('meter');
    snapshot.drones = [];
    expect(map()).toContain('UAV 0/4');
    expect(map()).not.toContain('map-drone');
    expect(hud()).toContain('Airspace clear');
    expect(hud()).not.toContain('meter');
  });

  it.each([false, true])('reports the next duel fleet without adding ground rivals (infantry %s)', infantry => {
    const game = new OnlineSimulation('DUEL', 'delhi', false, infantry, 1);
    game.join('p1', 'You');
    game.join('p2', 'Scout');
    const snapshot = game.snapshot();
    snapshot.duelRole = 'sprinter';
    snapshot.nextRival = 'Sentinel';
    snapshot.stealthBonus = 500;
    snapshot.winner = 'p1';
    const debrief = () => renderToStaticMarkup(<SquadDebrief snapshot={snapshot}/>);
    expect(debrief()).toContain('Next rival: Sentinel');
    expect(debrief()).toContain('5 drones');
    expect(debrief()).toContain('Stealth bonus · +500');
    expect(debrief()).not.toContain('1v2');
    snapshot.winner = 'p2';
    expect(debrief()).toContain('reduced difficulty');
    expect(debrief()).not.toContain('5 drones');
  });

  it('keeps roamer chevrons and per-generation totals correct after shootdowns', () => {
    const game = new OnlineSimulation('FLIGHT', 'delhi', true, true, 3);
    game.join('p1', 'You');
    const snapshot = game.snapshot();
    snapshot.generation = 3;
    snapshot.drones = [5, 1, 4].map(id => ({ id, mode: 'patrol', x: 80, y: 9, z: id * 20, yaw: 0,
      range: 40, halfAngle: .42, hp: 40, tracking: id === 4 }));
    const map = () => renderToStaticMarkup(<CityMap snapshot={snapshot}/>);
    expect(map()).toContain('UAV 3/6');
    expect(map()).toContain('Active drones: 3 of 6');
    expect(map().match(/class="map-roamer"/g)).toHaveLength(2);
    expect(map()).toContain('fill="#c5a2ff"');
    expect(map()).toContain('fill="#ff5340"');
    snapshot.drones.shift();
    expect(map()).toContain('UAV 2/6');
    expect(map().match(/class="map-roamer"/g)).toHaveLength(1);
    expect(map()).not.toContain('fill="#c5a2ff"');
  });

  it('keeps routine patrols quiet, surfaces a search, and identifies genuine roof protection', () => {
    const game = new OnlineSimulation('WATCH', 'delhi', true, true, 1);
    game.join('p1', 'You');
    const snapshot = game.snapshot();
    snapshot.drones = [{ id: 0, x: -80, y: 9, z: 25, yaw: 0, range: 40, halfAngle: .42, hp: 40,
      tracking: false, mode: 'patrol' }];
    const hud = () => renderToStaticMarkup(<SurveillanceHud snapshot={snapshot}/>);
    Object.assign(snapshot.players[0], { x: 0, z: 0 });
    expect(hud()).toBe('');
    snapshot.searchUntil = snapshot.time + 20;
    expect(hud()).toContain('Drone search');
    expect(hud()).toContain('20s');
    Object.assign(snapshot.players[0], DELHI_HIDEOUTS[0].pocket);
    expect(hud()).toContain('Hidden from drones');
    snapshot.drones[0].contact = { x: 10, z: 0, time: snapshot.time - 2 };
    expect(hud()).toContain('Under cover · Lost contact');
    expect(hud()).toContain('4s');
    snapshot.drones[0].contact = undefined;
    snapshot.lastDroneDownAt = snapshot.time;
    expect(hud()).toContain('Drone down');
    snapshot.time += 20;
    snapshot.escapedAt = snapshot.time;
    expect(hud()).toContain('+500 · +1 smoke');
  });

  it('marks a roof opening under an active beam and warns until the player moves to shade', () => {
    const game = new OnlineSimulation('OPEN', 'delhi', true, true, 1);
    game.join('p1', 'You');
    const snapshot = game.snapshot(), h = DELHI_HIDEOUTS[0];
    snapshot.drones = [{ id: 0, x: h.x, y: 9, z: h.z, yaw: 0, range: 40, halfAngle: .42,
      hp: 40, tracking: false, mode: 'patrol' }];
    const hud = () => renderToStaticMarkup(<SurveillanceHud snapshot={snapshot}/>);
    const map = () => renderToStaticMarkup(<CityMap snapshot={snapshot} expanded/>);
    Object.assign(snapshot.players[0], hideoutPoint(h, 0, 1.25));
    expect(hud()).toContain('Skylight · Exposed');
    expect(map()).toContain('class="skylight-scan"');
    snapshot.drones[0].tracking = true;
    expect(hud()).toContain('Detected · Break sight');
    snapshot.drones[0].tracking = false;
    Object.assign(snapshot.players[0], h.pocket);
    expect(hud()).toContain('Hidden from drones');
    snapshot.guardSight = true;
    snapshot.alarm = 10;
    snapshot.drones[0].contact = { x: h.x, z: h.z, time: snapshot.time - 1 };
    expect(hud()).toContain('Patrol spotted you');
    expect(hud()).toContain('Alarm 10s');
    expect(hud()).not.toContain('Lost contact');
    snapshot.drones = [];
    expect(hud()).toContain('Patrol spotted you');
    snapshot.guardSight = false;
    snapshot.alarm = 0;
    expect(hud()).toBe('');
    expect(map()).not.toContain('skylight-scan');
  });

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
