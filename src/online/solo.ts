import { OnlineSimulation } from './simulation';
import { createDelhiBot } from './delhiBot';
import { createDelhiSquad, DELHI_SQUAD } from './delhiSquad';
import { activeHunter, duelRotation } from './squadRoles';
import { ONLINE_TICK_RATE, type OnlineInput } from './protocol';
import type { OnlineConnection } from './client';

// Keep one set of movement, visibility, scoring and rematch rules for both duels.
export function startSolo(publish: (state: OnlineConnection) => void, squad = false, infantry = false) {
  const seed = String(100000 + Math.floor(Math.random() * 900000));
  const game = new OnlineSimulation(seed, 'delhi', squad, infantry);
  const evolution = createDelhiSquad(seed, infantry);
  const duel = squad ? null : duelRotation(seed);
  const rivals = duel ? [{ id: 'p2', name: DELHI_SQUAD[duel.index].name }] as const : DELHI_SQUAD;
  const controllers = () => rivals.map(({ id }, i) => ({
    id, think: createDelhiBot(id, evolution.genomes[duel?.index ?? i]),
  }));
  let bots = controllers();
  let active = false;
  game.join('p1', 'You');
  for (const rival of rivals) game.join(rival.id, rival.name);
  game.setReady('p1', true);
  for (const rival of rivals) game.setReady(rival.id, true);
  function deployRivals() {
    Object.assign(game.state, evolution.progress());
    if (duel) {
      const rival = DELHI_SQUAD[duel.index];
      game.state.duelRole = rival.role;
      game.state.players[1].name = rival.name;
      return;
    }
    if (infantry) game.state.ambushSkills = Object.fromEntries(
      DELHI_SQUAD.map(({ id }, i) => [id, evolution.genomes[i].ambush]),
    );
    game.state.squadHunter = activeHunter(game.state.players, infantry);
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
        if (squad) game.state.squadHunter = activeHunter(game.state.players, infantry);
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
      bots = controllers();
      game.requestRematch('p1');
      for (const rival of rivals) game.requestRematch(rival.id);
      deployRivals();
      emit();
    },
    leave: () => window.clearInterval(timer),
  };
}
