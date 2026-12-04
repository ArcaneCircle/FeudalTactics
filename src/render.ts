// Feudal Tactics — webxdc port: map renderer.
// Port of de.sesu8642.feudaltactics.renderer (MapRenderer, GameStateConverter,
// TextureAtlasHelper) from https://github.com/Sesu8642/FeudalTactics
// GPL-3.0-or-later.

import {
  HEX_OUTER_RADIUS,
  HEXTILE_WIDTH,
  HEXTILE_HEIGHT,
  HexMapHelper,
  GameStateHelper,
  InputValidationHelper,
  UNITS,
} from "./core";
import type { Content, HexCoords, GameState, Tile } from "./core";
import sheet16 from "@assets/sheets/16x16.png";
import sheet64x55 from "@assets/sheets/64x55.png";
import sheet64x64 from "@assets/sheets/64x64.png";
import sheet128x128 from "@assets/sheets/128x128.png";

interface Point {
  x: number;
  y: number;
}

interface DrawTile {
  mapCoords: Point;
  color: number | null;
  darken: boolean;
  [beach: string]: Point | number | null | boolean | undefined;
}

interface PlacedSprite {
  name: string;
  pos: Point;
}

interface ProtectionBadge {
  x: number;
  y: number;
  level: number;
  darken: boolean;
}

type Loop = Point[] & { inward: Point[] };

interface RenderItems {
  tiles: Map<string, DrawTile>;
  protectionBadges: Map<number, ProtectionBadge>;
  nonAnimatedContents: Map<string, PlacedSprite>;
  darkenedNonAnimatedContents: Map<string, PlacedSprite>;
  animatedContents: Map<string, PlacedSprite>;
  darkenedAnimatedContents: Map<string, PlacedSprite>;
  semitransparentGraveStones: Map<string, { pos: Point; darken: boolean }>;
  semitransparentOakTrees: Point[];
  semitransparentPalmTrees: Point[];
  whiteLineLoops: Loop[];
  redLineStartPoints: Point[];
  redLineEndPoints: Point[];
  darkenBeaches: boolean;
}

interface SpriteRegion {
  image: HTMLImageElement;
  x: number;
  y: number;
  w: number;
  h: number;
}

const PLAYER_COLOR_PALETTE = [
  [17, 70, 45],
  [0, 129, 0],
  [177, 188, 41],
  [156, 119, 21],
  [108, 70, 39],
  [220, 220, 220],
];
const PLAYER_COLOR_CSS = PLAYER_COLOR_PALETTE.map(
  (c) => `rgb(${c[0]},${c[1]},${c[2]})`,
);

const WATER_TILE_SIZE = 12;
const MAX_ZOOM_OUT = 2.5;
const BADGE_SIZE = 3;
const BADGE_DIGIT_SCALE = 0.8;
const BADGE_INSET_X = -0.6;
const BADGE_INSET_Y = 0.4;
const BADGE_DARKENED_OPACITY = 0.65;
const LINE_EXTENSION = 0.14;
const TILE_CONTENT_OFFSET_Y = HEXTILE_HEIGHT * -0.075;

interface InkBox {
  x: number;
  y: number;
  w: number;
  h: number;
  image?: HTMLImageElement;
}

