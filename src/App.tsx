import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  GameCanvas,
  type GameHud,
  type WaveCompletion,
} from './game/GameCanvas';
import { LIVES_PER_GENERATION } from './game/progression';
import {
  appendGenerationRecord,
  emptyEvolutionArchive,
  parseEvolutionArchive,
  startEvolutionRun,
  type GenerationRecord,
} from './game/evolutionTelemetry';
import { ARENA_CHOICES, ARENA_CONFIGS, type ArenaId } from './game/arenas';
import { ENEMY_STARTING_POWER } from './game/enemyAi';
import {
  DUEL_STARTING_LIVES,
  enemyCountForMode,
  type CombatMode,
} from './game/combatMode';
import { isRestartRunKey } from './game/input';
import { SupportDevelopment } from './ui/SupportDevelopment';
import { AnalyticsConsent } from './ui/AnalyticsConsent';
import {
  trackArenaSelected,
  trackGameOver,
  trackGameStarted,
  trackModeSelected,
  trackWaveCompleted,
} from './analytics';
import {
  crazyGamesGameplayStart,
  crazyGamesGameplayStop,
  crazyGamesLoadingComplete,
  crazyGamesReportProgress,
  isCrazyGamesActive,
  requestCrazyGamesMidgameAd,
} from './crazyGames';
import { Command } from './ui/Command';
import { readSettings, type Preferences } from './ui/preferences';
import { setPlatformMuteReason } from './platformAudio';
import { roomCodeFromUrl } from './online/client';

const OnlineDuel = lazy(() => import('./online/OnlineDuel').then(module => ({ default: module.OnlineDuel })));

const DEVELOPMENT_TELEMETRY = import.meta.env.DEV;
const EVOLUTION_STORAGE_KEY = 'apex-evolve:development-telemetry:v1';

const initialHudForMode = (mode: CombatMode): GameHud => ({
  mode,
  wave: 1,
  enemies: enemyCountForMode(mode),
  lives: mode === 'duel' ? DUEL_STARTING_LIVES : LIVES_PER_GENERATION,
  maxLives: mode === 'duel' ? DUEL_STARTING_LIVES : LIVES_PER_GENERATION,
  opponentLives: mode === 'duel' ? DUEL_STARTING_LIVES : 0,
  opponentMaxLives: mode === 'duel' ? DUEL_STARTING_LIVES : 0,
  playerPower: 1,
  enemyPower: mode === 'duel' ? 1 : ENEMY_STARTING_POWER,
  score: 0, multiplier: 1,
  status: 'READY', bestFitness: 0, mutation: 0, camera: 'COCKPIT',
  weapon: 'CANNON', mortarAmmo: 3, mortarMaxAmmo: 3, mortarRange: 0, mortarElevation: 45,
  artilleryActive: true, enemyMortarIncoming: false,
  flashEffectSeconds: 0, smokeEffectSeconds: 0,
  smokeGrenades: 2, flashGrenades: 2,
  enemyCountermeasures: true,
});

