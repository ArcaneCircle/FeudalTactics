# Feudal Tactics (webxdc port)

A webxdc port of [Feudal Tactics](https://github.com/Sesu8642/FeudalTactics):
a small medieval strategy game on a random hex island,
with rules inspired by Sean O'Connor's _Slay_.

The rules, map generation and enemy AI are taken from the original
GPL-3.0-or-later Java source and reimplemented to run in a browser.

This port adds enhanced graphics and extra features:
a list of challenges shared in the chat,
and a daily challenge.

## Controls

| Action                                     | Touch / mouse                                        | Keyboard               |
| ------------------------------------------ | ---------------------------------------------------- | ---------------------- |
| Select kingdom / pick up / place / conquer | tap a tile (tap a second time on a stack to combine) | —                      |
| Buy peasant                                | person button, or right-click, or long-press         | `1`                    |
| Buy tower                                  | tower button, or middle-click                        | `2`                    |
| End turn                                   | arrow button                                         | `e`                    |
| Undo                                       | arrow-left button                                    | `Ctrl+Z` / `Backspace` |
| Pan / zoom                                 | drag / pinch or wheel                                | —                      |

## Credits

The digits 1-4 drawn on top of the protection shield (`assets/sheets/16x16.png`,
frames 1-4) are taken from
[Toen's Medieval Strategy Sprite Pack v.1.0 (16x16)](https://opengameart.org/content/toens-medieval-strategy-sprite-pack-v10-16x16)
by [Toen](https://opengameart.org/users/toen) (Andre Mari Coppola),
licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The sound effects are taken from [Unciv](https://github.com/yairm210/unciv).
The files used here, and the terms they arrive under:

| File           | Used for                               | Source and licence                                                                                                                   |
| -------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `upgrade.mp3`  | combining two units                    | [Level up](https://freesound.org/people/Marregheriti/sounds/266100/) by Marregheriti — CC0                                           |
| `setup.mp3`    | placing a tower                        | [Tank reload](https://freesound.org/people/KieranKeegan/sounds/418882/) by KieranKeegan — CC0                                        |
| `metalhit.mp3` | placing a unit, taking a defended tile | [wpn 1 generic](https://freesound.org/people/SlavicMagic/sounds/446016/) by SlavicMagic — CC0                                        |
| `whoosh.mp3`   | taking an empty tile                   | [fast simple chop 1](https://freesound.org/people/dave.des/sounds/127196/) by dave.dev — CC0                                         |
| `click.mp3`    | pressing a button                      | [Soft two-fingered snap](https://freesound.org/people/EathanMarkson/sounds/388958/) by EathanMarkson — CC0                           |
| `WLTK.mp3`     | winning a game                         | [Jingle_Achievement](https://freesound.org/people/LittleRobotSoundFactory/sounds/270404/) by LittleRobotSoundFactory — **CC BY 4.0** |
| `march.mp3`    | background music on the menus          | [battle-march action loop](https://freesound.org/people/haydensayshi123/sounds/138681/) by haydensayshi123 — CC0                     |
