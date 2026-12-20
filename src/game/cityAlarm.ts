// One two-second cycle of a mechanical lockdown horn. The short gaps let
// footsteps and gunfire cut through. Reflections are inside the cycle so
// they can't ring out after the alert ends.
const CYCLE = 2;
const RATE = 24000;

export function lockdownHorn() {
  const pcm = new Float32Array(CYCLE * RATE);
  const tau = 2 * Math.PI;
  let rotor = 0, grit = 0, seed = 91;
  for (let i = 0; i < 1.4 * RATE; i++) {
    const t = i / RATE;
    // A relay snaps shut, then a vibrating diaphragm locks into a coarse,
    // almost constant buzz. Keep the pitch steady, including at release.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grit += 0.48 * (seed / 2147483648 - 1 - grit);
    const chatter = Math.sin(tau * 37 * t);
    rotor += tau * (316 + 1.8 * chatter + 6 * grit) / RATE;
    const reed = Math.sin(rotor) + 0.46 * Math.sin(2 * rotor + 0.6)
      + 0.38 * Math.sin(3 * rotor) + 0.23 * Math.sin(5 * rotor + 0.2);
    const rattle = Math.sin(1.019 * rotor) + 0.44 * Math.sin(3.048 * rotor);
    const horn = Math.tanh(1.65 * (reed + 0.31 * rattle + 0.11 * grit));
    const envelope = (1 - Math.exp(-t / 0.019)) * Math.max(0, Math.min(1, (1.4 - t) / 0.075));
    const relay = grit * Math.exp(-t / 0.015) + 0.42 * Math.sin(tau * 108 * t) * Math.exp(-t / 0.048);
    pcm[i] = 0.087 * (envelope * horn * (0.92 + 0.08 * chatter) + relay);
  }
  // Work backwards so each wall reflects the dry signal just once.
  for (let i = pcm.length - 1; i >= 0; i--) {
    pcm[i] += 0.25 * (pcm[i - 2231] ?? 0) + 0.14 * (pcm[i - 5107] ?? 0) + 0.07 * (pcm[i - 10313] ?? 0);
  }
  return pcm;
}

/** Use the game's existing mute/limiter bus. The audio clock owns the hard
 * stop even if frames stall; resuming from pause only plays the time left. */
export function createCityAlarm(output: () => GainNode | null | undefined) {
  let buffer: AudioBuffer | undefined;
  let active: { source: AudioBufferSourceNode; gain: GainNode; deadline: number } | undefined;
  return (remaining: number) => {
    if (remaining <= 0) {
      if (!active) return;
      const { source, gain, deadline } = active;
      const now = source.context.currentTime;
      if (now < deadline) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0, now, 0.003);
        source.stop(Math.min(deadline, now + 0.015));
      }
      active = undefined;
      return;
    }
    if (active) return;
    const bus = output();
    if (!bus) return;
    const context = bus.context;
    if (!buffer) {
      const pcm = lockdownHorn();
      buffer = context.createBuffer(1, pcm.length, RATE);
      buffer.getChannelData(0).set(pcm);
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain).connect(bus);
    const now = context.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.005);
    source.start(now, (CYCLE - remaining % CYCLE) % CYCLE);
    source.stop(now + remaining);
    active = { source, gain, deadline: now + remaining };
  };
}
