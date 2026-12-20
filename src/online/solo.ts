import { OnlineSimulation } from './simulation';
import { createDelhiBot } from './delhiBot';
import { createDelhiSquad } from './delhiSquad';
import { duelRotation, operationRoster } from './squadRoles';
import { createStealthDirector } from './stealth';
import { ONLINE_TICK_RATE, type OnlineInput } from './protocol';
import type { OnlineConnection } from './client';

// Keep one set of movement, visibility, scoring and rematch rules for both duels.
export function startSolo(publish: (state: OnlineConnection) => void, squad = false, infantry = false) {
  const seed = String(100000 + Math.floor(Math.random() * 900000));
  const game = new OnlineSimulation(seed, 'delhi', squad, infantry, 1);
  const evolution = createDelhiSquad(seed, infantry, true);
  const director = createStealthDirector();
  const duel = squad ? null : duelRotation(seed, true);
  const roster = () => duel ? [{ ...operationRoster(1)[duel.index], id: 'p2' as const }]
    : operationRoster(evolution.progress().generation);
  let rivals = roster();
  const controllers = () => rivals.map(({ id }, i) => ({
    id, think: createDelhiBot(id, evolution.genomes[duel?.index ?? i], director),
  }));
  let bots = controllers();
  let active = false;
  game.join('p1', 'You');
  for (const rival of rivals) game.join(rival.id, rival.name);
  game.setReady('p1', true);
  for (const rival of rivals) game.setReady(rival.id, true);
  function assignHunters() {
    if (!squad) return;
    const state = game.state;
    const mobile = state.players.slice(1).filter(p => p.lives && /^(Scout|Flanker|Marshal|Dodger)/.test(p.name));
    const second = mobile.length > 1 ? mobile[1 + (state.round % (mobile.length - 1))] : undefined;
    state.hunters = state.alarm ? state.players.slice(1).filter(p => p.lives).map(p => p.id)
      : mobile.slice(0,1).map(p => p.id).concat(second ? [second.id] : []);
    state.squadHunter = state.hunters[0];
  }
  function deployRivals() {
    Object.assign(game.state, evolution.progress());
    if (duel) {
      const rival = rivals[0];
      game.state.duelRole = rival.role;
      game.state.players[1].name = rival.name;
    }
    if (infantry) game.state.ambushSkills = Object.fromEntries(
      rivals.map(({ id }, i) => [id, evolution.genomes[duel?.index ?? i].ambush]),
    );
    director.deploy(game.state);
    assignHunters();
  }
  deployRivals();
  function emit() {
    const snapshot = game.snapshot();
    if (snapshot.phase === 'finished') {
      if (duel) snapshot.nextRival = duel.nextName;
      else snapshot.squadLeader = evolution.leader();
    }
    publish({status:'connected', snapshot, playerId:'p1', code:'', ping:null, error:''});
  }
  emit();
  let previous = performance.now();
  let remaining = 0;
  const step = 1 / ONLINE_TICK_RATE;
  const timer = window.setInterval(() => {
    const now = performance.now();
    const elapsed = Math.min((now-previous)/1000, 0.15);
    previous = now;
    if (document.hidden || game.state.phase === 'finished' || (game.state.phase === 'playing' && !active)) return;
    remaining += elapsed;
    if (remaining < step) return;
    while (remaining >= step) {
      remaining -= step;
      if (game.state.phase === 'playing') {
        if (!active) break;
        for (const bot of bots) game.setInput(bot.id, bot.think(game.state));
        game.step(step);
        evolution.observe(game.state, step);
        director.update(game.state, step);
        assignHunters();
      } else game.step(step);
    }
    emit();
  }, 1000 / ONLINE_TICK_RATE);
  return {
    setActive: (value: boolean) => { active = value; },
    setInput: (input: OnlineInput) => game.setInput('p1', input),
    rematch: () => {
      if (game.state.phase !== 'finished') return;
      active = false;
      remaining = 0;
      evolution.advance(game.state.winner, !!duel);
      duel?.rotate();
      Object.assign(game.state, evolution.progress());
      rivals = roster();
      for (const rival of rivals) if (!game.state.players.some(p => p.id === rival.id)) game.join(rival.id, rival.name);
      bots = controllers();
      game.requestRematch('p1');
      for (const rival of rivals) game.requestRematch(rival.id);
      deployRivals();
      emit();
    },
    leave: () => window.clearInterval(timer),
  };
}
