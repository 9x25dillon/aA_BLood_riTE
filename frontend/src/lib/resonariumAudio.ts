// resonariumAudio.ts: the birth chart held as a chord, with the sky moving
// through it.
//
//  - Birth planets are still, quiet sine tones from the stored soundtrack.
//  - Planets in the sky glide along the same scale (lib/resonance), so two that
//    meet slow to a single tone and an opposition lands on the octave.
//  - A sky planet gets louder as it nears an aspect, and a bell marks each one.
//
// One bus on the shared AudioSession, like the Torus and Field instruments.
import { mulberry32, type SoundtrackSpec } from "@astra/core";
import { AudioSession, BUS_GAIN } from "./audioSession";
import type { FieldVoice } from "./natalField";
import { bellDecaySeconds, bellHz, droneHz } from "./resonance";

export const RESONARIUM_BUS = "resonarium";
const NATAL_GAIN = 0.045;
const SKY_GAIN = 0.075;
const BELL_GAIN = 0.16;
const FADE_S = 0.8;
/** Bells closer together than this turn into noise. */
const BELL_GAP_S = 0.3;

interface Voice { osc: OscillatorNode; gain: GainNode; hz: number; busyUntil: number }

export class ResonariumVoice {
  private master: GainNode;
  private sky = new Map<string, Voice>();
  private oscs: OscillatorNode[] = [];
  private wave: PeriodicWave;
  private rand: () => number;
  private lastBell = -1;
  private stopped = false;

  private constructor(private session: AudioSession, spec: SoundtrackSpec, natal: readonly FieldVoice[]) {
    const ctx = session.context;
    this.rand = mulberry32(spec.seed32);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(session.bus(RESONARIUM_BUS));
    // A little second harmonic, so an opposition's exact octave can be heard.
    this.wave = ctx.createPeriodicWave(new Float32Array(3), new Float32Array([0, 1, 0.35]));
    for (const v of natal) this.voice(v.hz, NATAL_GAIN * v.gain);
  }

  private voice(hz: number, level: number, wave?: PeriodicWave): Voice {
    const ctx = this.session.context;
    const osc = ctx.createOscillator();
    if (wave) osc.setPeriodicWave(wave); else osc.type = "sine";
    osc.frequency.value = hz;
    const gain = ctx.createGain();
    gain.gain.value = level;
    osc.connect(gain).connect(this.master);
    osc.start();
    this.oscs.push(osc);
    return { osc, gain, hz, busyUntil: 0 };
  }

  /** Call from a tap: browsers block sound that starts any other way. */
  static async start(spec: SoundtrackSpec, natal: readonly FieldVoice[]): Promise<ResonariumVoice | null> {
    const session = await AudioSession.acquire(spec.binaural);
    if (!session) return null;
    const v = new ResonariumVoice(session, spec, natal);
    const t = session.now();
    v.master.gain.setValueAtTime(0, t);
    v.master.gain.linearRampToValueAtTime(1, t + FADE_S);
    session.fadeBus(RESONARIUM_BUS, BUS_GAIN, FADE_S);
    return v;
  }

  /** Where the sky is now. `closeness` is 0..1; a planet left out goes silent. */
  setSky(bodies: readonly { key: string; lon: number; closeness: number }[]): void {
    if (this.stopped) return;
    const t = this.session.now();
    for (const b of bodies) {
      const hz = droneHz(b.lon);
      let v = this.sky.get(b.key);
      if (!v) this.sky.set(b.key, v = this.voice(hz, 0, this.wave));
      if (t < v.busyUntil) continue;
      const level = SKY_GAIN * (0.22 + 0.78 * b.closeness);
      // The scale starts over at 0 degrees Aries, two octaves down. Dip under
      // that jump, or it is heard as a siren.
      if (Math.abs(Math.log2(hz / v.hz)) > 1) {
        v.gain.gain.cancelScheduledValues(t);
        v.gain.gain.setTargetAtTime(0, t, 0.03);
        v.osc.frequency.cancelScheduledValues(t);
        v.osc.frequency.setValueAtTime(hz, t + 0.15);
        v.gain.gain.setTargetAtTime(level, t + 0.18, 0.2);
        v.busyUntil = t + 0.4;
      } else {
        v.osc.frequency.setTargetAtTime(hz, t, 0.06);
        v.gain.gain.setTargetAtTime(level, t, 0.15);
      }
      v.hz = hz;
    }
    for (const [key, v] of this.sky) {
      if (!bodies.some((b) => b.key === key)) v.gain.gain.setTargetAtTime(0, t, 0.15);
    }
  }

  /** Strike the bell for an exact aspect. Its pitch is the aspect's angle. */
  ring(angle: number): void {
    const ctx = this.session.context;
    const t = ctx.currentTime;
    if (this.stopped || t - this.lastBell < BELL_GAP_S) return;
    this.lastBell = t;
    const decay = bellDecaySeconds(angle) * 1.4;
    const detune = (this.rand() * 2 - 1) * 7;
    for (const [mult, amp] of [[1, 1], [2, 0.4], [3, 0.18]]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = bellHz(angle) * mult;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(BELL_GAIN * amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay / mult);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + decay + 0.05);
      osc.onended = () => g.disconnect();
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.session.now();
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, FADE_S / 6);
    await new Promise((r) => setTimeout(r, FADE_S * 1000));
    for (const o of this.oscs) o.stop();
    await this.session.release(RESONARIUM_BUS);
  }
}
