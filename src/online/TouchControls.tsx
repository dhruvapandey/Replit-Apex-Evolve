import { useRef, type PointerEvent, type RefObject } from 'react';
import { Camera, ChevronDown, ChevronUp, CloudFog, Crosshair, LocateFixed, Pause, Repeat2, RotateCw, Scan, Sword, Zap } from 'lucide-react';
import { stickVector, TouchContacts, type TouchHandlers } from './touchInput';
import type { OnlinePlayer, OnlineWeapon } from './protocol';
import type { CameraMode } from './OnlineCanvas';
import { cycleWeapon, INFANTRY, isFirearm, isInfantryWeapon, usableWeapon } from './infantry';

type Props = {
  input: RefObject<TouchHandlers | null>;
  player: OnlinePlayer;
  weapon: OnlineWeapon;
  camera: CameraMode;
  city: boolean;
  solo: boolean;
};

export function TouchControls({ input, player, weapon, camera, city, solo }: Props) {
  const contacts = useRef(new TouchContacts());
  const stick = useRef({ x: 0, y: 0, radius: 1 });
  const drive = (target: HTMLElement, x: number, y: number) => {
    const { x: cx, y: cy, radius } = stick.current;
    const v = stickVector(x - cx, y - cy, radius);
    target.style.setProperty('--dx', v.knobX * radius + 'px');
    target.style.setProperty('--dy', v.knobY * radius + 'px');
    target.classList.toggle('sprinting', city && v.sprint);
    input.current?.drive(v.x, v.z, city && v.sprint);
  };

  const bind = (key: 'drive' | 'look' | 'fire') => {
    const end = (e: PointerEvent<HTMLElement>) => {
      if (!contacts.current.end(key, e.pointerId)) return;
      e.currentTarget.classList.remove('pressed');
      if (key === 'drive') drive(e.currentTarget, stick.current.x, stick.current.y);
      if (key === 'fire') input.current?.fire(false);
    };
    return {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button !== 0 || !contacts.current.start(key, e.pointerId, e.clientX, e.clientY)) return;
        e.preventDefault();
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        target.classList.add('pressed');
        if (key === 'drive') {
          const r = target.getBoundingClientRect();
          stick.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, radius: r.width * 0.37 };
          drive(target, e.clientX, e.clientY);
        } else if (key === 'fire') input.current?.fire(true);
        else input.current?.look(0, 0, e.clientX, e.clientY, false);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const delta = contacts.current.move(key, e.pointerId, e.clientX, e.clientY);
        if (!delta) return;
        if (key === 'drive') drive(e.currentTarget, e.clientX, e.clientY);
        else input.current?.look(delta.dx, delta.dy, e.clientX, e.clientY, key === 'fire');
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    };
  };

  const kit = player.infantry;
  const active = kit && isInfantryWeapon(weapon) ? usableWeapon(kit, weapon) : weapon;
  const gun = isFirearm(active) ? active : null;
  const knife = active === 'knife';
  const reserve = kit && gun ? kit[`${gun}Reserve`] : undefined;
  const canSwitch = !kit || !isInfantryWeapon(active) || cycleWeapon(kit, active) !== active;
  return <div className={kit ? 'touch-deck touch-foot' : 'touch-deck'} data-game-ui onContextMenu={e => e.preventDefault()}>
    <div className="touch-look" aria-hidden="true" {...bind('look')} />
    <div className="touch-drive" aria-label={kit ? 'Movement joystick' : 'Drive joystick'} role="group" {...bind('drive')}>
      <ChevronUp aria-hidden="true"/><i/>{city && <span>Sprint</span>}
    </div>
    <div className="touch-tools">
      {kit?.suppressed !== undefined && <button aria-label="AK suppressor" aria-pressed={kit.suppressed}
        onClick={() => input.current?.action('suppress')}><span>AK<br/>{kit.suppressed ? 'Quiet' : 'Loud'}</span></button>}
      <button aria-label="Recenter aim" onClick={() => input.current?.action('center')}><LocateFixed/></button>
      <button aria-label="Switch camera" onClick={() => input.current?.action('camera')}><Camera/><span>{camera === 'COCKPIT' ? 'POV' : camera === 'CHASE' ? 'Chase' : 'Top'}</span></button>
      <button aria-label={solo ? 'Pause game' : 'Release controls'} onClick={() => input.current?.action('pause')}><Pause/></button>
    </div>
    {kit && <div className="touch-stance">
      <button aria-label="Jump" onClick={() => input.current?.action('jump')}><ChevronUp/><span>Jump</span></button>
      <button aria-pressed={kit.crouch} onClick={() => input.current?.action('crouch')}><ChevronDown/><span>Crouch</span></button>
    </div>}
    <div className="touch-actions">
      <div className="touch-kit">
        {kit && <button aria-label="Aim down sights" aria-pressed={!knife && kit.ads} disabled={knife || kit.reload > 0}
          onClick={() => input.current?.action('ads')}><Scan/><span>ADS</span></button>}
        {kit && <button disabled={!gun || reserve === 0 || kit.reload > 0 || kit[gun] >= INFANTRY[gun].capacity}
          onClick={() => input.current?.action('reload')}><RotateCw/><span>Reload</span></button>}
        <button aria-label="Deploy smoke" disabled={!player.smoke} onClick={() => input.current?.action('smoke')}><CloudFog/><span>Smoke {player.smoke}</span></button>
        <button aria-label="Deploy flash" disabled={!player.flash} onClick={() => input.current?.action('flash')}><Zap/><span>Flash {player.flash}</span></button>
      </div>
      <div className="touch-attack">
        <button className="touch-fire" aria-label={knife ? 'Slash' : 'Fire'} {...bind('fire')}>
          {knife ? <Sword/> : <Crosshair/>}<span>{knife ? 'Slash' : 'Fire'}</span>
        </button>
        <button className="touch-weapon" aria-label={canSwitch ? 'Switch weapon' : 'Knife only · Out of ammo'}
          disabled={!canSwitch} onClick={() => input.current?.action('weapon')}>
          {canSwitch && <Repeat2/>}
          {kit ? <span className="touch-loadout">
            {active === 'bazooka' ? 'RPG ×' + kit.rockets : knife ? 'Knife' : gun === 'rifle' ? 'AK-47' : 'P9'}
            {gun && <b>{kit.reload > 0 ? 'Load ' + kit.reload.toFixed(1) + 's' : <>
              {kit[gun]}{reserve !== undefined && <em> / {reserve}</em>}
            </>}</b>}
            {!canSwitch && <b>Out of ammo</b>}
          </span> : weapon === 'cannon' ? 'Cannon' : player.mortarAmmo ? 'Mortar · ' + player.mortarAmmo : player.mortarReload.toFixed(1) + 's'}
        </button>
      </div>
    </div>
  </div>;
}
