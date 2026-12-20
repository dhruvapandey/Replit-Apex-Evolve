import { afterEach, expect, it, vi } from 'vitest';
import { resetPlatformMuteForTests, setPlatformMuteReason } from '../platformAudio';
import { createBriefingRadio } from './briefingAudio';

afterEach(() => {
  vi.unstubAllGlobals();
  resetPlatformMuteForTests();
});

function fixture() {
  class Clip {
    src = '';
    preload = '';
    currentTime = 0;
    ended = false;
    error = false;
    onended?: () => void;
    onerror?: () => void;
    ontimeupdate?: () => void;
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
    removeAttribute = vi.fn();
    load = vi.fn();
  }
  const audio = new Clip();
  const constructor = vi.fn(function () { return audio; });
  vi.stubGlobal('Audio', constructor);
  const radio = createBriefingRadio();
  const notify = vi.fn();
  return { radio, audio, notify, constructor };
}

it('preloads the bundled MP3 without playing, then switches scenes on one element', () => {
  const { radio, audio, notify, constructor } = fixture();
  radio.preload('insertion');
  expect(audio.src).toBe(import.meta.env.BASE_URL + 'briefing/insertion.mp3?v=rao-in-1');
  expect(audio.preload).toBe('auto');
  expect(audio.play).not.toHaveBeenCalled();
  radio.transmit('insertion', notify);
  expect(audio.play).toHaveBeenCalledOnce();
  audio.ended = true;
  audio.onended!();
  expect(notify).toHaveBeenCalledExactlyOnceWith('ended');
  audio.ended = false;
  radio.transmit('gps', notify);
  expect(audio.src).toBe(import.meta.env.BASE_URL + 'briefing/gps.mp3?v=rao-in-2');
  expect(constructor).toHaveBeenCalledOnce();
  expect(audio.play).toHaveBeenCalledTimes(2);
  radio.dispose();
});

it('tracks actual playback seconds only for the current transmission, including replay of the same clip', () => {
  const { radio, audio, notify } = fixture();
  const progress = vi.fn();
  radio.transmit('duel-gps', notify, progress);
  expect(audio.src).toBe(import.meta.env.BASE_URL + 'briefing/duel-gps.mp3?v=rao-in-2');
  const previous = audio.ontimeupdate!;
  audio.currentTime = 2.75;
  previous();
  expect(progress).toHaveBeenCalledExactlyOnceWith(2.75);
  radio.transmit('duel-gps', notify, progress);
  previous();
  audio.currentTime = .25;
  const current = audio.ontimeupdate!;
  current();
  expect(progress.mock.calls).toEqual([[2.75], [.25]]);
  radio.stop();
  expect(audio.ontimeupdate).toBeNull();
  current();
  radio.transmit('duel-drone', notify, progress);
  expect(audio.src).toBe(import.meta.env.BASE_URL + 'briefing/duel-drone.mp3?v=rao-in-1');
  const last = audio.ontimeupdate!;
  radio.dispose();
  expect(audio.ontimeupdate).toBeNull();
  last();
  expect(progress).toHaveBeenCalledTimes(2);
});

it('reports blocked autoplay so a user can retry in a click handler', async () => {
  const { radio, audio, notify } = fixture();
  audio.play.mockRejectedValueOnce(new DOMException('Gesture needed', 'NotAllowedError'));
  radio.transmit('gps', notify);
  await Promise.resolve();
  expect(notify).toHaveBeenCalledExactlyOnceWith('blocked');
  radio.transmit('gps', notify);
  expect(audio.play).toHaveBeenCalledTimes(2);
  audio.ended = true;
  audio.onended!();
  expect(notify).toHaveBeenLastCalledWith('ended');
  radio.dispose();
});

it('ignores late promises and queued media events across skips, pauses, and exit', async () => {
  const { radio, audio, notify } = fixture();
  audio.play.mockRejectedValueOnce(new Error('aborted'));
  radio.transmit('intro', notify);
  const ended = audio.onended!;
  const error = audio.onerror!;
  radio.transmit('gps', notify);
  await Promise.resolve();
  audio.ended = true;
  audio.error = true;
  ended();
  error();
  const pause = audio.onended!;
  radio.stop();
  pause();
  radio.transmit('escape', notify);
  const exit = audio.onended!;
  radio.dispose();
  exit();
  radio.transmit('intro', notify);
  expect(audio.play).toHaveBeenCalledTimes(3);
  expect(audio.pause).toHaveBeenCalled();
  expect(audio.removeAttribute).toHaveBeenCalledWith('src');
  expect(audio.load).toHaveBeenCalledOnce();
  expect(notify).not.toHaveBeenCalled();
});

it('turns missing clips and media failures into timed captions once', async () => {
  const { radio, audio, notify, constructor } = fixture();
  radio.transmit(null, notify);
  expect(constructor).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledExactlyOnceWith('unavailable');
  audio.play.mockRejectedValueOnce(new DOMException('Invalid file', 'NotSupportedError'));
  radio.transmit('broken', notify);
  audio.error = true;
  audio.onerror!();
  await Promise.resolve();
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenLastCalledWith('unavailable');
  radio.dispose();
});

it('handles a missing media API without crashing', () => {
  vi.stubGlobal('Audio', undefined);
  const radio = createBriefingRadio();
  const notify = vi.fn();
  radio.transmit('intro', notify);
  expect(notify).toHaveBeenCalledExactlyOnceWith('unavailable');
  radio.dispose();
});

it.each(['player', 'platform-setting', 'advertisement'] as const)('respects %s mute before and during playback', reason => {
  const { radio, audio, notify, constructor } = fixture();
  setPlatformMuteReason(reason, true);
  radio.preload('intro');
  radio.transmit('intro', notify);
  expect(constructor).not.toHaveBeenCalled();
  setPlatformMuteReason(reason, false);
  radio.transmit('gps', notify);
  expect(audio.play).toHaveBeenCalledOnce();
  setPlatformMuteReason(reason, true);
  expect(audio.pause).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenLastCalledWith('unavailable');
  radio.dispose();
});
