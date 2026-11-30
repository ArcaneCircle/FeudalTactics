import upgrade from "@assets/sounds/upgrade.mp3";
import setup from "@assets/sounds/setup.mp3";
import metalhit from "@assets/sounds/metalhit.mp3";
import whoosh from "@assets/sounds/whoosh.mp3";
import click from "@assets/sounds/click.mp3";
import WLTK from "@assets/sounds/WLTK.mp3";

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
};

export { Sound };
export type { SoundName };
