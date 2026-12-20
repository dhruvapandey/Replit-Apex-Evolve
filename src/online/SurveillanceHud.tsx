import { Drone, EyeOff, Siren } from 'lucide-react';
import type { OnlineSnapshot } from './protocol';
import { LOCK_SECONDS } from './surveillance';

export function SurveillanceHud({ snapshot }: { snapshot: OnlineSnapshot }) {
  const { alarm, drone, droneCooldown, escapedAt, time } = snapshot;
  const escaped = escapedAt !== undefined && time - escapedAt < 4;
  const down = (droneCooldown ?? 0) > 56;
  if (!drone && !alarm && !escaped && !down) return null;
  const level = !drone ? 'clear' : drone.tracking ? 'tracked' : drone.lock ? 'scanning'
    : drone.contact ? 'lost' : 'search';
  const status = !drone ? escaped && !down ? 'Escaped detection' : droneCooldown ? 'Drone down' : 'Search ended'
    : drone.tracking ? 'Detected · Break sight' : drone.lock ? 'Scanning · Move'
    : drone.contact ? 'Lost contact' : 'Drone searching';
  return <div className={'surveillance ' + level}>
    {!!alarm && <span className="city-alarm"><Siren size={15}/>Alarm {Math.ceil(alarm)}s</span>}
    <span className="drone-status">
      {level === 'clear' || level === 'lost' ? <EyeOff size={17}/> : <Drone size={18}/>}
      <b>{status}</b>
      {drone ? <time>{Math.ceil(drone.life - 1e-7)}s</time>
        : escaped && !down ? <span>+500 · +1 smoke</span> : droneCooldown ? <time>{Math.ceil(droneCooldown)}s</time> : null}
    </span>
    {drone && <div className="lock-meter" role="meter" aria-label="Drone detection"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(drone.lock / LOCK_SECONDS * 100)}>
      <i style={{ transform: 'scaleX(' + drone.lock / LOCK_SECONDS + ')' }}/>
    </div>}
  </div>;
}
