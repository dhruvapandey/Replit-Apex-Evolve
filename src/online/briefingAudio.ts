import { isPlatformAudioMuted, subscribeToPlatformMute } from '../platformAudio';

type Playback = 'ended' | 'blocked' | 'unavailable';

/** Keep one media element across scenes so a user's playback gesture carries over. */
export function createBriefingRadio() {
  let audio: HTMLAudioElement | undefined;
  let loaded: string | undefined;
  let pending: ((result: Playback) => void) | undefined;
  let disposed = false;

  function stop() {
    pending = undefined;
    if (!audio) return;
    audio.onended = audio.onerror = audio.ontimeupdate = null;
    audio.pause();
  }

  const unsubscribe = subscribeToPlatformMute(muted => {
    if (muted) pending?.('unavailable');
  });

  function preload(clip: string | null) {
    if (disposed || !clip || isPlatformAudioMuted()) return;
    try {
      if (!audio) {
        audio = new Audio();
        audio.preload = 'auto';
      }
      if (loaded !== clip || audio.error) {
        const revision = clip === 'duel-gps' || clip === 'duel-drone' ? 3 : clip === 'gps' ? 2 : 1;
        audio.src = `${import.meta.env.BASE_URL}briefing/${clip}.mp3?v=rao-in-${revision}`;
        loaded = clip;
      }
      return audio;
    } catch {
      // Embedded browsers without media support still get timed captions.
      return;
    }
  }

  function transmit(clip: string | null, notify: (result: Playback) => void, onProgress?: (seconds: number) => void) {
    stop();
    if (disposed) return;
    const player = preload(clip);
    if (!player) return notify('unavailable');
    const finish = (result: Playback) => {
      // A previous play() promise can reject after skip, pause, or a new scene.
      if (pending !== finish) return;
      stop();
      notify(result);
    };
    pending = finish;
    const failed = (error: unknown) =>
      finish(error instanceof Error && error.name === 'NotAllowedError' ? 'blocked' : 'unavailable');
    player.onended = () => { if (player.ended) finish('ended'); };
    player.onerror = () => { if (player.error) finish('unavailable'); };
    if (onProgress) player.ontimeupdate = () => {
      if (pending === finish && loaded === clip) onProgress(player.currentTime);
    };
    try {
      player.currentTime = 0;
      void player.play()?.catch(failed);
    } catch (error) { failed(error); }
  }

  return {
    preload, transmit, stop,
    dispose() {
      disposed = true;
      unsubscribe();
      stop();
      if (audio) {
        audio.removeAttribute('src');
        audio.load();
        audio = undefined;
      }
    },
  };
}
