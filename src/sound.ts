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

  _music: null as HTMLAudioElement | null,

  playMusic(): void {
    if (Sound._music == null) {
      Sound._music = new Audio(march);
      Sound._music.loop = true;
      Sound._music.volume = 0.4;
    }
    if (!Sound._music.paused) return;
    Sound._music.currentTime = 0;
    Sound._music.play().catch(() => {});
  },

  stopMusic(): void {
    Sound._music?.pause();
  },
};

export { Sound };
export type { SoundName };
