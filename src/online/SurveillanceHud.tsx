import { Drone, Eye, EyeOff, ShieldCheck, ShieldOff, Siren } from 'lucide-react';
import type { OnlineSnapshot } from './protocol';
import { LOST_SECONDS, underHideoutRoof, underSkylight } from './surveillance';

function warning(snapshot: OnlineSnapshot) {
  const { time, players: [self], lastDroneDownAt, drones = [], escapedAt, searchUntil } = snapshot;
  let lastSeen = -Infinity;
  for (const d of drones) {
    if (d.tracking) return { level: 'tracked', text: 'Detected · Break sight' };
    if (d.contact) lastSeen = Math.max(lastSeen, d.contact.time);
  }
  // A roof can hide you from the air, not a patrol looking through the door.
  if (snapshot.guardSight) return { level: 'spotted', text: snapshot.duelRole ? 'Rival spotted you' : 'Patrol spotted you' };
  if (snapshot.escortDownAt !== undefined && time - snapshot.escortDownAt < 3) {
    return { level: 'search', text: 'Escort down · Rival alerted' };
  }
  if (drones.length && self && underSkylight(snapshot, self)) {
    return { level: 'exposed', text: 'Skylight · Exposed' };
  }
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
    : status?.level === 'spotted' ? Eye
    : status?.level === 'exposed' ? ShieldOff
    : status?.level === 'clear' || status?.level === 'lost' ? EyeOff : Drone;
  return <div className={'surveillance ' + (status?.level ?? 'alert')}>
    {!!alarm && <span className="city-alarm"><Siren size={15}/>Alarm {Math.ceil(alarm)}s</span>}
    {status && <span className="drone-status">
      <Icon size={17}/><b>{status.text}</b>
      {status.seconds !== undefined && <time>{Math.max(1, Math.ceil(status.seconds - 1e-7))}s</time>}
    </span>}
  </div>;
}
