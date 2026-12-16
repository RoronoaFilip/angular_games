import { Injectable } from '@angular/core';

export type SpaceSound = 'fire' | 'hit' | 'damage' | 'pickup' | 'boss' | 'bossDown';

interface Tone {
  frequency: number;
  endFrequency: number;
  duration: number;
  volume: number;
  type: OscillatorType;
}

@Injectable({ providedIn: 'root' })
export class SpaceAudioService {
  enabled = true;
  volume = 0.5;
  private context: AudioContext | null = null;
  private lastFireAt = 0;
  private lastHitAt = 0;

  toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) this.prime();
    return this.enabled;
  }

  prime(): void {
    if (!this.enabled || typeof window === 'undefined' || !window.AudioContext) return;
    this.context ??= new window.AudioContext();
    if (this.context.state === 'suspended') void this.context.resume();
  }

  play(sound: SpaceSound): void {
    if (!this.enabled) return;
    this.prime();
    if (!this.context || this.volume <= 0) return;

    const now = this.context.currentTime;
    if (sound === 'fire' && now - this.lastFireAt < 0.09) return;
    if (sound === 'hit' && now - this.lastHitAt < 0.045) return;
    if (sound === 'fire') this.lastFireAt = now;
    if (sound === 'hit') this.lastHitAt = now;

    const tones: Record<SpaceSound, Tone[]> = {
      fire: [ { frequency: 660, endFrequency: 300, duration: .055, volume: .024, type: 'triangle' } ],
      hit: [ { frequency: 190, endFrequency: 76, duration: .12, volume: .07, type: 'square' } ],
      damage: [ { frequency: 150, endFrequency: 48, duration: .34, volume: .12, type: 'sawtooth' } ],
      pickup: [
        { frequency: 523, endFrequency: 660, duration: .12, volume: .075, type: 'triangle' },
        { frequency: 784, endFrequency: 1047, duration: .22, volume: .065, type: 'sine' },
      ],
      boss: [
        { frequency: 110, endFrequency: 92, duration: .35, volume: .11, type: 'sawtooth' },
        { frequency: 164, endFrequency: 138, duration: .42, volume: .07, type: 'square' },
      ],
      bossDown: [
        { frequency: 392, endFrequency: 523, duration: .16, volume: .08, type: 'triangle' },
        { frequency: 587, endFrequency: 784, duration: .28, volume: .08, type: 'sine' },
        { frequency: 784, endFrequency: 1047, duration: .38, volume: .06, type: 'triangle' },
      ],
    };

    let offset = 0;
    for (const tone of tones[sound]) {
      this.playTone(tone, now + offset);
      offset += sound === 'pickup' || sound === 'bossDown' ? .075 : .11;
    }
  }

  private playTone(tone: Tone, startAt: number): void {
    const context = this.context;
    if (!context) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = tone.type;
    oscillator.frequency.setValueAtTime(tone.frequency, startAt);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, tone.endFrequency), startAt + tone.duration);
    gain.gain.setValueAtTime(.0001, startAt);
    gain.gain.linearRampToValueAtTime(tone.volume * this.volume * 2, startAt + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, startAt + tone.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + tone.duration + .015);
  }
}
