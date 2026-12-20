import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronsRight, Pause, Play, Radio, Volume2, VolumeX } from 'lucide-react';
import type { XzPoint } from '../game/physics';
import { isPlatformAudioMuted, subscribeToPlatformMute } from '../platformAudio';
import { briefingCue, briefingSequence, type BriefingFrame } from './briefing';
import { createBriefingRadio } from './briefingAudio';
import { CityMap } from './CityMap';
import type { OnlineSnapshot, PlayerId } from './protocol';
import './briefing.css';

type Props = {
  frame: BriefingFrame;
  onFrame: (frame: BriefingFrame) => void;
  snapshot: OnlineSnapshot;
  playerId: PlayerId;
  waypoint?: XzPoint;
  onPin: (point?: XzPoint) => void;
  touch: boolean;
  muted: boolean;
  onExit: () => void;
  onFinish: (capture: boolean) => void;
};

export function MissionBriefing({ frame, onFrame, snapshot, playerId, waypoint, onPin,
  touch, muted, onExit, onFinish }: Props) {
  const { shot, paused } = frame;
  const [radioMuted, setRadioMuted] = useState(false);
  const platformMuted = useSyncExternalStore(subscribeToPlatformMute, isPlatformAudioMuted);
  const quiet = muted || platformMuted || radioMuted;
  const [blocked, setBlocked] = useState(false);
  const radio = useRef<ReturnType<typeof createBriefingRadio> | null>(null);
  const retry = useRef<(() => void) | null>(null);
  const sequence = briefingSequence(!!snapshot.squad);
  const index = sequence.indexOf(shot);
  const next = sequence[index + 1];
  const { title, line, hint, clip, cues } = briefingCue(shot, !!snapshot.infantry, touch, snapshot.players.length - 1);
  const [cueIndex, setCueIndex] = useState(0);
  const cue = cues?.[cueIndex];
  const advance = () => next ? onFrame({ shot: next, paused }) : onFinish(true);
  const previous = () => { if (index) onFrame({ shot: sequence[index - 1], paused }); };

  useEffect(() => {
    const player = createBriefingRadio();
    radio.current = player;
    return () => { player.dispose(); radio.current = null; };
  }, []);

  useEffect(() => {
    const player = radio.current;
    if (!cues) setCueIndex(0);
    if (!player || paused) return;
    if (!quiet) player.preload(clip);
    const reading = Math.max(6000, line.split(/\s+/).length * 340, cues ? cues[2].at * 1000 + 5000 : 0);
    let cueTimers: number[] = [];
    const captionsOnly = (elapsed: number) => {
      if (cues) cueTimers = cues.slice(1).map(({ at }, i) =>
        window.setTimeout(() => setCueIndex(i + 1), Math.max(0, at * 1000 - elapsed)));
    };
    let advanceTimer: number;
    const schedule = (delay: number) => {
      if (!next) return; // The last scene waits for an explicit start.
      window.clearTimeout(advanceTimer);
      advanceTimer = window.setTimeout(() => onFrame({ shot: next, paused: false }), delay);
    };
    const play = () => {
      window.clearTimeout(lead);
      cueTimers.forEach(window.clearTimeout);
      setCueIndex(0);
      setBlocked(false);
      if (quiet) {
        captionsOnly(0);
        return schedule(reading);
      }
      const start = performance.now();
      schedule(Math.max(20000, reading * 2)); // Watchdog for stalled media.
      player.transmit(clip, result => {
        setBlocked(result === 'blocked');
        const elapsed = performance.now() - start;
        if (result !== 'ended') captionsOnly(elapsed);
        schedule(Math.max(result === 'ended' ? 650 : 0, reading - elapsed));
      }, cues ? seconds => setCueIndex(seconds >= cues[2].at ? 2 : seconds >= cues[1].at ? 1 : 0) : undefined);
    };
    const lead = window.setTimeout(play, index ? 350 : 1000);
    // An autoplay retry must call play() directly during the user's gesture.
    retry.current = play;
    return () => {
      retry.current = null;
      window.clearTimeout(lead);
      window.clearTimeout(advanceTimer);
      cueTimers.forEach(window.clearTimeout);
      player.stop();
    };
  }, [index, line, clip, cues, next, paused, quiet, onFrame]);

  useEffect(() => {
    function visibility() {
      if (document.hidden) onFrame({ shot, paused: true });
    }
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') onFinish(false);
      else if (e.key === 'ArrowLeft') previous();
      else if (e.key === 'ArrowRight' && next) advance();
      else if ((e.key === 'Enter' || e.code === 'Space') && !(e.target instanceof HTMLButtonElement)) advance();
      else return;
      e.preventDefault();
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('keydown', key);
    };
  });

  return <section className="brief" data-shot={shot} data-game-ui aria-label="Mission briefing">
    <header>
      <button type="button" onClick={onExit} aria-label="Main menu"><ArrowLeft/> <span>Menu</span></button>
      {blocked && !paused && !quiet ? (
        <button type="button" style={{ marginRight: 'auto', color: 'var(--gold)' }} onClick={() => retry.current?.()}>
          {touch ? 'Tap' : 'Click'} to listen
        </button>
      ) : <span className="brief-operation">Operation Delhi</span>}
      <button type="button" aria-label={quiet ? 'Unmute radio' : 'Mute radio'} disabled={muted || platformMuted}
        onClick={() => setRadioMuted(!radioMuted)}>
        {quiet ? <VolumeX/> : <Volume2/>}
      </button>
      {next && <button type="button" onClick={() => onFinish(true)}>Skip briefing <ChevronsRight/></button>}
    </header>
    <div className="brief-stage">
      <div key={shot} className="brief-copy" aria-live="polite">
        <div className="brief-call"><Radio/> Commander Rao <i/> Kite</div>
        <h1>{title}</h1>
        <p>{cues ? cues.map(({ focus, text }) =>
          <span key={focus} className={cue?.focus === focus ? 'speaking' : undefined}>{text} </span>) : line}</p>
        <div className="brief-hint">{hint}</div>
      </div>
      {shot === 'gps' && <aside className="brief-map" data-paused={paused}>
        <CityMap expanded briefingFocus={cue?.focus} snapshot={snapshot} playerId={playerId} waypoint={waypoint} touch={touch} onPin={onPin}/>
        {waypoint && <button type="button" onClick={() => onPin()}>Route marked · Clear pin</button>}
      </aside>}
    </div>
    <footer>
      <button type="button" onClick={() => onFrame({ shot, paused: !paused })}
        aria-label={paused ? 'Resume briefing' : 'Pause briefing'}>{paused ? <Play/> : <Pause/>}</button>
      <span>0{index + 1} / 0{sequence.length}</span>
      <div className="brief-track" aria-hidden="true">{sequence.map((id, i) =>
        <i key={id} className={i <= index ? 'lit' : ''}/>)}</div>
      <button type="button" disabled={!index} aria-label="Previous scene" onClick={previous}><ChevronLeft/></button>
      <button type="button" className="brief-next" onClick={advance}>{next ? 'Next' : 'Start mission'} <ArrowRight/></button>
    </footer>
  </section>;
}
