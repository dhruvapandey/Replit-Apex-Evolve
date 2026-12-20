import { hasKnife, INFANTRY, isInfantryWeapon, usableWeapon } from './infantry';
import type { CameraMode } from './OnlineCanvas';
import type { Firearm, InfantryState, OnlinePlayer } from './protocol';

type StatusProps = { label: string; value?: number; health: boolean; rival?: boolean; max?: number };

/** A solid bar represents health; five separate pips are lives or surviving squad members. */
export function PlayerStatus({ label, value, health, rival, max = health ? 100 : 5 }: StatusProps) {
  return <div className={rival ? 'online-player-hud rival' : 'online-player-hud'}>
    <small>{label}</small>
    <strong>{value ?? '—'}{health ? <em> HP</em> : <span> / {max}</span>}</strong>
    {health ? <div className="infantry-health" role="meter" aria-label={label + ' health'}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? 0}>
      <i style={{ transform: `scaleX(${(value ?? 0) / max})` }}/>
    </div> : <div className="online-life-pips">
      {Array.from({ length: max }, (_, index) => <i key={index} className={index < (value ?? 0) ? 'alive' : ''} />)}
    </div>}
  </div>;
}

function Magazine({ kit, weapon }: { kit: InfantryState; weapon: Firearm }) {
  const { capacity, reload } = INFANTRY[weapon];
  const ammo = kit[weapon];
  const reserve = kit[`${weapon}Reserve`];
  const reloading = kit.reload > 0;
  const low = !reloading && ammo <= capacity / 5;
  const reloadSeconds = (Math.ceil(kit.reload * 10) / 10).toFixed(1);
  return <>
    <div className="infantry-weapon">
      <b>{weapon === 'rifle' ? 'AK-47' : 'P9'}</b>
      <strong className={low ? 'low' : undefined}>
        {ammo} <em>/ {reserve ?? capacity}{reserve !== undefined && ' SPARE'}</em>
      </strong>
    </div>
    <div className="infantry-magazine">
      <i style={{ transform: `scaleX(${reloading ? 1 - kit.reload / reload : ammo / capacity})` }}/>
    </div>
    {(reloading || reserve === 0 || low) && <small>
      {reloading ? `RELOADING · ${reloadSeconds}s` : reserve === 0 ? 'LAST MAGAZINE' : 'LOW AMMO · R RELOAD'}
    </small>}
  </>;
}

export function InfantryLoadout({ player, camera }: { player: OnlinePlayer; camera: CameraMode }) {
  const kit = player.infantry;
  if (!kit || !isInfantryWeapon(player.weapon)) return null;
  const weapon = usableWeapon(kit, player.weapon);
  const rifle = usableWeapon(kit, 'rifle') === 'rifle';
  const pistol = usableWeapon(kit, 'pistol') === 'pistol';
  return <aside className="online-loadout infantry-loadout" aria-label="Infantry loadout">
    {weapon === 'bazooka' ? <>
      <div className="infantry-weapon"><b>BAZOOKA</b><strong>{kit.rockets}</strong></div>
      <small>HIT A HIDEOUT TO DEMOLISH IT</small>
    </> : weapon === 'knife' ? <>
      <div className="infantry-weapon"><b>KNIFE</b><em>MELEE · {INFANTRY.knife.range} M</em></div>
      {!rifle && !pistol && <small>OUT OF AMMO</small>}
    </> : <Magazine kit={kit} weapon={weapon} />}
    <div className="infantry-slots">
      <span aria-current={weapon === 'rifle'} className={!rifle ? 'spent' : undefined}>1 AK-47</span>
      <span aria-current={weapon === 'pistol'} className={!pistol ? 'spent' : undefined}>2 P9</span>
      {hasKnife(kit) && <span aria-current={weapon === 'knife'}>3 KNIFE</span>}
      {kit.rockets !== undefined && <span aria-current={weapon === 'bazooka'} className={!kit.rockets ? 'spent' : undefined}>4 RPG ×{kit.rockets}</span>}
    </div>
    {weapon === 'rifle' && kit.suppressed !== undefined && <span>B · SUPPRESSOR {kit.suppressed ? 'ON' : 'OFF'}</span>}
    <span>{camera === 'CHASE' ? 'THIRD' : 'FIRST'} PERSON{kit.crouch && ' · CROUCHED'}</span>
    <span>C SMOKE {player.smoke} · F FLASH {player.flash}</span>
  </aside>;
}
