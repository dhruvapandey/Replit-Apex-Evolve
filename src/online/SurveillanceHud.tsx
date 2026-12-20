import { Drone, EyeOff, ShieldCheck, Siren } from 'lucide-react';
import type { OnlineSnapshot, SurveillanceDrone } from './protocol';
import { LOCK_SECONDS, LOST_SECONDS, underHideoutRoof } from './surveillance';

function warning(snapshot: OnlineSnapshot) {
  const { time, players: [self], lastDroneDownAt, drones = [], escapedAt, searchUntil } = snapshot;
  let scanning: SurveillanceDrone | undefined;
  let lastSeen = -Infinity;
  // Two beams may overlap. Show the most imminent lock, never the sum.
  for (const d of drones) {
    if (d.lock > (scanning?.lock ?? 0)) scanning = d;
    if (d.contact) lastSeen = Math.max(lastSeen, d.contact.time);
  }
  if (scanning) return {
    level: scanning.tracking ? 'tracked' : 'scanning',
    text: scanning.tracking ? 'Detected · Break sight' : 'Scanning · Move',
    progress: scanning.lock / LOCK_SECONDS,
  };
  if (lastDroneDownAt !== undefined && time - lastDroneDownAt < 3) {
    return { level: 'clear', text: drones.length ? 'Drone down' : 'Airspace clear' };
  }
  if (escapedAt !== undefined && time - escapedAt < 4) return { level: 'clear', text: 'Escaped · +500 · +1 smoke' };
  const sheltered = drones.length > 0 && self && underHideoutRoof(snapshot, self);
  const lost = LOST_SECONDS - (time - lastSeen);
  if (lost > 0) return { level: 'lost', text: sheltered ? 'Under cover · Lost contact' : 'Lost contact', seconds: lost };
  if (sheltered) return { level: 'sheltered', text: 'Roof · Hidden from drones' };
  if (searchUntil && searchUntil > time && drones.length) {
    return { level: 'search', text: 'Drone search', seconds: searchUntil - time };
  }
}

export function SurveillanceHud({ snapshot }: { snapshot: OnlineSnapshot }) {
  const { alarm } = snapshot;
  const status = warning(snapshot);
  if (!status && !alarm) return null;
  const Icon = status?.level === 'sheltered' ? ShieldCheck
    : status?.level === 'clear' || status?.level === 'lost' ? EyeOff : Drone;
  return <div className={'surveillance ' + (status?.level ?? 'alert')}>
    {!!alarm && <span className="city-alarm"><Siren size={15}/>Alarm {Math.ceil(alarm)}s</span>}
    {status && <span className="drone-status">
      <Icon size={17}/><b>{status.text}</b>
      {status.seconds !== undefined && <time>{Math.max(1, Math.ceil(status.seconds - 1e-7))}s</time>}
    </span>}
    {status?.progress !== undefined && <div className="lock-meter" role="meter" aria-label="Drone detection"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(status.progress * 100)}>
      <i style={{ transform: 'scaleX(' + status.progress + ')' }}/>
    </div>}
  </div>;
}
