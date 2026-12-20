// Two pairs of propellers at slightly different RPM, with air buffeting
// around the blades. Bake the sound once, then spatialize the loop live.
function rotorLoop(context: BaseAudioContext) {
  const rate = 24000;
  const buffer = context.createBuffer(1, rate * 2, rate);
  const samples = buffer.getChannelData(0);
  const tau = Math.PI * 2;
  let seed = 17, wind = 0, low = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const a = tau * 148 * t + 1.1 * Math.sin(tau * 2 * t);
    const b = tau * 155 * t + 0.8 * Math.sin(tau * 3.5 * t);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    wind += 0.38 * (seed / 2147483648 - 1 - wind);
    low += 0.06 * (wind - low);
    const wash = (wind - low) * (0.9 + 0.37 * Math.sin(a) + 0.35 * Math.sin(b));
    const motors = 0.34 * (Math.sin(a) + Math.sin(b)) + 0.22 * Math.sin(a * 2)
      + 0.16 * Math.sin(b * 2) + 0.1 * Math.sin(a * 6) + 0.08 * Math.sin(b * 7);
    samples[i] = motors + wash * Math.min(1, i / 64, (samples.length - 1 - i) / 64);
  }
  return buffer;
}

export function createRotorAudio(output: () => GainNode | null | undefined) {
  let buffer: AudioBuffer | undefined;
  let active: { source: AudioBufferSourceNode; gain: GainNode; side: StereoPannerNode } | undefined;
  return (distance = Infinity, pan = 0, tracking = false) => {
    const bus = output();
    if (!bus) return;
    const { context } = bus;
    const now = context.currentTime;
    if (distance >= 80) {
      if (active) {
        active.gain.gain.setTargetAtTime(0, now, 0.013);
        active.source.stop(now + 0.08);
        active = undefined;
      }
      return;
    }
    if (!active) {
      const source = context.createBufferSource();
      const gain = context.createGain();
      const side = context.createStereoPanner();
      source.buffer = buffer ??= rotorLoop(context);
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(side).connect(bus);
      source.start(now);
      active = { source, gain, side };
    }
    const proximity = 1 - distance / 80;
    active.gain.gain.setTargetAtTime(0.145 * proximity ** 2.3, now, 0.068);
    active.side.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.045);
    active.source.playbackRate.setTargetAtTime(0.92 + 0.09 * proximity + (tracking ? 0.11 : 0), now, 0.12);
  };
}