const spriteInkCache = new Map<string, InkBox>();
function spriteInk(sp: InkBox): InkBox {
  const key = sp.w + "x" + sp.h + "@" + sp.x + "," + sp.y;
  const hit = spriteInkCache.get(key);
  if (hit !== undefined) return hit;
  const c = document.createElement("canvas");
  c.width = sp.w;
  c.height = sp.h;
  const cx = c.getContext("2d", {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  cx.drawImage(
    sp.image as HTMLImageElement,
    sp.x,
    sp.y,
    sp.w,
    sp.h,
    0,
    0,
    sp.w,
    sp.h,
  );
  const data = cx.getImageData(0, 0, sp.w, sp.h).data;
  let x0 = sp.w,
    y0 = sp.h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < sp.h; y++) {
    for (let x = 0; x < sp.w; x++) {
      if (data[(y * sp.w + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  const ink = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  spriteInkCache.set(key, ink);
  return ink;
}

const SHEETS: Record<
  string,
  { url: string; cellWidth: number; cellHeight: number }
> = {
  "64x55": { url: sheet64x55, cellWidth: 64, cellHeight: 55 },
  "64x64": { url: sheet64x64, cellWidth: 64, cellHeight: 64 },
  "128x128": { url: sheet128x128, cellWidth: 128, cellHeight: 128 },
  "16x16": { url: sheet16, cellWidth: 16, cellHeight: 16 },
};

const SPRITES: Record<
  string,
  { sheet: string; index: number; frames: number }
> = {
  peasant: { sheet: "64x55", index: 0, frames: 2 },
  spearman: { sheet: "64x55", index: 2, frames: 2 },
  knight: { sheet: "64x55", index: 4, frames: 2 },
  baron: { sheet: "64x55", index: 6, frames: 2 },
  capital: { sheet: "64x55", index: 8, frames: 1 },
  capital_flag: { sheet: "64x55", index: 13, frames: 1 },
  tower: { sheet: "64x55", index: 9, frames: 1 },
  gravestone: { sheet: "64x55", index: 10, frames: 1 },
  tree: { sheet: "64x55", index: 11, frames: 1 },
  palm_tree: { sheet: "64x55", index: 12, frames: 1 },
  tile_bw: { sheet: "64x64", index: 0, frames: 1 },
  water: { sheet: "64x64", index: 1, frames: 2 },
  beach_sand: { sheet: "64x64", index: 3, frames: 2 },
  beach_water: { sheet: "128x128", index: 0, frames: 2 },
  shield: { sheet: "16x16", index: 0, frames: 1 },
  digit1: { sheet: "16x16", index: 1, frames: 1 },
  digit2: { sheet: "16x16", index: 2, frames: 1 },
  digit3: { sheet: "16x16", index: 3, frames: 1 },
  digit4: { sheet: "16x16", index: 4, frames: 1 },
  peasant_icon: { sheet: "64x55", index: 0, frames: 1 },
  tower_icon: { sheet: "64x55", index: 9, frames: 1 },
  endturn_icon: { sheet: "64x64", index: 5, frames: 1 },
  undo_icon: { sheet: "64x64", index: 6, frames: 1 },
  skip_icon: { sheet: "64x64", index: 7, frames: 1 },
};

/** getContext returns null only for a wrong context type or a canvas with no
 *  document; neither can happen for these canvases. */
function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  return c;
}

const TextureAtlasHelper = {
  images: {} as Record<string, HTMLImageElement>,

  load(): Promise<unknown> {
    const names = Object.keys(SHEETS);
    return Promise.all(
      names.map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              TextureAtlasHelper.images[name] = img;
              resolve();
            };
            img.onerror = () =>
              reject(new Error("could not load sprite sheet " + name));
            img.src = SHEETS[name].url;
          }),
      ),
    );
  },

  get ready() {
    return Object.keys(SHEETS).every((n) => this.images[n] != null);
  },

  regionNameForContent(content: Content, canBuy = false): string {
    switch (content.k) {
      case "unit":
        return {
          PEASANT: "peasant",
          SPEARMAN: "spearman",
          KNIGHT: "knight",
          BARON: "baron",
        }[content.t];
      case "capital":
        return canBuy ? "capital_flag" : "capital";
      case "tree":
        return "tree";
      case "palm":
        return "palm_tree";
      case "tower":
        return "tower";
      case "gravestone":
        return "gravestone";
      default: {
        const unknown: never = content;
        throw new Error("unknown content " + JSON.stringify(unknown));
      }
    }
  },

  frameCount(name: string): number {
    return SPRITES[name].frames;
  },

  sprite(name: string, frame = 0): SpriteRegion {
    const def = SPRITES[name];
    if (!def) throw new Error("unknown sprite " + name);
    const sheet = SHEETS[def.sheet];
    const idx = def.index + (frame % def.frames);
    return {
      image: TextureAtlasHelper.images[def.sheet],
      x: idx * sheet.cellWidth,
      y: 0,
      w: sheet.cellWidth,
      h: sheet.cellHeight,
    };
  },
};

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
class MapCamera {
  x: number;
  y: number;
  zoom: number;
  vw: number;
  vh: number;

  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1; // world units per CSS pixel factor: screenPx = world / zoom
    this.vw = 800; // viewport width in css px
    this.vh = 600;
  }
  setViewport(w: number, h: number): void {
    this.vw = w;
    this.vh = h;
  }
  // world -> screen
  worldToScreen(wx: number, wy: number): Point {
    return {
      x: (wx - this.x) / this.zoom + this.vw / 2,
      y: this.vh / 2 - (wy - this.y) / this.zoom,
    };
  }
  screenToWorld(sx: number, sy: number): Point {
    return {
      x: (sx - this.vw / 2) * this.zoom + this.x,
      y: (this.vh / 2 - sy) * this.zoom + this.y,
    };
  }
  placeForFullMap(
    coords: HexCoords[],
    marginLeftPx: number,
    marginBottomPx: number,
    marginRightPx: number,
    marginTopPx: number,
  ): void {
    const dims = HexMapHelper.getMapDimensionsInWorldCoords(coords);
    const useW = Math.max(1, this.vw - marginLeftPx - marginRightPx);
    const useH = Math.max(1, this.vh - marginBottomPx - marginTopPx);
    const xFactor = dims.width / this.zoom / useW;
    const yFactor = dims.height / this.zoom / useH;
    const scaleFactor = Math.max(xFactor, yFactor);
    this.zoom *= scaleFactor;
    this.zoom = Math.min(Math.max(this.zoom, 1e-4), MAX_ZOOM_OUT);
    this.x = dims.center.x;
    this.y = dims.center.y;
    // offset to apply the margin (see original placeCameraForFullMapView)
    this.x += ((marginRightPx - marginLeftPx) * this.zoom) / 2;
    this.y += ((marginTopPx - marginBottomPx) * this.zoom) / 2;
  }
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------
class MapRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  camera: MapCamera;
  items: RenderItems | null;
  stateTime: number;
  imageCache: Map<string, HTMLCanvasElement>;
  patternCanvas: HTMLCanvasElement | null;
  dpr: number;

  constructor(canvas: HTMLCanvasElement, camera: MapCamera) {
    this.canvas = canvas;
    this.ctx = ctx2d(canvas);
    this.camera = camera;
    this.items = null;
    this.stateTime = 0;
    this.imageCache = new Map(); // tinted variant cache
    this.patternCanvas = null;
    this.dpr = 1;
    this._setNearest();
  }

  _setNearest(): void {
    this.ctx.imageSmoothingEnabled = false;
  }

  syncCanvasSize(w: number, h: number): void {
    const bw = Math.round(w);
    const bh = Math.round(h);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      // Assigning canvas.width/height clears the canvas and resets the whole
      // 2D context state, including imageSmoothingEnabled, so set it again.
      this._setNearest();
    }
  }

  updateGameState(gs: GameState): void {
    this.items = GameStateConverter.convertGameState(gs);
  }

  resize(w: number, h: number, dpr: number): void {
    this.dpr = dpr;
    this.syncCanvasSize(w * dpr, h * dpr);
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    this.camera.setViewport(w, h);
  }

  // ---- image helpers ----
  /** The shield with the digit centred on it, as one sprite. */
  _badgeSprite(
    level: number,
    darken: boolean,
    alpha: number,
  ): HTMLCanvasElement {
    const key = `badge|${level}|${darken}|${alpha}`;
    const cached = this.imageCache.get(key);
    if (cached) return cached;
    const shield = TextureAtlasHelper.sprite("shield", 0);
    const c = document.createElement("canvas");
    c.width = shield.w * 2;
    c.height = shield.h * 2;
    const cx = ctx2d(c);
    cx.imageSmoothingEnabled = false;
    cx.drawImage(
      shield.image,
      shield.x,
      shield.y,
      shield.w,
      shield.h,
      0,
      0,
      c.width,
      c.height,
    );

    cx.globalCompositeOperation = "source-atop";
    cx.fillStyle = "rgba(0,0,0,0.25)";
    cx.fillRect(0, 0, c.width, c.height);
    cx.globalCompositeOperation = "source-over";

    const digit = TextureAtlasHelper.sprite(
      "digit" + Math.max(1, Math.min(4, level)),
      0,
    );
    const dw = c.width * BADGE_DIGIT_SCALE;
    const dh = c.height * BADGE_DIGIT_SCALE;
    cx.drawImage(
      digit.image,
      digit.x,
      digit.y,
      digit.w,
      digit.h,
      (c.width - dw) / 2,
      (c.height - dh) / 2,
      dw,
      dh,
    );
    if (darken) {
      cx.globalCompositeOperation = "source-atop";
      cx.fillStyle = `rgba(0,0,0,${1 - BADGE_DARKENED_OPACITY})`;
      cx.fillRect(0, 0, c.width, c.height);
    }
    cx.globalCompositeOperation = "destination-in";
    cx.globalAlpha = alpha;
    cx.fillStyle = "#000";
    cx.fillRect(0, 0, c.width, c.height);
    this.imageCache.set(key, c);
    return c;
  }

  _tintedRegion(
    name: string,
    frame: number,
    colorKey: number | null,
    darken: boolean | null,
    alpha: number | null,
    tintAlpha?: number | null,
  ): HTMLCanvasElement {
    // Returns an offscreen canvas with the region pre-tinted, so the hot draw
    // loop stays cheap. colorKey multiplies with a player color like the
    // original SpriteBatch.setColor() tinting of the black & white tile.
    const key =
      name +
      "|" +
      frame +
      "|" +
      colorKey +
      "|" +
      darken +
      "|" +
      alpha +
      "|" +
      tintAlpha;
    let c = this.imageCache.get(key);
    if (c) return c;
    const sp = TextureAtlasHelper.sprite(name, frame);
    c = document.createElement("canvas");
    c.width = sp.w;
    c.height = sp.h;
    const cx = ctx2d(c);
    cx.drawImage(sp.image, sp.x, sp.y, sp.w, sp.h, 0, 0, sp.w, sp.h);
    if (colorKey != null) {
      // The original tints the black & white tile with SpriteBatch.setColor(),
      // which MULTIPLIES the sprite by the player colour. Overlaying a flat
      // colour instead would wash the tile out to a pastel, so multiply the
      // pixels here and keep the sprite's speckle and black border intact.
      const col = PLAYER_COLOR_PALETTE[colorKey];
      let img;
      try {
        img = cx.getImageData(0, 0, c.width, c.height);
      } catch (e) {
        img = null;
      }
      if (img) {
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = (d[i] * col[0]) / 255;
          d[i + 1] = (d[i + 1] * col[1]) / 255;
          d[i + 2] = (d[i + 2] * col[2]) / 255;
        }
        cx.putImageData(img, 0, 0);
      } else {
        const tint = document.createElement("canvas");
        tint.width = c.width;
        tint.height = c.height;
        const tx = ctx2d(tint);
        tx.drawImage(sp.image, sp.x, sp.y, sp.w, sp.h, 0, 0, sp.w, sp.h);
        tx.globalCompositeOperation = "multiply";
        tx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        tx.fillRect(0, 0, tint.width, tint.height);
        tx.globalCompositeOperation = "destination-in";
        tx.drawImage(sp.image, sp.x, sp.y, sp.w, sp.h, 0, 0, sp.w, sp.h);
        cx.drawImage(tint, 0, 0);
      }
    }
    if (darken) {
      cx.globalCompositeOperation = "source-atop";
      cx.fillStyle = "rgba(0,0,0,0.4)";
      cx.fillRect(0, 0, c.width, c.height);
    }
    if (alpha != null) {
      cx.globalCompositeOperation = "destination-in";
      cx.globalAlpha = alpha;
      cx.fillStyle = "#000";
      cx.fillRect(0, 0, c.width, c.height);
    }
    this.imageCache.set(key, c);
    return c;
  }

  _flipped(
    image: HTMLImageElement,
    flipH: boolean,
    flipV: boolean,
  ): HTMLCanvasElement | HTMLImageElement {
    if (!flipH && !flipV) return image;
    const key = "_flip" + (flipH ? "h" : "") + (flipV ? "v" : "");
    const cache = image as HTMLImageElement & Record<string, HTMLCanvasElement>;
    if (cache[key]) return cache[key];
    const c = document.createElement("canvas");
    c.width = image.width;
    c.height = image.height;
    const cx = ctx2d(c);
    cx.translate(flipH ? c.width : 0, flipV ? c.height : 0);
    cx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    cx.drawImage(image, 0, 0);
    cache[key] = c;
    return c;
  }

  // draw a sprite frame in world coords: bottom-left (wx, wy), world size (w, h)
  _drawWorld(
    img: CanvasImageSource,
    wx: number,
    wy: number,
    w: number,
    h: number,
  ): void {
    const topLeft = this.camera.worldToScreen(wx, wy + h);
    const scale = 1 / this.camera.zoom;
    this.ctx.drawImage(img, topLeft.x, topLeft.y, w * scale, h * scale);
  }

  clear(): void {
    this.items = null;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
  }

  render(dt: number): void {
    this.stateTime += dt;
    const ctx = this.ctx;
    const cam = this.camera;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, cam.vw, cam.vh);
    if (!this.items || !TextureAtlasHelper.ready) {
      ctx.restore();
      return;
    }
    const items = this.items;
    const frameIdx = Math.floor(this.stateTime) % 2; // 1s animation frames like the original

    this._drawDeepWater(frameIdx);
    this._drawBeaches(items, frameIdx);

    // tiles
    for (const tile of items.tiles.values()) {
      const img = tile.darken
        ? this._tintedRegion("tile_bw", 0, tile.color, true, null)
        : this._tintedRegion("tile_bw", 0, tile.color, null, null);
      // Grow the sprite by one texel on every side (1/64 of its size). The atlas
      // tile's black border sits exactly on the hexagon edge, so two neighbours
      // otherwise draw that border twice and leave a visible double line; with
      // the overlap the two borders land on the same pixels as a single line and
      // any sub-pixel gap between tiles is covered as well.
      const grow = 2 / 64;
      const tw = HEXTILE_WIDTH * (1 + grow);
      const th = HEXTILE_HEIGHT * (1 + grow);
      this._drawWorld(
        img,
        tile.mapCoords.x - tw / 2,
        tile.mapCoords.y - th / 2,
        tw,
        th,
      );
    }

    this._drawLines(items);

    // tile contents
    const drawAnimated = (map: Map<string, PlacedSprite>, darken: boolean) => {
      for (const a of map.values()) {
        const frames = TextureAtlasHelper.frameCount(a.name);
        this._drawContentSprite(a.name, frameIdx % frames, a.pos, darken);
      }
    };
    drawAnimated(items.animatedContents, false);
    drawAnimated(items.darkenedAnimatedContents, true);
    for (const c of items.nonAnimatedContents.values())
      this._drawContentSprite(c.name, 0, c.pos, false);
    for (const c of items.darkenedNonAnimatedContents.values())
      this._drawContentSprite(c.name, 0, c.pos, true);

    // semitransparent indicators (blinking, first animation frame)
    if (frameIdx === 0) {
      for (const grave of items.semitransparentGraveStones.values()) {
        this._semiContent("gravestone", grave.pos, 0.7, grave.darken);
      }
      for (const pos of items.semitransparentOakTrees)
        this._semiContent("tree", pos, 0.4, true);
      for (const pos of items.semitransparentPalmTrees)
        this._semiContent("palm_tree", pos, 0.4, true);
    }

    this._drawProtectionBadges(items.protectionBadges);

    ctx.restore();
  }

  _drawProtectionBadges(badges: Map<number, ProtectionBadge>): void {
    for (const badge of badges.values()) {
      const alpha = badge.darken ? BADGE_DARKENED_OPACITY : 1;
      this._drawWorld(
        this._badgeSprite(badge.level, badge.darken, alpha),
        badge.x + 4 - BADGE_SIZE,
        badge.y,
        BADGE_SIZE,
        BADGE_SIZE,
      );
    }
  }

  _drawContentSprite(
    name: string,
    frame: number,
    pos: Point,
    darken: boolean,
  ): void {
    const img = darken
      ? this._tintedRegion(name, frame, null, true, null)
      : this._tintedRegion(name, frame, null, null, null);
    // pos is the bottom-left of the tile; the original offsets content up by
    // -TILE_CONTENT_OFFSET_Y (content sprites are drawn bottom aligned)
    const p = this.camera.worldToScreen(
      pos.x,
      pos.y + HEXTILE_HEIGHT - TILE_CONTENT_OFFSET_Y,
    );
    const scale = 1 / this.camera.zoom;
    this.ctx.drawImage(
      img,
      p.x,
      p.y,
      HEXTILE_WIDTH * scale,
      HEXTILE_HEIGHT * scale,
    );
  }

  _semiContent(name: string, pos: Point, alpha: number, darken: boolean): void {
    const img = this._tintedRegion(name, 0, null, darken, alpha);
    const p = this.camera.worldToScreen(pos.x, pos.y + HEXTILE_HEIGHT);
    const scale = 1 / this.camera.zoom;
    this.ctx.drawImage(
      img,
      p.x,
      p.y,
      HEXTILE_WIDTH * scale,
      HEXTILE_HEIGHT * scale,
    );
  }

  _drawDeepWater(frameIdx: number): void {
    const ctx = this.ctx;
    const cam = this.camera;
    const img = this._tintedRegion(
      "water",
      frameIdx % TextureAtlasHelper.frameCount("water"),
      null,
      false,
      null,
    );
    const scale = 1 / cam.zoom;
    const tilePx = WATER_TILE_SIZE * scale;
    // world coords of the visible rect
    const topLeftWorld = cam.screenToWorld(0, 0);
    const bottomRightWorld = cam.screenToWorld(cam.vw, cam.vh);
    const startX =
      Math.floor(topLeftWorld.x / WATER_TILE_SIZE) * WATER_TILE_SIZE;
    const startY =
      Math.floor(bottomRightWorld.y / WATER_TILE_SIZE) * WATER_TILE_SIZE;
    if (tilePx < 20) {
      ctx.fillStyle = "#1a3ec8";
      const tl = cam.worldToScreen(topLeftWorld.x, topLeftWorld.y);
      const br = cam.worldToScreen(bottomRightWorld.x, bottomRightWorld.y);
      ctx.fillRect(
        Math.min(tl.x, br.x),
        Math.min(tl.y, br.y),
        Math.abs(br.x - tl.x),
        Math.abs(br.y - tl.y),
      );
      return;
    }
    const cols = Math.ceil((bottomRightWorld.x - startX) / WATER_TILE_SIZE) + 1;
    const rows = Math.ceil((topLeftWorld.y - startY) / WATER_TILE_SIZE) + 1;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const wx = startX + i * WATER_TILE_SIZE;
        const wy = startY + j * WATER_TILE_SIZE;
        const p = cam.worldToScreen(wx, wy + WATER_TILE_SIZE);
        ctx.drawImage(img, p.x, p.y, tilePx + 0.6, tilePx + 0.6);
      }
    }
  }

  // Multiplies the region's RGB by a tint, exactly like SpriteBatch.setColor():
  // the sprite's own brightness survives and the alpha channel is left untouched.
  _rgbTintedRegion(
    name: string,
    frame: number,
    rgb: number[],
  ): HTMLCanvasElement {
    const key = "rgbtint|" + name + "|" + frame + "|" + rgb;
    let c = this.imageCache.get(key);
    if (c) return c;
    const sp = TextureAtlasHelper.sprite(name, frame);
    c = document.createElement("canvas");
    c.width = sp.w;
    c.height = sp.h;
    const cx = ctx2d(c);
    cx.drawImage(sp.image, sp.x, sp.y, sp.w, sp.h, 0, 0, sp.w, sp.h);
    const img = cx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = (d[i] * rgb[0]) / 255;
      d[i + 1] = (d[i + 1] * rgb[1]) / 255;
      d[i + 2] = (d[i + 2] * rgb[2]) / 255;
    }
    cx.putImageData(img, 0, 0);
    this.imageCache.set(key, c);
    return c;
  }

  _drawBeaches(items: RenderItems, frameIdx: number): void {
    const ctx = this.ctx;
    const cam = this.camera;
    const scale = 1 / cam.zoom;
    const waterImg = this._rgbTintedRegion(
      "beach_water",
      frameIdx % 2,
      items.darkenBeaches ? [0, 191, 191] : [0, 255, 255],
    );
    const sandImg = items.darkenBeaches
      ? this._rgbTintedRegion("beach_sand", frameIdx % 2, [128, 128, 128])
      : this._tintedRegion("beach_sand", frameIdx % 2, null, null, null);

    const drawRegion = (
      img: CanvasImageSource,
      wx: number,
      wy: number,
      w: number,
      h: number,
      flipH: boolean,
      flipV: boolean,
    ) => {
      const f = this._flipped(img as HTMLImageElement, flipH, flipV);
      const p = cam.worldToScreen(wx, wy + h);
      const dpr = this.dpr;
      const snap = (v: number) => Math.round(v * dpr) / dpr;
      const x0 = snap(p.x);
      const y0 = snap(p.y);
      const x1 = snap(p.x + w * scale);
      const y1 = snap(p.y + h * scale);
      ctx.drawImage(
        f,
        x0,
        y0,
        Math.max(1 / dpr, x1 - x0),
        Math.max(1 / dpr, y1 - y0),
      );
    };

    // Cyan glow in the water, then the sand strips on top of it.
    const drawCoast = (img: CanvasImageSource, sizeFactor: number) => {
      const w = HEXTILE_WIDTH * sizeFactor;
      const h = HEXTILE_HEIGHT * sizeFactor;
      for (const tile of items.tiles.values()) {
        const mc = tile.mapCoords;
        if (tile.bottomBeach || tile.bottomRightBeach)
          drawRegion(img, mc.x, mc.y - h, w, h, false, false);
        if (tile.bottomBeach || tile.bottomLeftBeach)
          drawRegion(img, mc.x - w, mc.y - h, w, h, true, false);
        if (tile.topBeach || tile.topLeftBeach)
          drawRegion(img, mc.x - w, mc.y, w, h, true, true);
        if (tile.topBeach || tile.topRightBeach)
          drawRegion(img, mc.x, mc.y, w, h, false, true);
      }
    };
    drawCoast(waterImg, 2);
    drawCoast(sandImg, 1);
  }

  // The original draws these with ShapeRenderer.rectLine(): a filled quad of
  // constant width with square ends. Stroking a path instead gives bulging round
  // caps and mitre spikes where two edges of a hexagon meet, so draw quads.
  _rectLine(
    ctx: CanvasRenderingContext2D,
    a: Point,
    b: Point,
    halfWidth: number,
  ): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const nx = (-dy / len) * halfWidth;
    const ny = (dx / len) * halfWidth;
    ctx.beginPath();
    ctx.moveTo(a.x + nx, a.y + ny);
    ctx.lineTo(b.x + nx, b.y + ny);
    ctx.lineTo(b.x - nx, b.y - ny);
    ctx.lineTo(a.x - nx, a.y - ny);
    ctx.closePath();
    ctx.fill();
  }

  _drawLines(items: RenderItems): void {
    const ctx = this.ctx;
    const scale = 1 / this.camera.zoom;
    // Upstream draws each border side with ShapeRenderer.rectLine(width = 0.6F):
    // a band 0.6 world units thick, centred on the hexagon edge. `halfW` is half
    // of that in screen pixels, for both the kingdom outline and the red dashes.
    const halfW = (0.6 * scale) / 2;

    ctx.fillStyle = "rgb(255,255,255)";
    for (const loop of items.whiteLineLoops) {
      const screen = loop.map((p) => this.camera.worldToScreen(p.x, p.y));
      this._strokeLoop(ctx, screen, halfW);
    }

    ctx.fillStyle = "rgb(255,0,0)";
    for (let i = 0; i < items.redLineStartPoints.length; i++) {
      const a = this.camera.worldToScreen(
        items.redLineStartPoints[i].x,
        items.redLineStartPoints[i].y,
      );
      const b = this.camera.worldToScreen(
        items.redLineEndPoints[i].x,
        items.redLineEndPoints[i].y,
      );
      this._rectLine(ctx, a, b, halfW);
    }
  }

  _strokeLoop(
    ctx: CanvasRenderingContext2D,
    loop: Point[],
    halfWidth: number,
  ): void {
    const n = loop.length;
    if (n < 3) return;
    const prevJoin = ctx.lineJoin;
    const prevLimit = ctx.miterLimit;
    const prevWidth = ctx.lineWidth;
    const prevStroke = ctx.strokeStyle;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = loop[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.lineJoin = "miter";
    ctx.miterLimit = 4;
    ctx.lineWidth = halfWidth * 2;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.stroke();
    ctx.lineJoin = prevJoin;
    ctx.miterLimit = prevLimit;
    ctx.lineWidth = prevWidth;
    ctx.strokeStyle = prevStroke;
  }

  _edgeNormal(a: Point, b: Point, sgn: number): Point {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // right-hand normal multiplied by the winding sign -> always points inward
    return { x: (-dy / len) * sgn, y: (dx / len) * sgn };
  }
}

