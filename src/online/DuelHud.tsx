import { INFANTRY, isFirearm } from './infantry';
import type { CameraMode } from './OnlineCanvas';
import type { OnlinePlayer } from './protocol';

type StatusProps = { label: string; value?: number; health: boolean; rival?: boolean };

/** A solid bar represents health; five separate pips are lives or surviving squad members. */
export function PlayerStatus({ label, value, health, rival }: StatusProps) {
  return <div className={rival ? 'online-player-hud rival' : 'online-player-hud'}>
    <small>{label}</small>
    <strong>{value ?? '—'}{health ? <em> HP</em> : <span> / 5</span>}</strong>
    {health ? <div className="infantry-health" role="meter" aria-label={label + ' health'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? 0}>
      <i style={{ transform: `scaleX(${(value ?? 0) / 100})` }}/>
    </div> : <div className="online-life-pips">
      {Array.from({ length: 5 }, (_, index) => <i key={index} className={index < (value ?? 0) ? 'alive' : ''} />)}
    </div>}
  </div>;
}

export function InfantryLoadout({ player, camera }: { player: OnlinePlayer; camera: CameraMode }) {
  const { weapon, infantry: kit } = player;
  if (!kit || !isFirearm(weapon)) return null;
  const { capacity, reload } = INFANTRY[weapon];
  const ammo = kit[weapon];
  const reloading = kit.reload > 0;
  const low = !reloading && ammo <= capacity / 5;
  const reloadSeconds = (Math.ceil(kit.reload * 10) / 10).toFixed(1);
  return <aside className="online-loadout infantry-loadout" aria-label="Infantry loadout">
    <div className="infantry-weapon">
      <b>{weapon === 'rifle' ? 'AK-47' : 'P9'}</b>
      <strong className={low ? 'low' : undefined}>{ammo} <em>/ {capacity}</em></strong>
    </div>
    <div className="infantry-magazine">
      <i style={{ transform: `scaleX(${reloading ? 1 - kit.reload / reload : ammo / capacity})` }}/>
    </div>
    <small>{reloading ? `RELOADING · ${reloadSeconds}s` : low ? 'LOW AMMO · R RELOAD' : '1 AK-47 · 2 P9'}</small>
    <span>{camera === 'CHASE' ? 'THIRD' : 'FIRST'} PERSON{kit.crouch && ' · CROUCHED'}</span>
    <span>C SMOKE {player.smoke} · F FLASH {player.flash}</span>
  </aside>;
}
