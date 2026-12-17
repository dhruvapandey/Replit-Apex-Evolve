import {
  createFounderEnemyGenomes, ENEMY_MUTATION_STRENGTH, evolveEnemyGenomes, GENE_KEYS, type EnemyGenome,
} from '../game/enemyEvolution';
import { createSeededRandom } from '../simulation/random';
import type { OnlineSnapshot, PlayerId } from './protocol';
import { DELHI_SQUAD } from './squadRoles';

export { DELHI_SQUAD };
export type DelhiGenome = EnemyGenome & { ambush?: number };

const roles = DELHI_SQUAD.map(member => member.role);

export function founderAmbush(role: EnemyGenome['role']) {
  switch (role) {
    case 'marksman': return 0.98;
    case 'artillery': return 0.54;
    case 'navigator': return 0.34;
    case 'dodger': return 0.25;
    default: return 0.14;
  }
}

// Keep difficulty independent of genetics: a retry never breeds a stronger
// squad, and clearing a hard generation doesn't undo several retries at once.
export function nextSquadPower(current: number, winner: PlayerId | null) {
  const delta = winner === 'p1' ? 5 : winner ? -8 : 0;
  return Math.max(65, Math.min(150, Math.round(current * 100) + delta)) / 100;
}

/** The population lives for one solo run only; no genome data goes online. */
export function createDelhiSquad(seed: string, infantry = false) {
  const rng = createSeededRandom(seed);
  // A separate stream keeps this infantry-only trait out of Classic's
  // combat budget and leaves the original seeded crossover untouched.
  const ambushRng = createSeededRandom(seed + ':ambush');
  let genomes: DelhiGenome[] = createFounderEnemyGenomes(rng, roles);
  if (infantry) for (const g of genomes) g.ambush = founderAmbush(g.role);
  let generation = 1;
  let retries = 0;
  let squadPower = 1;
  let mutationPercent = 0;
  let lastEventId = 0;
  const results = DELHI_SQUAD.map(() => ({ hits: 0, shots: 0, survived: 0 }));
  // The report and the selection step must agree on the best performer.
  function score(index: number) {
    const { hits, shots, survived } = results[index];
    // A remote guard can survive the whole fight without ever encountering
    // the player. Prefer combatants, then use survival to break close ties.
    const engagement = shots ? 5 + Math.min(35, survived * 0.5) : Math.min(4, survived * 0.05);
    return hits * 100 + 30 * hits / Math.max(shots, 1) + engagement;
  }

  return {
    get genomes() { return genomes; },
    progress: () => ({ generation, retries, squadPower, mutationPercent }),
    leader() {
      const i = results.reduce((best, _, index) => score(index) > score(best) ? index : best, 0);
      return {name: DELHI_SQUAD[i].name, hits: results[i].hits, seconds: Math.round(results[i].survived)};
    },
    observe(state: OnlineSnapshot, dt: number) {
      // In duels each specialist takes a turn in seat p2. Credit the active
      // lineage, not the Sentinel that uses that seat in squad matches.
      const duel = state.duelRole;
      DELHI_SQUAD.forEach(({ id }, i) => {
        if (duel && roles[i] !== duel) return;
        const self = state.players.find(p => p.id === (duel ? 'p2' : id));
        if (self?.lives) results[i].survived += dt;
      });
      // Events are a rolling buffer; count each hit once even during catch-up.
      for (const event of state.events) {
        if (event.id <= lastEventId) continue;
        lastEventId = event.id;
        const index = duel ? (event.owner === 'p2' ? roles.indexOf(duel) : -1)
          : DELHI_SQUAD.findIndex(member => member.id === event.owner);
        if (index < 0) continue;
        if (event.kind === 'shot' && (event.weapon === 'cannon' || event.weapon === 'mortar'
          || event.weapon === 'rifle' || event.weapon === 'pistol' || event.weapon === 'knife')) {
          results[index].shots++;
        }
        if (event.kind === 'hurt' && event.player === 'p1') results[index].hits++;
      }
    },
    advance(winner: PlayerId | null, duel = false) {
      squadPower = nextSquadPower(squadPower, winner);
      if (winner === 'p1') {
        const scored = genomes.map((genome, i) => ({ genome, fitness: score(i) }));
        const next = evolveEnemyGenomes(scored, rng, ++generation, { roles });
        mutationPercent = next.mutationPercent;
        if (infantry) {
          const parents = new Map(genomes.map(g => [g.id, g.ambush!]));
          let mutations = 0;
          genomes = next.genomes.map(child => {
            const [own, donor] = child.parentIds.map(id => parents.get(id)!);
            // Learn quickly from a successful ambusher, but retain hard-won
            // skill when the donor was selected for a different specialty.
            const floor = child.role === 'marksman' ? 0.95 : 0;
            const mixed = Math.max(floor, own + (donor - own) * (donor > own ? 0.6 : 0.1));
            const delta = ambushRng.chance(next.configuredMutationRate)
              ? ambushRng.range(-ENEMY_MUTATION_STRENGTH, ENEMY_MUTATION_STRENGTH) : 0;
            const ambush = Math.min(1, Math.max(floor, mixed + delta));
            if (ambush !== mixed) mutations++;
            return { ...child, ambush };
          });
          const combatTraits = GENE_KEYS.length * genomes.length;
          const combatMutations = Math.round(next.mutationPercent * combatTraits / 100);
          mutationPercent = Math.round(100 * (combatMutations + mutations) / (combatTraits + genomes.length));
        } else genomes = next.genomes;
        retries = 0;
      } else {
        retries++;
      }
      // Preserve evidence from earlier duels until the generation is cleared.
      if (!duel || winner === 'p1') results.forEach(result => { result.hits = result.shots = result.survived = 0; });
      lastEventId = 0;
    },
  };
}
