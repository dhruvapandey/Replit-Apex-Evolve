import { expect, it, vi } from 'vitest';
import { createCityAlarm, lockdownHorn } from './cityAlarm';

it('leaves a quiet gap after each lockdown blast and keeps the horn below clipping', () => {
  const pcm = lockdownHorn();
  const peak = (samples: Float32Array) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  expect(peak(pcm)).toBeLessThan(0.2);
  expect(peak(pcm.subarray(12000, 24000))).toBeGreaterThan(0.05);
  expect(peak(pcm.subarray(-2400))).toBe(0);
});

it('starts one horn, silences on pause and resumes at the same point with a hard stop', () => {
  const context = {
    currentTime: 5,
    createBuffer: () => ({ getChannelData: () => new Float32Array(48000) }),
    createBufferSource: vi.fn(() => ({
      context, start: vi.fn(), stop: vi.fn(), connect: () => ({ connect: vi.fn() }),
    })),
    createGain: () => ({ gain: {
      setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn(),
    } }),
  };
  const alarm = createCityAlarm(() => ({ context }) as unknown as GainNode);
  alarm(10);
  alarm(9.9);
  expect(context.createBufferSource).toHaveBeenCalledTimes(1);
  const first = context.createBufferSource.mock.results[0].value;
  expect(first.start).toHaveBeenCalledWith(5, 0);
  expect(first.stop).toHaveBeenCalledWith(15);
  context.currentTime = 8;
  alarm(0);
  expect(first.stop).toHaveBeenLastCalledWith(8.015);
  context.currentTime = 20;
  alarm(7);
  const resumed = context.createBufferSource.mock.results[1].value;
  expect(resumed.start).toHaveBeenCalledWith(20, 1);
  expect(resumed.stop).toHaveBeenCalledWith(27);
  context.currentTime = 27.1;
  alarm(0);
  expect(resumed.stop).toHaveBeenCalledTimes(1);
});