export default function App() {
  // A touch-capable laptop with a mouse should keep its normal controls.
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches
    || (navigator.maxTouchPoints > 0 && !window.matchMedia('(hover: hover)').matches));
  const [screen, setScreen] = useState<'home' | 'solo' | 'squad' | 'online' | 'classic' | 'legacy-online'>(() => roomCodeFromUrl().length === 6 ? 'online' : 'home');
  const [infantry, setInfantry] = useState(() => new URLSearchParams(window.location.search).get('infantry') === '1');
  const [prefs, setPrefs] = useState<Preferences>(readSettings);
  useEffect(() => {
    setPlatformMuteReason('player', prefs.muted);
    try { localStorage.setItem('apex:controls', JSON.stringify(prefs)); } catch { /* optional */ }
  }, [prefs]);
  const [selectedMode, setSelectedMode] = useState<CombatMode>('evolution');
  const [hud, setHud] = useState(() => initialHudForMode('evolution'));
  const [started, setStarted] = useState(false);
  const [showBrief, setShowBrief] = useState(true);
  const [runId, setRunId] = useState(0);
  const [selectedArena, setSelectedArena] = useState<ArenaId>('city-island');
  const [damagePulse, setDamagePulse] = useState(0);
  const [flashPulse, setFlashPulse] = useState(0);
  const [adBreakActive, setAdBreakActive] = useState(false);
  const [roundOutcome, setRoundOutcome] = useState<{
    mode: CombatMode;
    wave: number;
  } | null>(null);
  const [evolutionArchive, setEvolutionArchive] = useState(() => {
    if (DEVELOPMENT_TELEMETRY) {
      try { return parseEvolutionArchive(localStorage.getItem(EVOLUTION_STORAGE_KEY)); } catch { /* optional */ }
    }
    return emptyEvolutionArchive();
  });
  const activeEvolutionRun = useRef<string | null>(null);
  const runStartedAt = useRef(0);
  const roundOutcomeTimer = useRef<number | null>(null);
  const onHud = useCallback((next: GameHud) => setHud(next), []);
  const onGameOver = useCallback((finalHud: GameHud) => {
    const elapsedSeconds = Math.max(0, (performance.now() - runStartedAt.current) / 1000);
    trackGameOver({
      mode: finalHud.mode,
      arena: selectedArena,
      wave: finalHud.wave,
      score: finalHud.score,
      lives: finalHud.lives,
      elapsedSeconds: Number(elapsedSeconds.toFixed(1)),
    });
    crazyGamesGameplayStop();
    if (roundOutcomeTimer.current !== null) {
      window.clearTimeout(roundOutcomeTimer.current);
      roundOutcomeTimer.current = null;
    }
    setRoundOutcome(null);
    setStarted(false);
    if (
      isCrazyGamesActive()
      && elapsedSeconds >= 180
      && finalHud.wave >= 3
    ) {
      setAdBreakActive(true);
      void requestCrazyGamesMidgameAd().finally(() => setAdBreakActive(false));
    }
  }, [selectedArena]);
  const onWaveComplete = useCallback((completion: WaveCompletion) => {
    trackWaveCompleted({
      mode: completion.mode,
      arena: selectedArena,
      wave: completion.wave,
      score: completion.score,
      lives: completion.livesRemaining,
      elapsedSeconds: Number(completion.elapsedSeconds.toFixed(1)),
    });
    if (roundOutcomeTimer.current !== null) {
      window.clearTimeout(roundOutcomeTimer.current);
    }
    setRoundOutcome({ mode: completion.mode, wave: completion.wave });
    roundOutcomeTimer.current = window.setTimeout(() => {
      setRoundOutcome(null);
      roundOutcomeTimer.current = null;
    }, 1900);
    crazyGamesReportProgress(completion.wave);
    crazyGamesGameplayStop();
    window.setTimeout(() => crazyGamesGameplayStart({
      mode: completion.mode,
      arena: selectedArena,
      wave: completion.wave + 1,
    }), 0);
  }, [selectedArena]);
  const onPlayerDamage = useCallback(() => setDamagePulse((current) => current + 1), []);
  const onPlayerFlash = useCallback(() => setFlashPulse((current) => current + 1), []);
  const onGenerationComplete = useCallback((record: GenerationRecord) => {
    if (!DEVELOPMENT_TELEMETRY || !activeEvolutionRun.current) return;
    setEvolutionArchive((current) => appendGenerationRecord(current, activeEvolutionRun.current!, record));
  }, []);
  const selectMode = (mode: CombatMode) => {
    trackModeSelected(mode);
    setSelectedMode(mode);
    setHud(initialHudForMode(mode));
  };

  useEffect(() => {
    crazyGamesLoadingComplete();
    return () => {
      if (roundOutcomeTimer.current !== null) {
        window.clearTimeout(roundOutcomeTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (DEVELOPMENT_TELEMETRY) {
      try { localStorage.setItem(EVOLUTION_STORAGE_KEY, JSON.stringify(evolutionArchive)); } catch { /* optional */ }
    }
  }, [evolutionArchive]);

  const startRun = useCallback(() => {
    if (roundOutcomeTimer.current !== null) {
      window.clearTimeout(roundOutcomeTimer.current);
      roundOutcomeTimer.current = null;
    }
    setRoundOutcome(null);
    if (DEVELOPMENT_TELEMETRY && selectedMode === 'evolution') {
      const telemetryRunId = `run-${Date.now()}-${runId + 1}`;
      activeEvolutionRun.current = telemetryRunId;
      setEvolutionArchive((current) => startEvolutionRun(current, telemetryRunId));
    } else {
      activeEvolutionRun.current = null;
    }
    setHud(initialHudForMode(selectedMode));
    setDamagePulse(0);
    setFlashPulse(0);
    setRunId((current) => current + 1);
    runStartedAt.current = performance.now();
    trackGameStarted({
      mode: selectedMode,
      arena: selectedArena,
      wave: 1,
    });
    crazyGamesGameplayStart({
      mode: selectedMode,
      arena: selectedArena,
      wave: 1,
    });
    setStarted(true);
    setShowBrief(false);
  }, [runId, selectedArena, selectedMode]);

  useEffect(() => {
    if (started || showBrief || adBreakActive) return;
    const restartOnEnter = (event: KeyboardEvent) => {
      if (!isRestartRunKey(event.code, event.repeat)) return;
      event.preventDefault();
      startRun();
    };
    window.addEventListener('keydown', restartOnEnter);
    return () => window.removeEventListener('keydown', restartOnEnter);
  }, [adBreakActive, showBrief, startRun, started]);

  const activeTacticalEffect = hud.flashEffectSeconds > 0
    ? {
      kind: 'flash',
      label: 'FLASH HIT',
      seconds: Math.ceil(hud.flashEffectSeconds),
    }
    : hud.smokeEffectSeconds > 0
      ? {
        kind: 'smoke',
        label: 'SMOKE HIT',
        seconds: Math.ceil(hud.smokeEffectSeconds),
      }
      : null;

  if (screen === 'home') return <Command touch={touch} settings={prefs} change={setPrefs} enter={setScreen}
    infantry={infantry} setInfantry={setInfantry} />;
  if (screen !== 'classic') {
    return <Suspense fallback={<div className="city-loading">LOADING SECTOR…</div>}>
      <OnlineDuel touch={touch} initialArena={screen === 'legacy-online' ? selectedArena : 'delhi'}
        infantry={screen !== 'legacy-online' && infantry}
        settings={prefs} solo={screen === 'solo' || screen === 'squad'} squad={screen === 'squad'} onExit={() => setScreen('home')} />
    </Suspense>;
  }

  return (
    <main className="apex-shell">
      {!started && <button className="classic-return" data-game-ui onClick={() => setScreen('home')}>← MAIN MENU</button>}
      <GameCanvas
        key={`run-${runId}-${selectedArena}-${selectedMode}`}
        arenaId={selectedArena}
        mode={selectedMode}
        active={started}
        onHud={onHud}
        onGameOver={onGameOver}
        onWaveComplete={onWaveComplete}
        onPlayerDamage={onPlayerDamage}
        onPlayerFlash={onPlayerFlash}
        onGenerationComplete={onGenerationComplete}
      />
      <SupportDevelopment />
      <AnalyticsConsent />
      {adBreakActive && (
        <div className="platform-break" data-game-ui role="status" aria-live="polite">
          <span>PLATFORM BREAK</span>
          <strong>PREPARING NEXT DEPLOYMENT…</strong>
        </div>
      )}
      <div className="vignette" />
      <div key={`damage-${damagePulse}`} className={`damage-flash ${damagePulse > 0 ? 'hit' : ''}`} />
      <div key={`flash-${flashPulse}`} className={`enemy-flash ${flashPulse > 0 ? 'hit' : ''}`} />
      {started && activeTacticalEffect && (
        <div
          className={`effect-countdown ${activeTacticalEffect.kind}`}
          role="status"
          aria-live="polite"
        >
          <span>{activeTacticalEffect.label}</span>
          <strong>{activeTacticalEffect.seconds}</strong>
        </div>
      )}
      {started && roundOutcome && (
        <div className="round-outcome" data-game-ui role="status" aria-live="assertive">
          <span>{roundOutcome.mode === 'duel' ? `DUEL ROUND ${roundOutcome.wave}` : `GENERATION ${roundOutcome.wave}`}</span>
          <strong>YOU WON</strong>
          <small>{roundOutcome.mode === 'duel' ? 'NEXT RIVAL DEPLOYING' : 'NEXT GENERATION EVOLVING'}</small>
        </div>
      )}
      <header className="combat-hud">
        <section className="hud-block shield-block">
          <span className="hud-label">Lives</span>
          <strong>{hud.lives} / {hud.maxLives}</strong>
          <div className="meter"><i style={{ width: `${hud.maxLives ? (hud.lives / hud.maxLives) * 100 : 0}%` }} /></div>
        </section>
        <section className="wave-block">
          <span>{hud.mode === 'duel' ? 'Duel round' : 'Generation'}</span><strong>{String(hud.wave).padStart(2, '0')}</strong>
          <small>{hud.mode === 'duel' ? '1 RIVAL ACTIVE' : `${hud.enemies} HOSTILES ACTIVE`}</small>
        </section>
        <section className="hud-block score-block">
          <span className="hud-label">{hud.mode === 'duel' ? 'Rival armor' : 'Combat score'}</span>
          <strong>{hud.mode === 'duel' ? `${hud.opponentLives} / ${hud.opponentMaxLives}` : hud.score.toLocaleString()}</strong>
          <small>{hud.mode === 'duel' ? `POWER ×${hud.enemyPower.toFixed(2)}` : `MULTIPLIER ×${hud.multiplier.toFixed(1)}`}</small>
        </section>
      </header>

      <aside className="telemetry">
        <span className="hud-label">{hud.mode === 'duel' ? 'Duel telemetry' : 'Evolution telemetry'}</span>
        <div><b>×{hud.enemyPower.toFixed(2)}</b><small>{hud.mode === 'duel' ? 'RIVAL POWER' : 'THREAT POWER'}</small></div>
        {hud.mode === 'duel' ? (
          <div><b>×{hud.playerPower.toFixed(2)}</b><small>PLAYER POWER</small></div>
        ) : (
          <>
            <div><b>{hud.bestFitness.toFixed(0)}</b><small>BEST FITNESS</small></div>
            <div><b>{hud.mutation}%</b><small>MUTATION</small></div>
          </>
        )}
        <div><b>{hud.artilleryActive ? 'ONLINE' : 'NEUTRALIZED'}</b><small>ENEMY ARTILLERY</small></div>
        <div><b>S{hud.smokeGrenades} · F{hud.flashGrenades}</b><small>COUNTERMEASURES</small></div>
        <div><b>{hud.enemyCountermeasures ? 'ARMED' : 'DEPLETED'}</b><small>ENEMY TACTICAL</small></div>
        <div><b>{hud.weapon}</b><small>{hud.weapon === 'MORTAR' ? `${hud.mortarAmmo} / ${hud.mortarMaxAmmo} BURST ROUNDS` : 'WEAPON'}</small></div>
        <div><b>{hud.camera}</b><small>CAMERA</small></div>
      </aside>
      <div className={`reticle ${hud.weapon === 'MORTAR' ? 'mortar-reticle' : ''}`}><i /><b /><span>{hud.weapon === 'MORTAR' ? `BURST ×${hud.mortarAmmo} · ${hud.camera === 'COCKPIT' ? `${Math.round(hud.mortarElevation)}° · ` : 'AUTO · '}${Math.round(hud.mortarRange)}U` : ''}</span></div>
      <div className={`status-line ${hud.enemyMortarIncoming ? 'incoming' : ''}`}><i /> {hud.status}</div>
      <div className="controls-hint">
        {hud.camera === 'TACTICAL' ? (
          <><b>{hud.weapon === 'MORTAR' ? 'CLICK' : 'CLICK/HOLD'}</b> {hud.weapon === 'MORTAR' ? 'BURST' : 'FIRE'} <b>C</b> SMOKE ×{hud.smokeGrenades} <b>F</b> FLASH ×{hud.flashGrenades} <b>MOUSE</b> AIM <b>Q</b> WEAPON <b>WASD</b> MOVE <b>V</b> POV</>
        ) : (
          <><b>{hud.weapon === 'MORTAR' ? 'CLICK' : 'CLICK/HOLD'}</b> {hud.weapon === 'MORTAR' ? 'BURST' : 'FIRE'} <b>C</b> SMOKE ×{hud.smokeGrenades} <b>F</b> FLASH ×{hud.flashGrenades} <b>MOUSE</b> LOOK <b>Q</b> WEAPON <b>WASD</b> MOVE <b>V</b> TACTICAL</>
        )}
      </div>
      {showBrief && (
        <section className="briefing">
          <div className="brief-card">
            <p className="overline">{selectedMode === 'duel' ? 'SYMMETRIC DUEL SYSTEM // ONLINE' : 'NEUROEVOLUTION COMBAT SYSTEM // ONLINE'}</p>
            <h1>APEX <span>EVOLVE</span></h1>
            <p className="lede">{selectedMode === 'duel' ? 'One rival. Equal arsenal. Escalating power.' : 'Every enemy learns from the last generation.'}</p>
            <div className="brief-grid">
              {selectedMode === 'duel' ? (
                <>
                  <div><b>01</b><span>Five lives each</span><small>Cannon, mortar, smoke and flash abilities are available to both tanks.</small></div>
                  <div><b>02</b><span>Win the round</span><small>Break all five rival armor plates before losing your own.</small></div>
                  <div><b>03</b><span>Escalate</span><small>Rival power rises 10% and player power rises 5% every round.</small></div>
                </>
              ) : (
                <>
                  <div><b>01</b><span>Survive the arena</span><small>Drive, aim, and destroy the autonomous tank swarm.</small></div>
                  <div><b>02</b><span>Force adaptation</span><small>The strongest enemy genomes breed after every wave.</small></div>
                  <div><b>03</b><span>Break the loop</span><small>Later generations become faster, bolder, and more accurate.</small></div>
                </>
              )}
            </div>
            <div className="mode-selector">
              <div className="arena-selector-heading">
                <span>SELECT COMBAT MODE</span>
                <small>{selectedMode === 'duel' ? 'No genetic algorithm · fixed round upgrades' : 'Six evolving enemy specialists'}</small>
              </div>
              <div className="mode-options" role="radiogroup" aria-label="Select combat mode">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedMode === 'evolution'}
                  className={`mode-card ${selectedMode === 'evolution' ? 'selected' : ''}`}
                  onClick={() => selectMode('evolution')}
                >
                  <strong>EVOLUTION WAR</strong>
                  <small>6 specialists · crossover · mutation</small>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedMode === 'duel'}
                  className={`mode-card ${selectedMode === 'duel' ? 'selected' : ''}`}
                  onClick={() => selectMode('duel')}
                >
                  <strong>1 × 1 DUEL</strong>
                  <small>Equal arsenal · 5 lives · auto-upgrades</small>
                </button>
                <button
                  type="button"
                  className="mode-card online-mode-card"
                  onClick={() => setScreen('legacy-online')}
                >
                  <strong>ONLINE 1 × 1 <span>NEW</span></strong>
                  <small>Human vs human · invite a friend</small>
                </button>
              </div>
            </div>
            <div className="arena-selector">
              <div className="arena-selector-heading">
                <span>SELECT COMBAT ZONE</span>
                <small>{ARENA_CONFIGS[selectedArena].location}</small>
              </div>
              <div className="arena-options" role="radiogroup" aria-label="Select combat arena">
                {ARENA_CHOICES.map((arena) => (
                  <button
                    key={arena.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedArena === arena.id}
                    className={`arena-card ${selectedArena === arena.id ? 'selected' : ''}`}
                    onClick={() => {
                      trackArenaSelected(arena.id);
                      setSelectedArena(arena.id);
                    }}
                  >
                    <span className={`arena-preview ${arena.environment}`} aria-hidden="true"><i /><b /></span>
                    <span className="arena-copy">
                      <strong>{arena.name}</strong>
                      <small>{arena.description}</small>
                    </span>
                    <span className="arena-check">{selectedArena === arena.id ? 'SELECTED' : 'CHOOSE'}</span>
                  </button>
                ))}
              </div>
            </div>
            <button className="enter-arena" onClick={startRun}>
              {selectedMode === 'duel' ? 'START 1 × 1 DUEL' : `DEPLOY TO ${ARENA_CONFIGS[selectedArena].name.toUpperCase()}`} <span>→</span>
            </button>
            <small className="system-note">CLICK THE ARENA TO CAPTURE MOUSE • ESC RELEASES • V CHANGES VIEW</small>
          </div>
        </section>
      )}
      {!started && !showBrief && (
        <section
          className="game-over"
          role="dialog"
          aria-modal="true"
          aria-labelledby="game-over-title"
        >
          <div className="game-over-card">
            <p className="overline">COMBAT SYSTEM // GAME OVER</p>
            <h2 id="game-over-title">YOU LOST</h2>
            <p>All {hud.maxLives} lives lost in {hud.mode === 'duel' ? `Duel Round ${hud.wave}` : `Generation ${hud.wave}`}.</p>
            <div><span>FINAL SCORE</span><strong>{hud.score.toLocaleString()}</strong></div>
            <button autoFocus onClick={startRun}>RESTART RUN <span>→</span></button>
            <small className="restart-hint">PRESS ENTER TO RESTART</small>
          </div>
        </section>
      )}
    </main>
  );
}
