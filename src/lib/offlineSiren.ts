// Offline Web Audio API warning siren synthesizer (zero external audio files needed)
let activeCtx: AudioContext | null = null;
let stopTimer: number | null = null;

export function playOfflineSiren(durationMs = 3500): void {
  stopOfflineSiren();
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeCtx = ctx;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    gain.gain.value = 0.08;

    const now = ctx.currentTime;
    const cycles = Math.max(1, Math.floor(durationMs / 700));
    osc.frequency.setValueAtTime(520, now);
    for (let i = 0; i < cycles; i++) {
      osc.frequency.linearRampToValueAtTime(980, now + i * 0.7 + 0.35);
      osc.frequency.linearRampToValueAtTime(520, now + (i + 1) * 0.7);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000);

    stopTimer = window.setTimeout(() => stopOfflineSiren(), durationMs + 100);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function stopOfflineSiren(): void {
  if (stopTimer !== null) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (activeCtx) {
    void activeCtx.close().catch(() => {});
    activeCtx = null;
  }
}
