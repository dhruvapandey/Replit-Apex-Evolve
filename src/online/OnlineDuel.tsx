import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MissionBriefing } from './MissionBriefing';
import { duelStyle } from './eliteDuel';
import { briefingSequence, type BriefingFrame } from './briefing';
import { ARENA_CONFIGS, type ArenaId } from '../game/arenas';
import { AnalyticsConsent } from '../ui/AnalyticsConsent';
import { SupportDevelopment } from '../ui/SupportDevelopment';
import { crazyGamesGameplayStart, crazyGamesGameplayStop } from '../crazyGames';
import { trackEvent } from '../analytics';
import { DEFAULT_CAMERA, OnlineCanvas, type CameraMode } from './OnlineCanvas';
import {
  OnlineClient,
  initialOnlineConnection,
  multiplayerServerUrl,
  onlineInviteUrl,
  roomCodeFromUrl,
} from './client';
import { normalizeRoomCode, type OnlineInput, type OnlineWeapon } from './protocol';
import { InfantryLoadout, PlayerStatus } from './DuelHud';
import { incomingFlashSeconds } from './infantryGrenade';
import { SquadDebrief, SquadRoster, SquadStatus } from './SquadHud';
import { startSolo } from './solo';
import type { Preferences } from '../ui/preferences';
import type { XzPoint } from '../game/physics';
import { CityMap } from './CityMap';
import { GuestInviteTimer, InviteTimer } from './InviteTimer';
import { X } from 'lucide-react';
import './online.css';
import './duel.css';
import './mobileLobby.css';
import './touch.css';

type Props = {
  touch: boolean;
  solo: boolean;
  squad?: boolean;
  infantry: boolean;
  settings: Preferences;
  initialArena: ArenaId;
  onExit: () => void;
};

function storedName() {
  try { return sessionStorage.getItem('apex-evolve:online-name') ?? ''; } catch { return ''; }
}

function RoomInvite({ code, expiresAt, infantry }: { code: string; expiresAt?: number; infantry: boolean }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (expiresAt === undefined) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copyInvite = async () => {
    if (expiresAt !== undefined && Date.now() >= expiresAt) return;
    try {
      await navigator.clipboard.writeText(onlineInviteUrl(code, window.location.href, infantry));
      setCopied(true);
      setCopyError(false);
    } catch { setCopyError(true); }
  };
  return <>
    <div className="online-code">
      <small>ROOM CODE</small>
      <b>{code}</b>
      {expiresAt !== undefined && <InviteTimer expiresAt={expiresAt} />}
      <button disabled={expired} onClick={() => void copyInvite()}>{copied ? 'COPIED ✓' : 'COPY INVITE LINK'}</button>
    </div>
    {copyError && !expired && <input aria-label="Invite link" readOnly value={onlineInviteUrl(code, window.location.href, infantry)} onFocus={event => event.target.select()} />}
  </>;
}

