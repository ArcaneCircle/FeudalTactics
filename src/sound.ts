import upgrade from "@assets/sounds/upgrade.mp3";
import setup from "@assets/sounds/setup.mp3";
import metalhit from "@assets/sounds/metalhit.mp3";
import whoosh from "@assets/sounds/whoosh.mp3";
import click from "@assets/sounds/click.mp3";
import WLTK from "@assets/sounds/WLTK.mp3";
import march from "@assets/sounds/march.mp3";

const FILES = { upgrade, setup, metalhit, whoosh, click, WLTK };

type SoundName = keyof typeof FILES;

const Sound = {
  _elements: new Map<SoundName, HTMLAudioElement>(),

  play(name: SoundName): void {
    let audio = Sound._elements.get(name);
    if (audio == null) {
      audio = new Audio(FILES[name]);
      Sound._elements.set(name, audio);
    }
    audio.currentTime = 0;
    audio.play().catch(() => {});
  },

  _musicCtx: null as AudioContext | null,
  _musicBuffer: null as AudioBuffer | null,
  _musicSource: null as AudioBufferSourceNode | null,
  _musicGain: null as GainNode | null,
  _musicWanted: false,
  _musicStarting: null as Promise<void> | null,

  playMusic(): Promise<void> {
    Sound._musicWanted = true;
    if (Sound._musicSource != null) return Promise.resolve();
    if (Sound._musicStarting != null) return Sound._musicStarting;
    const started: Promise<void> = Sound._prepareMusic().then(async () => {
      Sound._musicStarting = null;
      if (Sound._musicWanted) await Sound._playMusicSource();
    });
    Sound._musicStarting = started;
    return started;
  },

  _musicAwake(): boolean {
    return Sound._musicCtx?.state === "running";
  },

  async _prepareMusic(): Promise<void> {
    let ctx = Sound._musicCtx;
    if (ctx == null) {
      ctx = new AudioContext();
      Sound._musicCtx = ctx;
      Sound._musicGain = ctx.createGain();
      Sound._musicGain.gain.value = 0.2;
      Sound._musicGain.connect(ctx.destination);
    }
    if (Sound._musicBuffer == null) {
      const bytes = await (await fetch(march)).arrayBuffer();
      Sound._musicBuffer = await ctx.decodeAudioData(bytes);
    }
  },

  async _playMusicSource(): Promise<void> {
    const ctx = Sound._musicCtx as AudioContext;
    if (!Sound._musicAwake()) await ctx.resume().catch(() => {});
    if (!Sound._musicWanted || Sound._musicSource != null) return;
    if (!Sound._musicAwake()) return;
    const source = ctx.createBufferSource();
    source.buffer = Sound._musicBuffer as AudioBuffer;
    source.loop = true;
    source.connect(Sound._musicGain as GainNode);
    source.start();
    Sound._musicSource = source;
  },

  stopMusic(): void {
    Sound._musicWanted = false;
    Sound._musicSource?.stop();
    Sound._musicSource = null;
  },
};

export { Sound };
export type { SoundName };
