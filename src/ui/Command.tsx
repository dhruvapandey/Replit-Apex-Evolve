import { useEffect, useState } from 'react';
import { Bot, ChevronsRight, CornerDownLeft, Layers, MapPin, Settings, Users, Volume2, VolumeX, X } from 'lucide-react';
import { CityMap } from '../online/CityMap';
import { AnalyticsConsent } from './AnalyticsConsent';
import { SupportDevelopment } from './SupportDevelopment';
import type { Preferences } from './preferences';
import '@fontsource/anton/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './command.css';
import './touch-menu.css';

const tankControls = [
  ['W A S D', 'Move'], ['Shift', 'Hold to sprint'], ['Mouse', 'Look & aim'], ['Left click', 'Fire / hold for burst'],
  ['Q', 'Cannon / mortar'], ['C', 'Smoke'], ['F', 'Flash'],
  ['V', 'Cockpit / full tank'], ['R', 'Recenter aim'],
  ['M', 'Tactical map & waypoint'], ['Esc', 'Release mouse / menu'],
];
const infantryControls = [
  ['W A S D', 'Move'], ['Shift', 'Hold to sprint'], ['X', 'Hold to crouch'], ['Space', 'Jump'],
  ['Mouse', 'Look'], ['Right click / E', 'Hold to aim down sights'], ['Left click', 'Fire / slash'],
  ['1 / 2 / 3', 'AK-47 / P9 pistol / knife'], ['Q', 'Cycle available weapons'], ['R', 'Reload from spare ammo'],
  ['C / F', 'Smoke / flash'], ['V', 'First / third person'],
  ['M', 'Tactical map & waypoint'], ['Esc', 'Release mouse / menu'],
];
const tankTouchControls = [
  ['Left stick', 'Drive. Push to edge to sprint.'],
  ['Swipe', 'Drag anywhere to aim.'],
  ['Fire', 'Hold to fire. Drag to aim.'],
  ['Weapon', 'Switch cannon / mortar.'],
  ['Smoke / Flash', 'Tap to deploy.'],
  ['Camera', 'Switch cockpit / full tank.'],
  ['Recenter', 'Reset your aim.'],
  ['Radar', 'Tap the map to set a waypoint.'],
  ['Pause', 'Online duels stay live.'],
];
const infantryTouchControls = [
  ['Left stick', 'Move. Push to edge to sprint.'],
  ['Swipe', 'Drag anywhere to look.'],
  ['ADS', 'Toggle aim down sights.'],
  ['Fire / Slash', 'Hold to attack. Drag to aim.'],
  ['Weapon', 'Cycle AK-47, P9 and knife.'],
  ['Reload', 'Use spare rounds.'],
  ['Crouch', 'Toggle crouch.'],
  ['Jump', 'Tap to jump.'],
  ['Smoke / Flash', 'Tap to deploy.'],
  ['Camera', 'First / third person.'],
  ['Recenter', 'Reset your aim.'],
  ['Radar', 'Tap the map to set a waypoint.'],
  ['Pause', 'Online duels stay live.'],
];
type Mode = 'solo' | 'squad' | 'online';
const tankBrief = {
  solo: 'One rival, four drones. Expect a tank behind cover and a dedicated escort watching its flanks. Five hits decide the duel.',
  squad: 'Eight tanks, four patrol drones. One sighting sounds the alarm. Each win adds a tank and a fast roaming drone, and upgrades your tank.',
  online: 'Invite a friend to a private Delhi duel. You each have five lives. Radar updates every four seconds.',
};
const infantryBrief = {
  solo: 'One rival, four drones. Search the marked area for your rival’s hideout. Watch for the escort drone guarding the approach.',
  squad: 'Eight rivals, four drones. Stay in the shadows, away from skylights. Each win upgrades your kit and adds a rival and a fast roaming drone.',
  online: 'Invite a friend to a Delhi shootout. You each get 100 HP, an AK-47, a P9 and a knife. Radar scans every four seconds.',
};
type Props = {
  touch: boolean;
  infantry: boolean;
  setInfantry: (enabled: boolean) => void;
  settings: Preferences;
  change: (prefs: Preferences) => void;
  enter: (mode: 'classic' | Mode) => void;
};

