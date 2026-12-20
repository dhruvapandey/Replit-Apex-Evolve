import { isPlatformAudioMuted, subscribeToPlatformMute } from '../platformAudio';

function commanderVoice(voices: SpeechSynthesisVoice[]) {
  // Avoid remote synthesis and the novelty voices bundled with some systems.
  const english = voices.filter(v => v.localService && /^en([-_]|$)/i.test(v.lang));
  return english.find(v => /\b(Rishi|Ravi)\b/i.test(v.name))
    ?? english.find(v => /^en[-_]IN$/i.test(v.lang))
    ?? english.find(v => /\b(Daniel|George|David)\b/i.test(v.name))
    ?? english.find(v => v.default)
    ?? english.find(v => /^en[-_]GB$/i.test(v.lang))
    ?? english.find(v => /\b(Samantha|Karen|Tessa|Moira|Zira)\b/i.test(v.name))
    ?? english.find(v => !/^(Bells|Boing|Bad News|Good News|Bubbles|Zarvox|Trinoids|Organ|Cellos|Whisper|Bahh)$/i.test(v.name));
}

// Push-to-talk switch and a brief burst of band-limited radio static.
function squelch(context: AudioContext) {
  const rate = 24000;
  const buffer = context.createBuffer(1, 3120, rate);
  const samples = buffer.getChannelData(0);
  let hiss = 0, low = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    hiss += 0.55 * (Math.random() * 2 - 1 - hiss);
    low += 0.11 * (hiss - low);
    const click = 0.26 * Math.exp(-t / 0.005);
    const tail = 0.07 * Math.exp(-t / 0.06) + 0.11 * Math.exp(-Math.abs(t - 0.041) / 0.002);
    samples[i] = (hiss - low) * (click + tail) * Math.min(1, (samples.length - i) / 180);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return source;
}

export function createBriefingRadio() {
  let audio: AudioContext | undefined;
  let click: AudioBufferSourceNode | undefined;
  let line: SpeechSynthesisUtterance | undefined;
  let disposed = false;
  let revision = 0;
  // Browsers can populate this list asynchronously. Prime it before the first cue.
  let speech: SpeechSynthesis | undefined;
  try {
    speech = globalThis.speechSynthesis;
    speech?.getVoices();
  } catch { speech = undefined; }

  function stop() {
    revision++;
    click?.stop();
    click?.disconnect();
    click = undefined;
    if (!line) return;
    line.onend = line.onerror = null;
    line = undefined;
    speech?.cancel();
  }

  const unsubscribe = subscribeToPlatformMute(muted => { if (muted) stop(); });

  function transmit(text: string, onEnd: () => void) {
    stop();
    // cancel() is global to the page. Never take over a busy speech queue.
    if (disposed || !text.trim() || isPlatformAudioMuted() || speech?.speaking || speech?.pending || speech?.paused) return false;
    try {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
      click = squelch(audio);
    } catch { /* Speech and subtitles work without Web Audio. */ }

    if (!speech || typeof SpeechSynthesisUtterance === 'undefined') return false;
    try {
      const voice = commanderVoice(speech.getVoices());
      if (!voice) return false;
      const cue = revision;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.pitch = 0.93;
      utterance.rate = 1;
      utterance.volume = 0.9;
      utterance.onend = utterance.onerror = () => {
        if (line !== utterance) return;
        line = undefined;
        queueMicrotask(() => { if (cue === revision) onEnd(); });
      };
      line = utterance;
      speech.speak(utterance);
      return true;
    } catch {
      line = undefined;
      return false;
    }
  }

  return {
    transmit, stop,
    dispose() {
      disposed = true;
      unsubscribe();
      stop();
      if (audio) void audio.close().catch(() => {});
      audio = undefined;
    },
  };
}
