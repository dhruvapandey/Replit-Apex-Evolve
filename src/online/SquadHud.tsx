import type { OnlineSnapshot } from './protocol';
import { nextSquadPower } from './delhiSquad';
import { AMBUSH_THRESHOLD } from './infantryTactics';
import { DELHI_SQUAD, specialist } from './squadRoles';

const powerLabel = (power = 1) => Math.round(100 * power) + '%';

export function SquadStatus({ snapshot }: { snapshot: OnlineSnapshot }) {
  const hunter = snapshot.squadHunter && specialist(snapshot.squadHunter);
  const alive = snapshot.players.filter(p => p.id !== 'p1' && p.lives > 0);
  return <div className="online-player-hud rival squad-status">
    <small style={{ color: hunter?.color }}>
      {hunter ? <><span>Hunting · </span>{hunter.name}</> : snapshot.infantry && alive.length ? 'Hunt guards' : 'Hostiles'}
    </small>
    <strong aria-label={alive.length + ' hostiles remaining'}>{alive.length}<span> / 5</span></strong>
    <div className="online-life-pips">
      {DELHI_SQUAD.map(({ id, color }) => <i key={id}
        style={{ backgroundColor: alive.some(p => p.id === id) ? color : undefined }}
        className={hunter?.id === id ? 'hunting' : undefined}/>)}
    </div>
  </div>;
}

export function SquadRoster({ snapshot }: { snapshot: OnlineSnapshot }) {
  const skills = {
    marksman: snapshot.infantry ? 'Ambush' : 'Precision',
    sprinter: 'Speed',
    navigator: 'Flanking',
    dodger: 'Evasion',
    artillery: snapshot.infantry ? 'Flash & smoke' : 'Mortar',
  };
  return <aside className="squad-roster" aria-label="Enemy specialists">
    <div className="squad-intel">
      <span>Gen {snapshot.generation}</span>
      <span>AI power {powerLabel(snapshot.squadPower)}</span>
      <span>{snapshot.generation === 1 ? 'Founders' : snapshot.mutationPercent + '% mutated'}</span>
    </div>
    {DELHI_SQUAD.map(({ id, name, role, color }) => {
      const alive = snapshot.players.some(p => p.id === id && p.lives > 0);
      const hunting = snapshot.squadHunter === id;
      return <div key={id} className={'squad-member' + (alive ? '' : ' out')}>
        <b style={{ color }}>{name}</b>
        <span>{skills[role]}{snapshot.infantry && role !== 'marksman' && (snapshot.ambushSkills?.[id] ?? 0) >= AMBUSH_THRESHOLD
          ? ' + ambush' : ''}</span>
        <small>{!alive ? 'Out' : hunting ? 'Hunting' : 'Guarding'}</small>
      </div>;
    })}
  </aside>;
}

export function SquadDebrief({ snapshot }: { snapshot: OnlineSnapshot }) {
  const power = snapshot.squadPower ?? 1;
  const next = nextSquadPower(power, snapshot.winner);
  const won = snapshot.winner === 'p1';
  if (snapshot.duelRole) return <p className="squad-debrief">
    Next rival: {snapshot.nextRival}. {won ? 'The specialists evolve for the next generation.'
      : !snapshot.winner ? 'Replay this generation at the same difficulty.'
      : next < power ? 'Retry this generation at reduced difficulty.'
      : 'Retry this generation at minimum AI power.'}
    <strong>AI power · {powerLabel(power)}{next !== power && ' → ' + powerLabel(next)}</strong>
  </p>;
  return <p className="squad-debrief">
    {won ? 'The next squad inherits traits from the top three specialists and mutates.'
      : !snapshot.winner ? 'Draw. Replay this generation at the same difficulty.'
      : next < power ? 'Retry this generation against the same squad with slower reactions and less accurate fire.'
      : 'Retry this generation at minimum AI power. The squad keeps its current traits.'}
    <strong>AI power · {powerLabel(power)}{next !== power && ' → ' + powerLabel(next)}</strong>
  </p>;
}
