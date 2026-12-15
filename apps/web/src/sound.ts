import type { BattleEvent, BattleSimulation } from '@battlelab/simulation-core';
import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import { isArenaPulse, type CameraController } from '@battlelab/renderer';

const sounds = [
  'footstep_grass_000',
  'footstep_grass_001',
  'impactMetal_medium_000',
  'impactPlate_light_000',
  'impactWood_heavy_000',
  'impactPlank_medium_000',
];
export const MAX_VOICES = 12;
export function spatialMix(dx: number, dy: number, dz: number, yaw: number) {
  const distance = Math.hypot(dx, dy, dz);
  return {
    level: 18 / (18 + distance),
    pan: Math.min(1, Math.max(-1, (-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / Math.max(1, distance))),
  };
}
export class Sound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private pool = new Set<AudioScheduledSourceNode>();
  private buffers: AudioBuffer[] = [];
  private lastBeat = -1;
  private lastVolley = 0;
  private enabled = false;
  private running = false;
  private button = document.querySelector<HTMLButtonElement>('#sound')!;
  private volume = document.querySelector<HTMLInputElement>('#volume')!;
  constructor() {
    this.volume.oninput = () => {
      if (this.master) this.master.gain.value = this.volume.valueAsNumber;
    };
    this.button.onclick = async () => {
      if (this.enabled) {
        this.enabled = false;
        this.stop();
        this.label();
        return;
      }
      try {
        this.button.disabled = true;
        const ctx = (this.ctx ??= new AudioContext());
        await ctx.resume();
        if (!this.master) {
          this.master = ctx.createGain();
          this.master.connect(ctx.destination);
          this.master.gain.value = this.volume.valueAsNumber;
        }
        if (!this.buffers.length) {
          this.buffers = await Promise.all(
            sounds.map(async (name) => {
              const response = await fetch(new URL('audio/' + name + '.mp3', document.baseURI));
              if (!response.ok) throw Error('Missing audio');
              return ctx.decodeAudioData(await response.arrayBuffer());
            }),
          );
          // A filtered noise loop gives a quiet wind bed without a long audio download.
          const wind = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
          const data = wind.getChannelData(0);
          let value = 0;
          for (let i = 0; i < data.length; i++)
            data[i] = value = 0.978 * value + 0.022 * (Math.random() * 2 - 1);
          this.buffers.push(wind);
        }
        this.enabled = true;
        this.play(this.running);
        this.label();
      } catch {
        this.stop();
        this.enabled = false;
        this.button.textContent = 'Sound unavailable';
      } finally {
        this.button.disabled = false;
      }
    };
  }
  private label() {
    this.button.textContent = this.enabled ? 'Mute' : 'Sound';
    this.button.setAttribute('aria-pressed', String(this.enabled));
  }
  private stop() {
    this.lastBeat = -1;
    this.lastVolley = 0;
    for (const source of this.pool) source.stop();
    this.pool.clear();
  }
  play(running: boolean) {
    this.running = running;
    this.stop();
    if (running && this.enabled) this.start(6, 0.48, 0, 1);
  }
  private start(id: number, level: number, pan: number, rate: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.pool.size >= MAX_VOICES) return;
    const gain = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    stereo.pan.value = pan;
    gain.gain.value = level;
    let source: AudioScheduledSourceNode;
    if (id === 8) {
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(740, ctx.currentTime);
      ping.frequency.exponentialRampToValueAtTime(310, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(level, ctx.currentTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
      source = ping;
    } else if (id === 7) {
      const horn = ctx.createOscillator();
      horn.type = 'triangle';
      horn.frequency.value = 147;
      horn.frequency.setValueAtTime(196, ctx.currentTime + 0.28);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.4);
      source = horn;
    } else {
      const clip = ctx.createBufferSource();
      clip.buffer = this.buffers[id];
      clip.loop = id === 6;
      clip.playbackRate.value = rate;
      source = clip;
    }
    source.connect(gain).connect(stereo).connect(this.master);
    source.onended = () => {
      this.pool.delete(source);
      source.disconnect();
      gain.disconnect();
      stereo.disconnect();
    };
    this.pool.add(source);
    source.start();
    if (id === 7) source.stop(ctx.currentTime + 1.4);
    if (id === 8) source.stop(ctx.currentTime + 0.15);
  }
  update(sim: BattleSimulation, events: BattleEvent[], camera: CameraController) {
    if (!this.running || !this.enabled) return;
    const { position, yaw } = camera;
    const cue = (id: number, x: number, z: number, level: number, rate: number) => {
      const { level: attenuation, pan } = spatialMix(
        x - position.x,
        sim.terrain.getHeight(x, z) - position.y,
        z - position.z,
        yaw,
      );
      this.start(id, level * attenuation, pan, rate);
    };
    for (const e of events) {
      if (e.type === 'impact' || e.type === 'breach') cue(4, e.x, e.z, 0.8, 0.58);
      if (e.type === 'charge' || e.type === 'rally') cue(7, e.x, e.z, 0.44, 1);
    }
    const beat = Math.floor(sim.tick / 7);
    if (beat === this.lastBeat) return;
    this.lastBeat = beat;
    const nearest = sim.formations
      .filter((f) => f.aliveCount > 0)
      .sort(
        (a, b) =>
          Math.hypot(a.centroidX - position.x, a.centroidZ - position.z) -
          Math.hypot(b.centroidX - position.x, b.centroidZ - position.z),
      );
    for (const f of nearest.slice(0, 3)) {
      const clip = sim.animLive[f.startAgentIdx * 4];
      if (f.engagedCount > 0 && UNIT_CATALOG[f.unitType].visual.weapon === 'pulse')
        cue(8, f.centroidX, f.centroidZ, 0.23, 1);
      else if (f.engagedCount > 0)
        cue(2 + ((beat + f.index) % 2), f.centroidX, f.centroidZ, 0.55, 0.8 + ((beat + f.index) % 5) * 0.09);
      else if (clip === 1 || clip === 2 || clip === 6)
        cue((beat + f.index) % 2, f.centroidX, f.centroidZ, 0.55, 0.83 + ((0.09 * f.index) % 0.32));
    }
    if (sim.projCount > this.lastVolley) {
      const i = (sim.projCount - 1) * 3;
      if (isArenaPulse(sim, sim.projCount - 1)) cue(8, sim.projPos[i], sim.projPos[i + 2], 0.36, 1);
      else cue(5, sim.projPos[i], sim.projPos[i + 2], 0.56, 1.7);
    }
    this.lastVolley = sim.projCount;
  }
}