// ---------------------------------------------------------------------------
// GameStateConverter port
// ---------------------------------------------------------------------------
const GameStateConverter = {
  mapCoords(hexCoords: HexCoords): Point {
    return {
      x: 0.75 * HEXTILE_WIDTH * hexCoords.x,
      y:
        HEX_OUTER_RADIUS *
        ((Math.sqrt(3) / 2) * hexCoords.x +
          Math.sqrt(3) * (-hexCoords.y - hexCoords.x)),
    };
  },

  convertGameState(gs: GameState): RenderItems {
    const result: RenderItems = {
      tiles: new Map(),
      protectionBadges: new Map(),
      nonAnimatedContents: new Map(),
      darkenedNonAnimatedContents: new Map(),
      animatedContents: new Map(),
      darkenedAnimatedContents: new Map(),
      semitransparentGraveStones: new Map(),
      semitransparentOakTrees: [],
      semitransparentPalmTrees: [],
      whiteLineLoops: [],
      redLineStartPoints: [],
      redLineEndPoints: [],
      darkenBeaches: gs.heldObject != null,
    };

    const oakSpread = new Set(
      GameStateHelper.getTilesOakTreesWillSpreadTo(gs).map((t) => t.idx),
    );
    const palmSpread = new Set(
      GameStateHelper.getTilesPalmTreesWillSpreadTo(gs).map((t) => t.idx),
    );
    const activePlayer = gs.players[gs.playerTurn];
    const activePlayerIndex = activePlayer.index;

    for (const tile of gs.tiles) {
      const mapCoords = GameStateConverter.mapCoords(tile.pos);
      const color = tile.player;
      const drawTile: DrawTile = { mapCoords, color, darken: false };
      // beaches
      const neighbors = HexMapHelper.getNeighborTiles(gs, tile);
      const names = [
        "topLeft",
        "top",
        "topRight",
        "bottomRight",
        "bottom",
        "bottomLeft",
      ];
      for (let i = 0; i < 6; i++)
        if (neighbors[i] == null) drawTile[names[i] + "Beach"] = true;

      const isActiveKingdom =
        gs.activeKingdom != null &&
        tile.kingdom != null &&
        tile.kingdom === gs.activeKingdom;
      if (isActiveKingdom) {
        // outlines are built once per frame from the kingdom boundary, below
        drawTile.darken =
          gs.heldObject != null &&
          !InputValidationHelper.checkPlaceOwn(gs, activePlayerIndex, tile) &&
          !InputValidationHelper.checkCombineUnits(gs, activePlayerIndex, tile);
      } else if (gs.heldObject != null) {
        if (InputValidationHelper.checkConquer(gs, activePlayerIndex, tile)) {
          GameStateConverter.createRedLines(
            gs,
            tile,
            mapCoords,
            result.redLineStartPoints,
            result.redLineEndPoints,
          );
        } else {
          drawTile.darken = true;
        }
      } else if (activePlayer.type === "BOT" && gs.activeKingdom != null) {
        // darken non-active kingdom tiles during bot turns
        drawTile.darken = true;
      }
      result.tiles.set(HexMapHelper.key(tile.pos), drawTile);

      // contents
      const content = tile.content;
      if (content != null) {
        const animate = GameStateConverter.shouldAnimate(gs, tile, content);
        const darken = GameStateConverter.shouldDarkenContent(
          gs,
          tile,
          drawTile,
          content,
        );
        const name = TextureAtlasHelper.regionNameForContent(content, animate);
        const pos = {
          x: mapCoords.x - HEX_OUTER_RADIUS,
          y: mapCoords.y - HEX_OUTER_RADIUS,
        };
        const key = HexMapHelper.key(pos);
        if (animate) {
          (darken
            ? result.darkenedAnimatedContents
            : result.animatedContents
          ).set(key, { name, pos });
        } else {
          (darken
            ? result.darkenedNonAnimatedContents
            : result.nonAnimatedContents
          ).set(key, { name, pos });
        }
        if (GameStateConverter.isUnitAboutToDie(gs, tile, content)) {
          result.semitransparentGraveStones.set(HexMapHelper.key(pos), {
            pos,
            darken,
          });
        }
      }
      // tree spread indicators
      if (gs.activeKingdom != null && tile.kingdom === gs.activeKingdom) {
        if (oakSpread.has(tile.idx))
          result.semitransparentOakTrees.push({
            x: mapCoords.x - HEX_OUTER_RADIUS,
            y: mapCoords.y - HEX_OUTER_RADIUS,
          });
        if (palmSpread.has(tile.idx))
          result.semitransparentPalmTrees.push({
            x: mapCoords.x - HEX_OUTER_RADIUS,
            y: mapCoords.y - HEX_OUTER_RADIUS,
          });
      }
      // protection badge
      GameStateConverter.createProtectionIndicators(
        gs,
        tile,
        result,
        mapCoords,
        drawTile,
      );
    }
    if (gs.activeKingdom != null)
      result.whiteLineLoops = GameStateConverter.createWhiteLoops(gs);
    return result;
  },

  shouldAnimate(gs: GameState, tile: Tile, content: Content): boolean {
    if (tile.kingdom == null) return false;
    const kingdom = gs.kingdomById.get(tile.kingdom);
    if (kingdom == null || kingdom.player !== gs.players[gs.playerTurn].index)
      return false;
    const player = gs.players.find((p) => p.index === kingdom.player);
    if (player == null || player.type !== "HUMAN") return false;
    if (content.k === "unit" && content.canAct) return true;
    if (content.k === "capital" && kingdom.savings >= UNITS.PEASANT.cost)
      return true;
    return false;
  },

  shouldDarkenContent(
    gs: GameState,
    tile: Tile,
    drawTile: DrawTile,
    content: Content | null,
  ): boolean {
    return (
      drawTile.darken ||
      (tile.player === gs.players[gs.playerTurn].index &&
        gs.heldObject == null &&
        content != null &&
        content.k === "unit" &&
        !content.canAct)
    );
  },

  isUnitAboutToDie(gs: GameState, tile: Tile, content: Content): boolean {
    const player = gs.players.find((p) => p.index === tile.player);
    if (player == null || player.type !== "HUMAN" || tile.kingdom == null)
      return false;
    const kingdom = gs.kingdomById.get(tile.kingdom);
    if (!kingdom) return false;
    const income = GameStateHelper.getKingdomIncome(gs, kingdom);
    const salaries = GameStateHelper.getKingdomSalaries(gs, kingdom);
    const sustained = kingdom.savings + (income - salaries) >= 0;
    return !sustained && content.k === "unit";
  },

  createProtectionIndicators(
    gs: GameState,
    tile: Tile,
    result: RenderItems,
    mapCoords: Point,
    drawTile: DrawTile,
  ): void {
    const should =
      gs.heldObject != null ||
      (gs.activeKingdom != null && tile.kingdom === gs.activeKingdom);
    if (!should) return;
    const level = GameStateHelper.getProtectionLevel(gs, tile);
    if (level <= 0) return;
    const cornerX = mapCoords.x + HEXTILE_WIDTH / 4;
    const cornerY = mapCoords.y - HEXTILE_HEIGHT / 2;
    result.protectionBadges.set(tile.idx, {
      x: cornerX - 4 - BADGE_INSET_X,
      y: cornerY + BADGE_INSET_Y,
      level,
      darken: drawTile.darken,
    });
  },

  hexCornerRing(mc: Point): Point[] {
    const R = HEX_OUTER_RADIUS;
    const out = [];
    for (let k = 0; k < 6; k++) {
      const ang = (k * Math.PI) / 3;
      out.push({ x: mc.x + R * Math.cos(ang), y: mc.y + R * Math.sin(ang) });
    }
    return out;
  },

  createWhiteLoops(gs: GameState): Loop[] {
    const kingdomTiles = gs.tiles.filter(
      (t) => t.kingdom != null && t.kingdom === gs.activeKingdom,
    );
    // Quantise so a corner shared by two tiles (computed from each tile's own
    // centre, so it can differ in the last ulp) maps to the same key.
    const QUANT = 1e-3;
    const keyOf = (p: Point) =>
      `${Math.round(p.x / QUANT)}:${Math.round(p.y / QUANT)}`;
    const points = new Map<string, Point>();
    const outgoing = new Map<
      string,
      { to: string; nx: number; ny: number }[]
    >();
    for (const tile of kingdomTiles) {
      const mc = GameStateConverter.mapCoords(tile.pos);
      const ring = GameStateConverter.hexCornerRing(mc);
      const ringKeys = ring.map(keyOf);
      const neighbors = HexMapHelper.getNeighborTiles(gs, tile);
      for (let c = 0; c < 6; c++) {
        // Which neighbour is across the side from corner c to corner c+1?
        const a = ring[c];
        const b = ring[(c + 1) % 6];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // the neighbour centre is the map coords of the tile one step outward
        let across = null;
        for (let i = 0; i < 6; i++) {
          const nc = HexMapHelper.getNeighborCoords(tile.pos)[i];
          const nw = GameStateConverter.mapCoords(nc);
          const nx = nw.x - mc.x,
            ny = nw.y - mc.y;
          const mx = mid.x - mc.x,
            my = mid.y - mc.y;
          const nlen = Math.hypot(nx, ny),
            mlen = Math.hypot(mx, my);
          if (
            Math.abs(nx / nlen - mx / mlen) < 1e-6 &&
            Math.abs(ny / nlen - my / mlen) < 1e-6
          ) {
            across = i;
            break;
          }
        }
        const nt = across == null ? null : neighbors[across];
        if (nt != null && nt.kingdom != null && nt.kingdom === tile.kingdom)
          continue;
        // inward normal: perpendicular to the side, pointing back to the centre
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        let nx = -dy / len,
          ny = dx / len;
        if ((mc.x - mid.x) * nx + (mc.y - mid.y) * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        const ka = ringKeys[c];
        const kb = ringKeys[(c + 1) % 6];
        points.set(ka, a);
        points.set(kb, b);
        const edges = outgoing.get(ka);
        if (edges) edges.push({ to: kb, nx, ny });
        else outgoing.set(ka, [{ to: kb, nx, ny }]);
      }
    }
    const loops: Loop[] = [];
    const remaining = new Map<
      string,
      { to: string; nx: number; ny: number }[]
    >();
    for (const [k, list] of outgoing) remaining.set(k, list.slice());
    let totalEdges = 0;
    for (const list of outgoing.values()) totalEdges += list.length;
    let guard = 0;
    let consumed = 0;
    while (consumed < totalEdges && guard++ < totalEdges + 5) {
      let startKey = null;
      for (const [k, list] of remaining) {
        if (list.length > 0) {
          startKey = k;
          break;
        }
      }
      if (startKey == null) break;
      const pts: Point[] = [];
      const normals: Point[] = [];
      let k = startKey;
      while (k != null) {
        const list = remaining.get(k);
        if (!list || list.length === 0) break;
        const edge = list.shift() as { to: string; nx: number; ny: number };
        consumed++;
        pts.push(points.get(k) as Point);
        normals.push({ x: edge.nx, y: edge.ny });
        k = edge.to;
        if (k === startKey) break;
      }
      if (pts.length >= 3) {
        (pts as Loop).inward = normals;
        loops.push(pts as Loop);
      }
    }
    return loops;
  },

  createRedLines(
    gs: GameState,
    tile: Tile,
    mapCoords: Point,
    starts: Point[],
    ends: Point[],
  ): void {
    const neighbors = HexMapHelper.getNeighborTiles(gs, tile);
    const activePlayerIndex = gs.players[gs.playerTurn].index;
    for (let i = 0; i < 6; i++) {
      const nt = neighbors[i];
      if (
        nt == null ||
        (nt.kingdom !== gs.activeKingdom &&
          !InputValidationHelper.checkConquer(gs, activePlayerIndex, nt))
      ) {
        const line = GameStateConverter.neighborLine(mapCoords, i);
        // dotted: 2 parts of 3
        const diffX = line.end.x - line.start.x;
        const diffY = line.end.y - line.start.y;
        for (let p = 1; p <= 3; p += 2) {
          starts.push({
            x: line.start.x + (diffX / 3) * (p - 1),
            y: line.start.y + (diffY / 3) * (p - 1),
          });
          ends.push({
            x: line.start.x + (diffX / 3) * p,
            y: line.start.y + (diffY / 3) * p,
          });
        }
      }
    }
  },

  neighborLine(mc: Point, index: number): { start: Point; end: Point } {
    const W = HEXTILE_WIDTH;
    const H = HEXTILE_HEIGHT;
    const E = LINE_EXTENSION;
    switch (index) {
      case 0:
        return {
          start: { x: mc.x - W / 4 + E, y: mc.y + H / 2 + E },
          end: { x: mc.x - W / 2 - E, y: mc.y - E },
        };
      case 1:
        return {
          start: { x: mc.x - W / 4 - E, y: mc.y + H / 2 },
          end: { x: mc.x + W / 4 + E, y: mc.y + H / 2 },
        };
      case 2:
        return {
          start: { x: mc.x + W / 4 - E, y: mc.y + H / 2 + E },
          end: { x: mc.x + W / 2 + E, y: mc.y - E },
        };
      case 3:
        return {
          start: { x: mc.x + W / 4 - E, y: mc.y - H / 2 - E },
          end: { x: mc.x + W / 2 + E, y: mc.y + E },
        };
      case 4:
        return {
          start: { x: mc.x - W / 4 - E, y: mc.y - H / 2 },
          end: { x: mc.x + W / 4 + E, y: mc.y - H / 2 },
        };
      case 5:
        return {
          start: { x: mc.x - W / 4 + E, y: mc.y - H / 2 - E },
          end: { x: mc.x - W / 2 - E, y: mc.y + E },
        };
      default:
        throw new Error("bad neighbor index");
    }
  },
};

function renderMapThumbnail(
  gs: GameState,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (!TextureAtlasHelper.ready) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const camera = new MapCamera();
  camera.setViewport(canvas.width, canvas.height);
  const coords = gs.tiles.map((t) => t.pos);
  const dims = HexMapHelper.getMapDimensionsInWorldCoords(coords);
  const pad = 2;
  camera.zoom = Math.max(
    dims.width / Math.max(1, canvas.width - pad * 2),
    dims.height / Math.max(1, canvas.height - pad * 2),
  );
  camera.x = dims.center.x;
  camera.y = dims.center.y;
  const renderer = new MapRenderer(canvas, camera);
  renderer.updateGameState(gs);
  renderer.render(0);
  return canvas;
}

export {
  MAX_ZOOM_OUT,
  PLAYER_COLOR_PALETTE,
  PLAYER_COLOR_CSS,
  WATER_TILE_SIZE,
  spriteInk,
  BADGE_INSET_X,
  BADGE_INSET_Y,
  LINE_EXTENSION,
  TILE_CONTENT_OFFSET_Y,
  TextureAtlasHelper,
  MapCamera,
  MapRenderer,
  GameStateConverter,
  renderMapThumbnail,
};
