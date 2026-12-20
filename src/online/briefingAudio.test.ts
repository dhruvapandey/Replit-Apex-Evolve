import { afterEach, expect, it, vi } from 'vitest';
import { resetPlatformMuteForTests, setPlatformMuteReason } from '../platformAudio';
import { createBriefingRadio } from './briefingAudio';

afterEach(() => {
  vi.unstubAllGlobals();
  resetPlatformMuteForTests();
});

const local = { name: 'Rishi', lang: 'en-IN', localService: true };
const remote = { name: 'Remote English', lang: 'en-GB', localService: false };
function fixture() {
  class Utterance {
    constructor(public text: string) {}
    onend?: () => void;
    onerror?: () => void;
  }
  const speech = {
    getVoices: vi.fn(() => [remote, { ...local, name: 'Daniel', lang: 'en-GB' }, local]),
    speak: vi.fn((_utterance: Utterance) => {}),
    cancel: vi.fn(),
    speaking: false, pending: false, paused: false,
  };
  vi.stubGlobal('speechSynthesis', speech);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  const radio = createBriefingRadio();
  const end = vi.fn();
  return { speech, radio, end, play: () => radio.transmit('Delhi, this is command.', end) };
}

it('rechecks on-device voices at each cue and never falls back to remote or foreign speech', () => {
  const { speech, radio, play } = fixture();
  speech.getVoices.mockReturnValueOnce([remote, { ...local, lang: 'de-DE' }]);
  expect(play()).toBe(false);
  expect(speech.speak).not.toHaveBeenCalled();
  expect(play()).toBe(true);
  expect(speech.speak.mock.calls[0][0]).toMatchObject({ voice: local, lang: 'en-IN' });
  radio.dispose();
});

it('uses visual timing when there is no speech API or speaking fails', () => {
  const captions = createBriefingRadio();
  expect(captions.transmit('Clear', vi.fn())).toBe(false);
  captions.dispose();
  vi.stubGlobal('speechSynthesis', { getVoices() { throw new Error('Blocked'); } });
  const restricted = createBriefingRadio();
  expect(restricted.transmit('Clear', vi.fn())).toBe(false);
  restricted.dispose();
  const { speech, radio, play } = fixture();
  speech.speak.mockImplementation(() => { throw Error('Unavailable'); });
  expect(play()).toBe(false);
  radio.dispose();
  expect(speech.cancel).not.toHaveBeenCalled();
});

it.each(['onend', 'onerror'] as const)('finishes once and asynchronously on %s', async event => {
  const { speech, radio, end, play } = fixture();
  expect(play()).toBe(true);
  const line = speech.speak.mock.calls[0][0];
  line[event]?.();
  line.onend?.();
  expect(end).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(end).toHaveBeenCalledTimes(1);
  radio.dispose();
  expect(speech.cancel).not.toHaveBeenCalled();
});

it.each(['pending', 'speaking', 'paused'] as const)('does not take over a %s speech queue', key => {
  const { speech, radio, play } = fixture();
  speech[key] = true;
  expect(play()).toBe(false);
  radio.dispose();
  expect(speech.speak).not.toHaveBeenCalled();
  expect(speech.cancel).not.toHaveBeenCalled();
});

it('silences speech and radio static on mute, exit, and skip without advancing old subtitles', async () => {
  const source = { start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn() };
  const close = vi.fn(async () => {});
  vi.stubGlobal('AudioContext', class {
    close = close;
    createBuffer = () => ({ getChannelData: () => new Float32Array(3120) });
    createBufferSource = () => source;
  });
  const { speech, radio, play, end } = fixture();
  play();
  const stale = speech.speak.mock.calls[0][0].onend;
  play();
  stale?.();
  expect(source.start).toHaveBeenCalledTimes(2);
  setPlatformMuteReason('player', true);
  expect(source.stop).toHaveBeenCalledTimes(2);
  expect(speech.cancel).toHaveBeenCalledTimes(2);
  expect(play()).toBe(false);
  setPlatformMuteReason('player', false);
  play();
  speech.speak.mock.calls[2][0].onend?.();
  radio.stop();
  await Promise.resolve();
  expect(end).not.toHaveBeenCalled();
  play();
  radio.dispose();
  expect(close).toHaveBeenCalledTimes(1);
  expect(speech.cancel).toHaveBeenCalledTimes(3);
  expect(play()).toBe(false);
});
