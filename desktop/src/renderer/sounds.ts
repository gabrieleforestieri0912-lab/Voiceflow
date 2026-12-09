// Suoni brevi generati al volo (nessun file audio da distribuire).
let ctx: AudioContext | null = null;

const NOTES = { start: [660, 880], stop: [880, 660], cancel: [440, 330] } as const;

export function playCue(kind: keyof typeof NOTES) {
  try {
    ctx ??= new AudioContext();
    NOTES[kind].forEach((freq, i) => {
      const t = ctx!.currentTime + i * 0.07;
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    });
  } catch {
    // nessuna uscita audio: la dettatura funziona lo stesso
  }
}
