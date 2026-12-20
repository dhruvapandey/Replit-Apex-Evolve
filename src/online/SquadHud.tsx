import type { OnlineSnapshot } from './protocol';
import { nextSquadPower } from './delhiSquad';
import { AMBUSH_THRESHOLD } from './infantryTactics';
import { specialist } from './squadRoles';

const roster = (state: OnlineSnapshot) => state.players.slice(1).map(p => specialist(p.id)!);

const powerLabel = (power = 1) => Math.round(100 * power) + '%';

export function SquadStatus({ snapshot }: { snapshot: OnlineSnapshot }) {
  const hunter = snapshot.squadHunter && specialist(snapshot.squadHunter);
  const alive = snapshot.players.filter(p => p.id !== 'p1' && p.lives > 0);
  return <div className="online-player-hud rival squad-status">
    <small style={{ color: hunter?.color }}>
      {(snapshot.hunters?.length ?? 0) > 1 ? snapshot.hunters!.length + ' hunting'
        : hunter ? <><span>Hunting · </span>{hunter.name}</> : snapshot.operation ? 'On patrol' : 'Hostiles'}
    </small>
    <strong aria-label={alive.length + ' hostiles remaining'}>{alive.length}<span> / {snapshot.players.length - 1}</span></strong>
    <div className="online-life-pips">
      {roster(snapshot).map(({ id, color }) => <i key={id}
        style={{ backgroundColor: alive.some(p => p.id === id) ? color : undefined }}
        className={snapshot.hunters?.includes(id) || hunter?.id === id ? 'hunting' : undefined}/>)}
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
    {roster(snapshot).map(({ id, name, role, color }) => {
      const alive = snapshot.players.some(p => p.id === id && p.lives > 0);
      const hunting = snapshot.hunters?.includes(id) || snapshot.squadHunter === id;
      const skill = name.startsWith('Ranger') ? 'Overwatch' : name.startsWith('Marshal') ? 'Intercept'
        : name.startsWith('Spectre') ? 'Concealment' : skills[role];
      return <div key={id} className={'squad-member' + (alive ? '' : ' out')}>
        <b style={{ color }}>{name}</b>
        <span>{skill}{snapshot.infantry && skill === skills[role] && role !== 'marksman' && (snapshot.ambushSkills?.[id] ?? 0) >= AMBUSH_THRESHOLD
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
    {won ? `Next: 1v${snapshot.players.length}. +5% player power, +1 smoke and +1 flash.${snapshot.infantry && (snapshot.generation ?? 1) % 2 === 0 ? ' +1 rocket.' : ''}`
      : !snapshot.winner ? 'Draw. Replay this generation at the same difficulty.'
      : next < power ? 'Retry this generation against the same squad with slower reactions and less accurate fire.'
      : 'Retry this generation at minimum AI power. The squad keeps its current traits.'}
    <strong>AI power · {powerLabel(power)}{next !== power && ' → ' + powerLabel(next)}</strong>
    {!!snapshot.stealthBonus && <strong>Stealth bonus · +{snapshot.stealthBonus}</strong>}
  </p>;
}