export function OnlineDuel({ initialArena, onExit, solo, squad = false, settings, touch, infantry: selectedInfantry }: Props) {
  const [connection, setConnection] = useState(initialOnlineConnection);
  const [name, setName] = useState(storedName);
  const [code, setCode] = useState(roomCodeFromUrl);
  const [arena, setArena] = useState<ArenaId>(selectedInfantry ? 'delhi' : initialArena);
  const [camera, setCamera] = useState<CameraMode>(DEFAULT_CAMERA);
  const [weapon, setWeapon] = useState<OnlineWeapon>('cannon');
  const [mapOpen, setMap] = useState(false);
  const [waypoint, setWaypoint] = useState<XzPoint>();
  const [briefing, setBriefing] = useState<BriefingFrame | null>(solo
    ? { shot: briefingSequence(squad)[0], paused: false } : null);
  const [captured, setCaptured] = useState(false);
  const local = useRef<ReturnType<typeof startSolo> | null>(null);
  const controls = useRef<{capture: () => void; release: () => void} | null>(null);
  const client = useRef<OnlineClient | null>(null);
  const server = multiplayerServerUrl();
  const { snapshot, playerId, status } = connection;
  // A guest can join any room by code, regardless of their selection on the menu.
  const infantry = snapshot ? !!snapshot.infantry : selectedInfantry;
  const self = snapshot?.players.find(player => player.id === playerId);
  const opponent = snapshot?.players.find(player => player.id !== playerId);
  const style = snapshot?.duelRole && opponent ? duelStyle(opponent.name) : undefined;
  const rivalLives = squad ? snapshot?.players.filter(p => p.id !== playerId && p.lives > 0).length : opponent?.lives;
  const mode = squad ? 'delhi_evolve' : solo ? 'delhi_ai' : 'online';
  const combatUnit = infantry ? 'infantry' : 'tank';
  const roundTracked = useRef('');
  const resultTracked = useRef('');
  const playing = status === 'connected' && snapshot?.phase === 'playing';
  const incoming = playing && solo && !mapOpen && self
    ? incomingFlashSeconds(snapshot.projectiles, self) : undefined;
  const mortarIncoming = solo && !mapOpen && snapshot?.projectiles.some(p => p.kind === 'mortar' && p.owner !== playerId);
  const busy = status === 'connecting' || status === 'reconnecting';
  const inRoom = snapshot !== null && playerId !== null;

  useEffect(() => {
    if (solo) {
      const game = startSolo(setConnection, squad, selectedInfantry);
      local.current = game;
      return () => { game.leave(); local.current = null; crazyGamesGameplayStop(); };
    }
    if (!server) return;
    const instance = new OnlineClient(server, setConnection);
    client.current = instance;
    return () => {
      instance.leave();
      client.current = null;
      crazyGamesGameplayStop();
    };
  }, [server, solo, squad, selectedInfantry]);

  useEffect(() => {
    if (!solo && status === 'error' && !snapshot && !connection.code) {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        url.searchParams.delete('infantry');
        window.history.replaceState(null, '', url.href);
        setCode('');
      }
    }
  }, [solo, status, snapshot, connection.code]);

  const roomCode = snapshot?.code;
  useEffect(() => {
    if (solo || !roomCode || !playerId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    if (infantry) url.searchParams.set('infantry', '1');
    else url.searchParams.delete('infantry');
    if (url.href !== window.location.href) window.history.replaceState(null, '', url.href);
  }, [roomCode, playerId, solo, infantry]);

  useEffect(() => {
    if (!snapshot || !playerId) return;
    if (snapshot.phase === 'playing' && (!solo || captured) && roundTracked.current !== `${snapshot.code}:${snapshot.round}`) {
      roundTracked.current = `${snapshot.code}:${snapshot.round}`;
      trackEvent('online_match_start', { game_mode: mode, combat_unit: combatUnit, arena_id: snapshot.arenaId, round: snapshot.round });
    }
    if (snapshot.phase === 'finished' && resultTracked.current !== `${snapshot.code}:${snapshot.round}`) {
      resultTracked.current = `${snapshot.code}:${snapshot.round}`;
      trackEvent('online_match_end', { game_mode: mode, combat_unit: combatUnit, round: snapshot.round, won: snapshot.winner === playerId });
    }
  }, [playerId, snapshot, solo, captured, mode, combatUnit]);

  const showMap = useCallback(() => { controls.current?.release(); setMap(true); }, []);
  const closeMap = useCallback(() => { setMap(false); controls.current?.capture(); }, []);
  const rematch = useCallback(() => {
    setWaypoint(undefined);
    if (solo) local.current?.rematch(); else client.current?.rematch();
  }, [solo]);
  const city = snapshot?.arenaId === 'delhi';
  useEffect(() => {
    if (briefing) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('.support-backdrop')) return;
      if (city && playing && (e.code === 'KeyM' || (mapOpen && e.code === 'Escape'))) {
        e.preventDefault();
        if (mapOpen) closeMap(); else showMap();
      } else if (snapshot?.phase === 'finished' && e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        rematch();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [briefing, mapOpen, playing, city, snapshot?.phase, showMap, closeMap, rematch]);
  useEffect(() => { if (!playing) setMap(false); }, [playing]);
  const captureChanged = useCallback((active: boolean) => {
    setCaptured(active);
    local.current?.setActive(active);
  }, []);

  useEffect(() => {
    if (playing && snapshot && (!solo || captured)) {
      crazyGamesGameplayStart({ mode: solo ? 'duel' : 'online', arena: snapshot.arenaId, round: snapshot.round });
    } else crazyGamesGameplayStop();
    // The phase transition, rather than every network update, controls platform state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, captured, solo]);

  const onInput = useCallback((input: OnlineInput) => {
    if (solo) local.current?.setInput(input); else client.current?.setInput(input);
  }, [solo]);
  const leave = () => {
    if (solo) { local.current?.leave(); onExit(); return; }
    setCaptured(false);
    setWaypoint(undefined);
    client.current?.leave();
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    url.searchParams.delete('infantry');
    window.history.replaceState(null, '', url.href);
    roundTracked.current = resultTracked.current = '';
  };
  const saveName = () => {
    try { sessionStorage.setItem('apex-evolve:online-name', name.trim().slice(0, 20)); } catch { /* optional */ }
  };
  const create = () => { saveName(); void client.current?.create(name, arena, selectedInfantry); };
  const join = () => { saveName(); client.current?.join(code, name); };

  if (solo && !inRoom) return <div className="city-loading">LOADING SECTOR…</div>;
  return (
    <main className={`online-shell duel-shell ${city ? 'city-duel' : ''} ${infantry ? 'infantry-duel' : ''} ${inRoom ? 'in-room' : ''} ${touch ? 'touch-mode' : ''}`}>
      {snapshot && playerId && (
        <OnlineCanvas
          briefing={briefing}
          touch={touch}
          snapshot={snapshot}
          playerId={playerId}
          onInput={onInput}
          settings={settings}
          solo={solo}
          controls={controls}
          onCapture={captureChanged}
          onCameraChange={setCamera}
          onWeaponChange={setWeapon}
        />
      )}
      <div className="online-atmosphere" />
      {briefing && snapshot && playerId && (
        <MissionBriefing frame={briefing} onFrame={setBriefing} snapshot={snapshot} playerId={playerId}
          waypoint={waypoint} onPin={setWaypoint} touch={touch} muted={settings.muted} onExit={leave}
          onFinish={capture => {
            // Restore focusability before requesting pointer lock in this gesture.
            flushSync(() => setBriefing(null));
            if (capture && playing) controls.current?.capture();
          }}/>
      )}
      {!inRoom && <header className="online-header" data-game-ui>
        <button className="online-back" onClick={() => { leave(); onExit(); }}>← MAIN MENU</button>
        <a className="online-brand" href="#" onClick={event => event.preventDefault()}>APEX <span>EVOLVE</span></a>
        <span className={`online-network ${status === 'connected' ? 'connected' : ''}`}>
          <i /> {status === 'connected' ? connection.ping === null ? 'CONNECTED' : `${connection.ping} MS` : status === 'reconnecting' ? 'RECONNECTING' : 'ONLINE 1 × 1'}
        </span>
      </header>}

      {!inRoom && (
        <section className="online-lobby" data-game-ui aria-label="Online duel lobby">
          <div className="online-intro">
            <p className="online-eyebrow">{infantry ? 'DELHI · INFANTRY DUEL' : 'TWO COMMANDERS. ONE ARENA.'}</p>
            <h1>BRING YOUR<br /><span>RIVAL.</span></h1>
            <p>Create a private room and send your friend the invite. In Delhi, a radar sweep reveals both positions every four seconds.</p>
            <div className="online-facts">
              <div><b>1 <span>VS</span> 1</b><small>HUMAN VS HUMAN</small></div>
              <div><b>{infantry ? '100' : '5'}</b><small>{infantry ? 'HP EACH' : 'LIVES EACH'}</small></div>
              <div><b>100%</b><small>EQUAL ARSENAL</small></div>
            </div>
            <p className="online-arsenal">{infantry ? <>AK-47 <i /> P9 <i /> KNIFE</> : <>CANNON <i /> MORTAR</>} <i /> SMOKE <i /> FLASH</p>
          </div>
          <div className="online-room-form">
            <span className="online-eyebrow">{infantry ? 'PRIVATE INFANTRY DUEL' : 'PRIVATE COMBAT CHANNEL'}</span>
            <h2>{code ? 'JOIN YOUR RIVAL' : 'ENTER THE ARENA'}</h2>
            <label htmlFor="online-player-name">YOUR CALLSIGN</label>
            <input id="online-player-name" autoComplete="nickname" maxLength={20} placeholder="Commander" value={name} onChange={event => setName(event.target.value)} disabled={busy} />
            <label htmlFor="online-arena">{infantry ? 'INFANTRY · 100 HP EACH' : 'COMBAT ZONE'}</label>
            {infantry ? <input id="online-arena" readOnly value="Delhi · AK-47 + P9 + Knife" /> :
              <select id="online-arena" value={arena} onChange={event => setArena(event.target.value as ArenaId)} disabled={busy}>
                {Object.values(ARENA_CONFIGS).map(config => <option key={config.id} value={config.id}>{config.name}</option>)}
              </select>}
            <button className="online-primary" onClick={create} disabled={!server || busy}>
              {busy ? 'CONNECTING…' : 'CREATE PRIVATE ROOM'} <span>→</span>
            </button>
            <div className="online-form-divider"><span>OR JOIN WITH A CODE</span></div>
            <form onSubmit={event => { event.preventDefault(); join(); }} className="online-join-form">
              <input aria-label="Room code" placeholder="ABC123" maxLength={6} autoComplete="off" spellCheck={false} value={code} onChange={event => setCode(normalizeRoomCode(event.target.value))} disabled={busy} />
              <button type="submit" disabled={!server || busy || code.length !== 6}>JOIN →</button>
            </form>
            {server && code.length === 6 && <GuestInviteTimer key={code} server={server} code={code} />}
            {connection.error && (!connection.code || connection.code === code) && <p className="online-error" role="alert">{connection.error}</p>}
            {!server && <p className="online-error" role="status">Online rooms are being prepared for this release. Please return after the multiplayer server is connected.</p>}
            <p className="online-form-note">Links and codes expire 5 minutes after room creation. Phone and desktop players can play together.</p>
          </div>
        </section>
      )}

      {!briefing && inRoom && self && (
        <>
          {(playing || snapshot.phase === 'countdown') && <>
          {city && <button type="button" className="hud-map" aria-label="Open tactical map" disabled={!playing || (!touch && captured)} onClick={showMap}>
            <CityMap snapshot={snapshot} playerId={playerId} waypoint={waypoint} touch={touch}/>
          </button>}
          <div className="online-hud" data-game-ui>
            <PlayerStatus label={solo ? 'YOU' : self.name} value={self.lives} max={self.maxLives} health={infantry} />
            <div className="online-match-hud"><small>{squad ? 'EVOLVE 1V' + (snapshot.players.length - 1) : solo ? 'AI DUEL' : 'ONLINE 1V1'}</small><b>{solo ? 'GEN' : 'ROUND'} {String(snapshot.generation ?? snapshot.round).padStart(2, '0')}</b><span>{ARENA_CONFIGS[snapshot.arenaId].name}</span></div>
            {squad ? <SquadStatus snapshot={snapshot}/> :
              <PlayerStatus rival label={opponent?.name ?? 'WAITING FOR RIVAL'} value={rivalLives} health={infantry} />}
          </div>
          {(mortarIncoming || incoming !== undefined) && <div className="mortar-alert" role="alert">
            {mortarIncoming && <div>Incoming mortar · Move</div>}
            {incoming !== undefined && <div>Flash · Turn away <span aria-hidden="true">{Math.max(0.1, incoming).toFixed(1)}s</span></div>}
          </div>}
          {!touch && infantry && <InfantryLoadout player={self} camera={camera} />}
          {!touch && !infantry && <aside className="online-loadout">
            <b>{weapon.toUpperCase()}</b><small>{camera} VIEW</small>
            <span>MORTAR {self.mortarAmmo} / 3 {self.mortarAmmo < 3 ? `· ${self.mortarReload.toFixed(1)}S RELOAD` : ''}</span>
            <span>SMOKE {self.smoke} · FLASH {self.flash}</span>
          </aside>}
          {!captured && !mapOpen && <button className="return-home" data-game-ui onClick={leave}>← {solo ? 'Main menu' : 'Leave room'}</button>}
          {mapOpen && playing && <div className="field-overlay" data-game-ui>
            <section className={squad ? 'field-sheet squad-sheet' : 'field-sheet'} role="dialog" aria-modal="true" aria-label="Tactical map">
              <button className="field-close" aria-label="Back to duel" onClick={closeMap}><X/></button>
              <div className={snapshot.duelRole ? 'operation duel-rival' : 'operation'}>{squad ? 'Evolution paused' : solo
                ? <>{opponent?.name}{style && style !== opponent?.name ? ' · ' + style : ''} · Gen {snapshot.generation} · {Math.round((snapshot.squadPower ?? 1) * 100)}% power</>
                : 'Live duel'}</div>
              <h2>Tactical map</h2>
              <CityMap expanded snapshot={snapshot} playerId={playerId} waypoint={waypoint} onPin={setWaypoint} touch={touch}/>
              {squad && <SquadRoster snapshot={snapshot}/>}
              <p>Gold is you. {snapshot.duelRole
                ? (infantry ? 'Dashed circle: last known area. ' : '') + 'Red dot: rival. White brackets: escort drone.'
                : solo ? 'Cones show enemy sight. Violet drones roam. White rings mark hunters.' : 'Red marks the last radar sweep.'}{' '}
                {waypoint ? 'Blue marks your route.' : solo && infantry
                  ? <span className="city-cover">{touch ? 'Tap' : 'Click'} a teal bracket for a route into cover.</span>
                  : (touch ? 'Tap the map to set a waypoint.' : 'Click the map to set a waypoint.')}
              </p>
              <div className="map-options">
                <button disabled={!waypoint} onClick={() => setWaypoint(undefined)}>Clear pin</button>
                <button onClick={closeMap}>Return to game{!touch && ' [M]'}</button>
              </div>
            </section>
          </div>}
          </>}

          {(snapshot.phase === 'waiting' || snapshot.phase === 'paused' || status !== 'connected') && (
            <section className="online-modal-wrap" data-game-ui>
              <div className="online-room-panel">
                <span className="online-eyebrow">{infantry && 'INFANTRY · '}{snapshot.phase === 'paused' || status !== 'connected' ? 'COMBAT PAUSED' : opponent ? 'PRIVATE ROOM' : 'PRIVATE ROOM IS OPEN'}</span>
                <h2>{status === 'reconnecting' ? 'RECONNECTING…' : snapshot.phase === 'paused' ? 'REGROUP & RESUME' : opponent ? 'YOUR RIVAL IS HERE' : 'WAITING FOR YOUR RIVAL'}</h2>
                <p>{snapshot.phase === 'paused' && opponent?.connected && status === 'connected'
                  ? 'Connection restored. Both commanders must be ready to resume the duel.'
                  : snapshot.reason || (opponent ? 'Both commanders must be ready. Your arsenal is identical.' : 'Send the invite to a friend. The duel begins when both of you are ready.')}</p>
                {!opponent && status === 'connected' && <RoomInvite code={snapshot.code} expiresAt={connection.inviteExpiresAt} infantry={infantry} />}
                <div className="online-roster">
                  {[self, opponent].map((player, index) => <div key={player?.id ?? 'empty'}><span><i className={player?.connected ? 'connected' : ''} />{player?.name ?? 'Waiting for rival…'}</span><b>{!player ? 'OPEN SLOT' : !player.connected ? 'RECONNECTING' : player.ready ? 'READY ✓' : index === 0 ? 'YOU' : 'NOT READY'}</b></div>)}
                </div>
                {connection.error && <p className="online-error" role="alert">{connection.error}</p>}
                <button className="online-primary" disabled={!opponent?.connected || status !== 'connected'} onClick={() => client.current?.ready(!self.ready)}>{self.ready ? 'READY — WAITING FOR RIVAL' : snapshot.phase === 'paused' ? 'READY TO RESUME' : 'READY FOR COMBAT'}<span>→</span></button>
                <button className="online-text-button" onClick={leave}>{solo ? 'MAIN MENU' : 'LEAVE ROOM'}</button>
              </div>
            </section>
          )}

          {snapshot.phase === 'countdown' && status === 'connected' && (
            <div className="online-countdown" role="status" aria-live="polite">
              <span>{infantry ? 'INFANTRY READY' : 'COMMANDERS READY'}</span>
              <strong>{Math.max(1, Math.ceil(snapshot.countdown))}</strong>
              <small>{touch ? `LEFT STICK TO ${infantry ? 'MOVE' : 'DRIVE'} · SWIPE TO AIM` : 'CLICK THE ARENA WHEN COMBAT BEGINS'}</small>
            </div>
          )}

          {snapshot.phase === 'finished' && status === 'connected' && (
            <section className="online-modal-wrap" data-game-ui>
              <div className={`online-room-panel online-result ${snapshot.winner === playerId ? 'won' : 'lost'}`}>
                <span className="online-eyebrow">{solo ? <>Generation {snapshot.generation} · Attempt {(snapshot.retries ?? 0) + 1}</> : <>DUEL ROUND {snapshot.round} COMPLETE</>}</span>
                <h2>{snapshot.winner === playerId ? 'YOU WON' : snapshot.winner ? 'YOU LOST' : 'DRAW'}</h2>
                {snapshot.squadLeader && <div className="squad-leader">
                  <span>TOP RIVAL · {snapshot.squadLeader.name}</span>
                  {snapshot.squadLeader.hits} {snapshot.squadLeader.hits === 1 ? 'hit' : 'hits'} · {snapshot.squadLeader.seconds}s survived
                </div>}
                {solo ? <SquadDebrief snapshot={snapshot}/> : <p>{snapshot.reason || (!snapshot.winner ? 'Both players went down together. Play again?' : snapshot.winner === playerId ? 'Arena secured. Give your rival another chance?' : 'Your rival held the arena. Ready for a rematch?')}</p>}
                <div className="online-final-score">
                  <span>{squad && !infantry ? 'Lives left' : self.name}<b>{self.lives}{infantry && ' HP'}</b></span>
                  <i>:</i>
                  <span>{squad ? 'Hostiles left' : opponent?.name ?? 'Rival'}<b>{rivalLives ?? 0}{infantry && !squad && ' HP'}</b></span>
                </div>
                <button className="online-primary" disabled={self.ready || !opponent?.connected} onClick={rematch}>{solo ? snapshot.winner === playerId ? 'NEXT GENERATION' : 'RETRY GENERATION' : self.ready ? 'REMATCH REQUESTED' : 'REMATCH'}{!touch && !self.ready && '  [ENTER]'} <span>↗</span></button>
                {opponent?.ready && !self.ready && <p className="online-rematch-note">Your rival is ready for another round.</p>}
                <button className="online-text-button" onClick={leave}>{solo ? 'MAIN MENU' : 'LEAVE ROOM'}</button>
              </div>
            </section>
          )}
          {playing && !touch && infantry && <footer className="online-controls">
            WASD MOVE <i /> SHIFT SPRINT <i /> X CROUCH <i /> SPACE JUMP <i />
            {self.weapon === 'knife' ? 'LEFT CLICK SLASH' : <>RIGHT CLICK / E AIM <i /> LEFT CLICK FIRE <i /> R RELOAD</>}
            <i /> Q CYCLE <i /> V VIEW <i /> M MAP <i /> ESC CURSOR
          </footer>}
          {playing && !touch && !infantry && <footer className="online-controls">
            WASD MOVE <i /> {city ? <>SHIFT SPRINT <i /> MOUSE AIM</> : 'MOUSE AIM'} <i /> HOLD CLICK FIRE <i /> Q WEAPON <i /> C SMOKE <i /> F FLASH <i />
            {city ? <>V {camera === 'CHASE' ? 'COCKPIT' : 'FULL TANK'} <i /> M MAP</> : 'V VIEW'} <i /> ESC CURSOR
          </footer>}
        </>
      )}
      {(!inRoom || snapshot.phase === 'waiting' || snapshot.phase === 'finished') && <SupportDevelopment />}
      {!inRoom && <AnalyticsConsent />}
    </main>
  );
}
