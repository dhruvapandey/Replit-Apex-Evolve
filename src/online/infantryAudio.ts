import { isPlatformAudioMuted, subscribeToPlatformMute } from '../platformAudio';
import type { OnlineEvent } from './protocol';

/** Dry transients, mechanical clicks and short city reflections. All layers
 * draw different slices of the same locally generated noise bed. */
export function createInfantryAudio() {
  let output: { context: AudioContext; bus: GainNode; noise: AudioBuffer } | undefined;
  const unsubscribe = subscribeToPlatformMute(muted => {
    if (output) output.bus.gain.setTargetAtTime(muted ? 0 : 0.78, output.context.currentTime, 0.012);
  });
  function unlock() {
    if (!output) {
      if (typeof AudioContext === 'undefined') return;
      try {
        const context = new AudioContext();
        const bus = context.createGain();
        bus.gain.value = isPlatformAudioMuted() ? 0 : 0.78;
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.095;
        bus.connect(limiter).connect(context.destination);
        const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        output = { context, bus, noise };
      } catch { return; }
    }
    if (output.context.state === 'suspended') void output.context.resume();
  }
  function layer(hz: number, duration: number, level: number, delay = 0, pan = 0, q = 0.65) {
    if (!output || level < 0.002 || isPlatformAudioMuted()) return;
    const { context, bus, noise } = output;
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    const side = context.createStereoPanner();
    side.pan.value = pan;
    source.connect(filter).connect(gain).connect(side).connect(bus);
    source.start(start, Math.random(), duration);
  }
  function event(e: OnlineEvent, level: number, pan: number, local: boolean) {
    if (e.kind === 'shot' && e.weapon === 'bazooka') {
      // Heavy discharge followed by the fading rush of the motor.
      layer(140, 0.38, 3.7 * level, 0, pan, 1.3);
      layer(1950, 0.12, 0.72 * level, 0, pan);
      layer(530, 0.61, 1.6 * level, 0.035, pan);
      layer(2300, 0.82, 0.35 * level, 0.057, pan);
    } else if (e.kind === 'shot' && e.weapon === 'rifle' && e.suppressed) {
      // Muted discharge, no wall echo. The action is loudest to the shooter.
      layer(390, 0.089, 0.85 * level, 0, pan);
      layer(1500, 0.115, 0.15 * level, 0, pan);
      if (local) layer(2640, 0.037, 0.21, 0.047, 0.15, 2.2);
    } else if (e.kind === 'shot' && (e.weapon === 'rifle' || e.weapon === 'pistol')) {
      const rifle = e.weapon === 'rifle';
      layer(rifle ? 3700 : 5100, rifle ? 0.079 : 0.054, 0.64 * level, 0, pan);
      layer(rifle ? 170 : 295, rifle ? 0.235 : 0.158, 2.8 * level, 0.002, pan, 1.2);
      layer(rifle ? 890 : 1420, 0.32, 0.3 * level, 0.059, -0.35 * pan);
      if (local) layer(rifle ? 2310 : 3400, 0.042, 0.28, rifle ? 0.052 : 0.078, 0.15, 2.2);
    } else if (e.kind === 'shot' && e.weapon === 'knife') {
      // A brief cloth shift followed by a moving rush of air, not a gunshot.
      const sweep = local ? 0.33 : 0;
      layer(570, 0.16, 0.43 * level, 0, pan + sweep);
      layer(1600, 0.18, 0.29 * level, 0.055, pan + sweep);
      layer(3100, 0.145, 0.24 * level, 0.09, pan);
      layer(980, 0.24, 0.54 * level, 0.12, pan - sweep);
    } else if (e.kind === 'hurt') {
      if (e.weapon === 'knife') {
        layer(216, 0.19, 2.3 * level, 0.1, pan);
        layer(1420, 0.075, 0.36 * level, 0.1, pan);
        return;
      }
      if (local) {
        layer(2550, 0.05, 0.34, 0, 0, 2.8);
        if (e.headshot) layer(4450, 0.09, 0.46, 0.028, 0, 3);
      } else layer(230, 0.21, 2 * level);
    } else if (e.kind === 'impact') {
      layer(2100, 0.093, 0.3 * level, 0, pan);
    } else if (e.kind === 'flash' || e.kind === 'blast' || e.kind === 'breach') {
      layer(3100, 0.3, level, 0, pan);
      layer(176, 0.68, 2.6 * level, 0, pan);
    } else if (e.kind === 'smoke') layer(3600, 0.95, 0.3 * level, 0, pan);
    else if (e.kind === 'shot') layer(1000, 0.11, 0.48 * level, 0, pan);
  }
  return {
    unlock, event,
    alarm() {
      if (!output || isPlatformAudioMuted()) return;
      const { context, bus } = output;
      const start = context.currentTime;
      const siren = context.createOscillator(), gain = context.createGain();
      siren.type = 'triangle';
      siren.frequency.setValueAtTime(395, start);
      siren.frequency.exponentialRampToValueAtTime(1015, start + 0.54);
      siren.frequency.exponentialRampToValueAtTime(360, start + 1.45);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.085, start + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.45);
      siren.connect(gain).connect(bus);
      siren.start(start);
      siren.stop(start + 1.46);
    },
    drawKnife() {
      layer(950, 0.13, 0.39, 0, 0.19);
      layer(3600, 0.25, 0.23, 0.048, 0.21, 2.7);
    },
    latch() {
      layer(1340, 0.09, 0.39, 0, 0.16);
      layer(3240, 0.074, 0.25, 0.073, 0.13, 2.7);
    },
    footstep(pan: number, level: number) {
      layer(174, 0.22, 0.84 * level, 0, pan);
      layer(1800, 0.15, 0.077 * level, 0.018, pan);
    },
    close() {
      unsubscribe();
      if (output) void output.context.close();
      output = undefined;
    },
  };
}