export function Command({ settings, change, enter, touch, infantry, setInfantry }: Props) {
  const [mode, choose] = useState<Mode>('squad');
  const [panel, open] = useState<'controls' | 'map' | 'settings' | null>(null);
  const controls = infantry ? infantryControls : tankControls;
  const touchControls = infantry ? infantryTouchControls : tankTouchControls;
  const toggleSound = () => change({ ...settings, muted: !settings.muted });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.support-backdrop')) return;
      if (e.code === 'Escape') open(null);
      if (e.code === 'KeyM') open(panel === 'map' ? null : 'map');
      if (e.code === 'Enter' && !panel && e.target === document.body) enter(mode);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mode, panel, enter]);

  return <main className={touch ? 'command touch-menu' : 'command'} data-game-ui data-unit={infantry ? 'infantry' : 'tank'}>
    <div className="embers" aria-hidden="true">{Array.from({length: 19}, (_, i) =>
      <i key={i} style={{left: (i * 31 % 100) + '%', animationDelay: -i * 1.23 + 's', animationDuration: 6 + i % 6 + 's'}} />)}</div>
    <header className="command-bar">
      <div className="apex-mark">
        <svg viewBox="0 0 51 42" aria-hidden="true"><path fill="currentColor" d="M0 40 23 2h6l22 38H38L26 18 13 40zm18 0 8-14 7 14z"/></svg>
        APEX <span>EVOLVE</span>
      </div>
      <nav aria-label="Main menu">
        {!touch && <button aria-current={!panel ? 'page' : undefined} onClick={() => open(null)}>Play</button>}
        <button aria-label="Tactical map" onClick={() => open('map')}>{touch ? 'Map' : 'Tactical map'}</button>
        <button onClick={() => open('controls')}>Controls</button>
        {!touch && <button onClick={() => enter('classic')}>Classic arenas</button>}
      </nav>
      <div className="tools">
        <button aria-label={settings.muted ? 'Enable sound' : 'Mute sound'} onClick={toggleSound}>
          {settings.muted ? <VolumeX/> : <Volume2/>}
        </button>
        <button aria-label="Settings" onClick={() => open('settings')}><Settings/></button>
      </div>
    </header>
    <section className="delhi-briefing">
      <div className="operation">Operation</div>
      <h1>DELHI</h1>
      <div className="choose-unit" role="group" aria-label="Combat unit">
        <button aria-pressed={!infantry} onClick={() => setInfantry(false)}>
          <svg viewBox="0 0 40 24" aria-hidden="true">
            <path fill="currentColor" d="M2 13 5 9h21l7 4v1H2zM8 7l2-5h10l3 2h15v2H23v1z"/>
            <path stroke="currentColor" fill="none" strokeWidth="2.4" d="M5 15.5h24a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6Z"/>
          </svg>
          Tanks
        </button>
        <button aria-pressed={infantry} onClick={() => setInfantry(true)}>
          <svg viewBox="0 0 40 24" aria-hidden="true">
            <path fill="currentColor" d="M1 9h10l2-3h4v1h11V5h2v2h4V4h2v4h3v2H29v2h-7q.4 4 4 7l-4 2q-4-4-4-9h-3l-2 6h-3l1-6H8l-7 4z"/>
          </svg>
          Infantry
        </button>
      </div>
      <p aria-live="polite">{(infantry ? infantryBrief : tankBrief)[mode]}</p>
      <div className="choose-mode" role="group" aria-label="Duel mode">
        <button aria-pressed={mode === 'solo'} onClick={() => choose('solo')}><Bot/>AI duel</button>
        <button aria-pressed={mode === 'squad'} onClick={() => choose('squad')}><Layers/>Evolve 1v8</button>
        <button aria-pressed={mode === 'online'} onClick={() => choose('online')}><Users/>Online 1v1</button>
      </div>
      <button className="deploy" onClick={() => enter(mode)}><ChevronsRight/>{mode === 'online' ? 'Enter lobby' : 'Deploy'}{!touch && <kbd>Enter <CornerDownLeft/></kbd>}</button>
    </section>
    <footer className="command-foot">
      <MapPin size={16}/><strong>New Delhi, India</strong><i/>28°36′N &nbsp; 77°14′E
      <SupportDevelopment/>
    </footer>
    <AnalyticsConsent/>
    {panel && <div className="field-overlay" onClick={() => open(null)}>
      <section role="dialog" aria-modal="true" aria-label={panel} className="field-sheet" onClick={e => e.stopPropagation()}>
        <button className="field-close" autoFocus aria-label="Close" onClick={() => open(null)}><X/></button>
        <div className="operation">Operation Delhi</div>
        <h2>{panel === 'map' ? 'Tactical map' : panel === 'settings' ? 'Settings' : infantry ? 'Infantry controls' : 'Tank controls'}</h2>
        {panel === 'map' ? <>
          <CityMap expanded previewInfantry={infantry} previewSquad={mode === 'squad'} previewDuel={mode === 'solo'}/>
          <p>{mode !== 'online' ? 'Starting positions are randomized. Cones show enemy sight. ' : 'Three bridges connect the riverbanks. '}
            {infantry && mode !== 'online' && <span className="city-cover">Teal brackets mark hideouts. The open side faces the entrance. </span>}
            {mode === 'solo' && 'White brackets mark the escort. Any sighting sounds the alarm. '}
            {mode === 'solo' && infantry && 'A dashed circle marks your rival’s last known area. '}
            {mode === 'squad' && 'Any sighting sounds the alarm. Violet drones roam between sectors. White rings mark hunters. '}
            {touch ? 'Tap the radar' : 'Press M'} during play to plot a route.</p>
        </> : panel === 'controls' ? <div className="key-list">
          {(touch ? touchControls : controls).map(([keys, hint]) => <div key={keys}><kbd>{keys}</kbd>
            {infantry && mode !== 'online' && keys === (touch ? 'Jump' : 'Space') ? 'Jump / vault cars' : hint}
          </div>)}
          {infantry && mode !== 'online' && <>
            <div><kbd>{touch ? 'Weapon' : '4'}</kbd>Bazooka · destroy a hideout</div>
            <div><kbd>{touch ? 'AK' : 'B'}</kbd>Toggle suppressor</div>
            {mode === 'squad' && <div><kbd>{touch ? 'Carry' : 'G'}</kbd>Carry / drop a nearby body</div>}
          </>}
        </div> : <div className="key-list">
          <label>Game audio<button onClick={toggleSound}>{settings.muted ? 'OFF' : 'ON'}</button></label>
          <label>{touch ? 'Aim' : 'Mouse'} sensitivity · {Math.round(settings.sensitivity * 100)}%
            <input type="range" min="0.25" max="2" step="0.05" value={settings.sensitivity} onChange={e => change({...settings, sensitivity: Number(e.target.value)})}/>
          </label>
          <label>Render quality<select value={settings.scale} onChange={e => change({...settings, scale:Number(e.target.value)})}>
            <option value={0.75}>Performance</option><option value={1}>Balanced</option><option value={1.5}>High</option>
          </select></label>
        </div>}
      </section>
    </div>}
  </main>;
}
