import type { SendingStatusUpdate } from "@webxdc/types";
import { I18N, t } from "./i18n";
import {
  HexMapHelper,
  INTELLIGENCE,
  MAP_SIZES,
  DENSITIES,
  Content,
  GameStateHelper,
  InputValidationHelper,
  UNITS,
  UNIT_BY_STRENGTH,
  HEX_OUTER_RADIUS,
  HEXTILE_WIDTH,
  HEXTILE_HEIGHT,
  javaRound,
  WIN_LANDMASS_PERCENTAGE,
  asPlayerIndex,
} from "./core";
import type {
  GameState,
  GameStateData,
  GameConfig,
  GamePlayer,
  Kingdom,
  Tile,
  Content as ContentType,
  UnitType,
  UnitStrength,
  IntelligenceLevel,
  Intelligence,
  MapSizeName,
  DensityName,
  PlayerMove,
} from "./core";
import { BotAi } from "./bot";
import {
  PLAYER_COLOR_CSS,
  TextureAtlasHelper,
  MapCamera,
  MapRenderer,
  GameStateConverter,
  spriteInk,
} from "./render";
import { Sound } from "./sound";
import { build as buildDom } from "./dom";
import "./styles.css";

interface SetupConfig {
  seed: number;
  playerCount: number;
  humanIndex: number;
  botLevel: IntelligenceLevel;
  mapSize: MapSizeName;
  density: DensityName;
  landMass: number;
  challengeId?: string | null;
}

interface LinkConfig {
  seed: number;
  playerCount: number;
  humanIndex: number;
  botLevel: IntelligenceLevel;
  mapSize: MapSizeName;
  density: DensityName;
}

interface ChallengeMeta extends SetupConfig {
  round?: number | null;
  created?: number;
  creator?: string;
  creatorAddr?: string | null;
  mode?: IntelligenceLevel | null;
}

interface GameBundle {
  save: GameStateData;
  undo?: GameStateData[] | null;
}

interface ChallengeResult {
  t: "result";
  addr: string;
  name: string;
  victory: boolean;
  round: number;
  aborted: boolean;
  created: number;
  mode: IntelligenceLevel | null;
  seed?: number;
  playerCount?: number;
  humanIndex?: number;
  botLevel?: IntelligenceLevel;
  mapSize?: MapSizeName;
  density?: DensityName;
}

interface ChatChallenge {
  meta: ChallengeMeta | null;
  results: ChallengeResult[];
  daily?: boolean;
}

export type ChatPayload = {
  t?: "challenge" | "result" | "mp" | "daily";
  addr?: string;
  name?: string;
  victory?: boolean;
  round?: number | null;
  aborted?: boolean;
} & Partial<ChallengeMeta>;

interface DialogButton {
  label: string;
  action?: () => void;
  primary?: boolean;
  subtle?: boolean;
  hidden?: boolean;
}

const App = {
  gs: null as GameState | null,
  camera: new MapCamera(),
  renderer: null as MapRenderer | null,
  undoStack: [] as GameStateData[],
  hudHeldObject: undefined as string | null | undefined,
  lastFrameTs: 0,
  lastTap: { key: null as string | null, time: 0 },
  enemyRunning: false,
  skipEnemyDisplay: false,
  prefs: {
    showEnemyTurns: true,
    enemySpeed: 300,
    warnForgotten: true,
  },
  challengeReported: false,
  spectating: false,
  pendingMoveTimer: null as ReturnType<typeof setTimeout> | null,
  gameOverShown: false,
  botGenerator: null as Generator<void> | null,
  botTimer: null as ReturnType<typeof setInterval> | null,

  activeIsHuman(): boolean {
    if (!App.gs) return false;
    const active = App.gs.players[App.gs.playerTurn];
    if (active.type !== "HUMAN") return false;
    // while spectating, the (defeated) human seat is played out automatically
    return !App.spectating;
  },

  maybeStartEnemyTurn(): void {
    if (!App.gs) return;
    if (App.activeIsHuman()) {
      App.skipEnemyDisplay = false;
      UI.updateHud();
      return;
    }
    if (App.spectating) {
      Flow.autoPlaySeat();
      return;
    }
    Flow.startEnemyTurn();
  },
};

// ---------------------------------------------------------------------------
// Persistence (localStorage survives app restarts on the same device)
// ---------------------------------------------------------------------------
const Store = {
  key(name: string): string {
    return "feudaltactics.xdc." + name;
  },
  get<T>(name: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(Store.key(name));
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  },
  set(name: string, value: unknown): void {
    try {
      localStorage.setItem(Store.key(name), JSON.stringify(value));
    } catch (e) {
      /* storage may be unavailable */
    }
  },
  remove(name: string): void {
    try {
      localStorage.removeItem(Store.key(name));
    } catch (e) {}
  },
  trySet(name: string, value: unknown): boolean {
    try {
      localStorage.setItem(Store.key(name), JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  },
};

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------
/** A static element that must exist; missing markup is a bug, not a state. */
function $<T extends Element = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error("missing element #" + id);
  return el as unknown as T;
}

/** For ids computed at runtime: returns null instead of throwing. */
function $opt(id: string): HTMLElement | null {
  return document.getElementById(id);
}

const $input = (id: string) => $<HTMLInputElement>(id);
const $select = (id: string) => $<HTMLSelectElement>(id);
const $button = (id: string) => $<HTMLButtonElement>(id);

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(msg: string, ms = 2200): void {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), ms);
}
function show(id: string): void {
  $opt(id)?.classList.remove("hidden");
}
function hide(id: string): void {
  $opt(id)?.classList.add("hidden");
}
const OVERLAYS = [
  "menu",
  "setup",
  "challenges",
  "howto",
  "picker",
  "dialog",
  "gameover",
] as const;
type OverlayId = (typeof OVERLAYS)[number];

function showOverlayOnly(id: OverlayId): void {
  for (const o of OVERLAYS) {
    if (o === id) show(o);
    else hide(o);
  }
  hide("hud");
  syncMusic();
}
function hideAllOverlays(): void {
  for (const o of OVERLAYS) hide(o);
}

function syncMusic(): void {
  if ($("hud").classList.contains("hidden")) Sound.playMusic();
  else Sound.stopMusic();
}

function dialog(title: string, text: string, buttons: DialogButton[]): void {
  $("dialog-title").textContent = title;
  $("dialog-text").textContent = text;
  const wrap = $("dialog-buttons");
  wrap.innerHTML = "";
  for (const b of buttons) {
    if (b.hidden) continue; // a caller may omit an action that does not apply
    const el = document.createElement("button");
    el.className =
      "big-btn" + (b.primary ? " primary" : b.subtle ? " subtle" : "");
    el.textContent = b.label;
    el.onclick = () => {
      hide("dialog");
      if (b.action) b.action();
    };
    wrap.appendChild(el);
  }
  show("dialog");
}

// ---------------------------------------------------------------------------
// webxdc
// ---------------------------------------------------------------------------

const LINK_FIELDS = [
  "seed",
  "playerCount",
  "humanIndex",
  "botLevel",
  "mapSize",
  "density",
] as const;

type LinkField = (typeof LINK_FIELDS)[number];

const DeepLink = {
  FIELDS: {
    seed: "s",
    playerCount: "p",
    humanIndex: "h",
    botLevel: "d",
    mapSize: "m",
    density: "x",
  } as Record<LinkField, string>,

  // Builds the href for a payload, or null if it has no complete setup.
  forPayload(p: ChatPayload | ChallengeMeta | null | undefined): string | null {
    if (!p || typeof p !== "object") return null;
    const q: string[] = [];
    const rec = p as Record<string, unknown>;
    for (const k of LINK_FIELDS) {
      const v = rec[k];
      if (v != null)
        q.push(DeepLink.FIELDS[k] + "=" + encodeURIComponent(String(v)));
    }
    if (q.length < 6) return null;
    return "index.html?" + q.join("&");
  },

  parse(): LinkConfig | null {
    const f = DeepLink.FIELDS;
    const params = new URL(window.location.href).searchParams;
    if (!params.get(f.seed)) return null;
    return {
      seed: Number(params.get(f.seed)),
      playerCount: Number(params.get(f.playerCount)),
      humanIndex: Number(params.get(f.humanIndex)),
      botLevel: params.get(f.botLevel) as IntelligenceLevel,
      mapSize: params.get(f.mapSize) as MapSizeName,
      density: params.get(f.density) as DensityName,
    };
  },

  // Applies a parsed target.
  //
  // Like clicking "Play" on a challenge card but with a confirmation step: the
  // New Game dialog opens pre-filled with the shared map, and Start begins the
  // same game. The shared game then runs as a challenge, so its result is
  // posted back to the chat exactly as if Play had been pressed.
  apply(cfg: LinkConfig): void {
    const day = Daily.dateOf(cfg.seed);
    if (day) {
      Setup.openDaily(day);
      return;
    }
    hideAllOverlays();
    show("setup");
    Setup.prefill(cfg);
  },
};

// ---------------------------------------------------------------------------
// Challenge of the day. The seed is the UTC date, so everyone in the chat plays
// the same map on the same day. The seed is also what tells a daily apart: a
// daily is exactly 8 digits (YYYYMMDD), a random seed is longer.
// ---------------------------------------------------------------------------
const Daily = {
  SEED_LENGTH: 8,

  // "Y-M-D" of a daily seed, or null if the value is not a daily.
  dateOf(seed: unknown): string | null {
    const str = String(seed == null ? "" : seed).trim();
    if (str.length !== Daily.SEED_LENGTH || !/^\d+$/.test(str)) return null;
    const y = Number(str.slice(0, 4));
    const m = Number(str.slice(4, 6));
    const d = Number(str.slice(6, 8));
    if (y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return y + "-" + m + "-" + d;
  },

  isDaily(seed: unknown): boolean {
    return Daily.dateOf(seed) != null;
  },

  // Canonical "Y-M-D". Accepts a Date, an already normalised key or nothing for
  // today.
  key(d?: string | Date): string {
    if (typeof d === "string") {
      const s = d.trim();
      if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
        const [y, m, day] = s.split("-").map(Number);
        return y + "-" + m + "-" + day;
      }
      return Daily.dateOf(s) || Daily.key();
    }
    const t = d instanceof Date ? d : new Date();
    return (
      t.getUTCFullYear() + "-" + (t.getUTCMonth() + 1) + "-" + t.getUTCDate()
    );
  },

  // day/month/year -> seed, so the seed itself reads as a date
  seed(key: string): number {
    const [y, m, d] = key.split("-").map(Number);
    return y * 10000 + m * 100 + d;
  },

  // "1/1/2026" - the form shown in chat
  label(key: string): string {
    const [y, m, d] = key.split("-").map(Number);
    return `${d}/${m}/${y}`;
  },

  // A random seed is 13 digits like the original game's currentTimeMillis(),
  // which can never be mistaken for an 8-digit daily.
  randomSeed(): number {
    const now = Date.now();
    return String(now).length === 13
      ? now
      : 1000000000000 + (now % 9000000000000);
  },

  // Fixed part of the daily: 5 enemies (6 players), medium size, compact.
  // Difficulty is the one setting the player may choose, and it is reported in
  // the chat line ("in hard mode") so a result is never ambiguous.
  SETUP: {
    playerCount: 6,
    humanIndex: 0,
    botLevel: "LEVEL_3", // hard, the default
    mapSize: "MEDIUM",
    density: "DENSE",
  } as {
    playerCount: number;
    humanIndex: number;
    botLevel: IntelligenceLevel;
    mapSize: MapSizeName;
    density: DensityName;
  },

  // "hard mode" from LEVEL_3, in the player's language
  modeLabel(level: IntelligenceLevel): string {
    return t("mode.label", { mode: intelligenceName(level) });
  },

  // `key` may be a "Y-M-D" day or the 8-digit seed of one
  meta(key?: string): ChallengeMeta {
    const k = (key && Daily.dateOf(key)) || key || Daily.key();
    const meta: ChallengeMeta = Object.assign(
      {
        seed: Daily.seed(k),
        landMass: MAP_SIZES.MEDIUM,
        created: Date.now(),
      },
      Daily.SETUP,
    );
    return meta;
  },
};

function mapTitle(m: ChallengeMeta): string {
  const day = Daily.dateOf(m.seed);
  return day
    ? t("list.cardTitleDaily", { date: Daily.label(day) })
    : t("list.cardTitleMap", { seed: m.seed });
}

function mapMetaText(m: ChallengeMeta): string {
  const day = Daily.dateOf(m.seed);
  return day
    ? t("list.cardDailyMeta", {
        players: m.playerCount,
        size: mapSizeName(m.mapSize),
        modeLabel: Daily.modeLabel(m.botLevel),
      })
    : t("list.cardMeta", {
        players: m.playerCount,
        difficulty: intelligenceName(m.botLevel),
        size: mapSizeName(m.mapSize),
        creator: m.creator || "?",
      });
}

/** The player-facing name of a difficulty, or "?" for an unknown one. */
function intelligenceName(level: IntelligenceLevel): string {
  return (INTELLIGENCE[level] || {}).name || "?";
}

const Chat = {
  challenges: new Map<string, ChatChallenge>(),
  selfAddr: "local",
  selfName: null as string | null,

  init(): void {
    Chat.selfAddr = window.webxdc.selfAddr || "local";
    Chat.selfName = window.webxdc.selfName || t("ui.you");
    window.webxdc.setUpdateListener((update) => Chat.handleUpdate(update), 0);
  },

  handleUpdate(raw: { payload?: unknown }): void {
    const payload = raw && raw.payload;
    if (!payload || typeof payload !== "object") return;
    const p = payload as ChatPayload;
    const id = Chat.idFor(p);
    if (id == null) return;
    if (p.t === "challenge") {
      const c = Chat.challenges.get(id) || { meta: null, results: [] };
      c.meta = Chat.metaFromPayload(
        p,
        (p.creator as string) || "?",
        (p.creatorAddr as string) || (c.meta && c.meta.creatorAddr) || null,
      );
      Chat.challenges.set(id, c);
      if (App.gs == null) UI.updateChallengeBadge();
    } else if (p.t === "result") {
      let c = Chat.challenges.get(id);
      if (!c && Daily.dateOf(id)) {
        c = { meta: Daily.meta(Daily.dateOf(id) as string), results: [] };
        Chat.challenges.set(id, c);
      }
      if (!c && p.mapSize != null) {
        c = {
          meta: Chat.metaFromPayload(
            p,
            (p.creator as string) || (p.name as string) || "?",
            (p.creatorAddr as string) || null,
          ),
          results: [],
        };
        Chat.challenges.set(id, c);
        if (App.gs == null) UI.updateChallengeBadge();
      }
      if (!c) return;
      // one result per player and challenge (keep the best/earliest)
      // one result per player *and mode*: a daily lets people pick a difficulty,
      // and an easy win should not overwrite a hard one
      const mode = (p.mode as IntelligenceLevel) || null;
      const dup = c.results.findIndex(
        (r) => r.addr === p.addr && (r.mode || null) === mode,
      );
      const entry: ChallengeResult = {
        t: "result",
        addr: p.addr as string,
        name: (p.name as string) || "?",
        victory: !!p.victory,
        round: (p.round as number) || 0,
        aborted: !!p.aborted,
        mode,
        created: (p.created as number) || 0,
      };
      if (dup >= 0) {
        const old = c.results[dup];
        const better =
          (entry.victory && !old.victory) ||
          (entry.victory === old.victory &&
            entry.round > 0 &&
            entry.round < old.round);
        if (better) c.results[dup] = entry;
      } else {
        c.results.push(entry);
      }
      if (!$("challenges").classList.contains("hidden")) {
        UI.renderChallengeList();
      }
      UI.updateChallengeBadge();
    }
  },

  send(payload: ChatPayload, info: string, applyLocally?: boolean): boolean {
    // `href` makes the update's info message in the chat tappable: the
    // messenger then starts this app at <root>/<href> and DeepLink takes over.
    const href = DeepLink.forPayload(payload);
    // Apply optimistically. Messengers are allowed to drop updates (e.g. when
    // the user may not post), and some do not replay the own update, so we
    // cannot rely on the listener echoing it back.
    try {
      // Only `payload` and `info` are set (plus `href` where it applies).
      // `summary` would repeat the same text beside the app icon, and `notify`
      // would push a ping for every challenge and result - neither is wanted.
      const update: SendingStatusUpdate<ChatPayload> = { payload, info };
      if (href) update.href = href;
      window.webxdc.sendUpdate(update, "");
    } catch (e) {
      toast(t("toast.sendFailed"));
      return false;
    }
    if (applyLocally) Chat.applySeen(payload);
    return true;
  },

  // de-duplicated local application of an update (own sends + listener)
  applied: new Set<string>(),
  applySeen(payload: ChatPayload | null | undefined): void {
    const key =
      payload && payload.t === "challenge" ? "c:" + Chat.idFor(payload) : null;
    if (key) {
      if (Chat.applied.has(key)) return;
      Chat.applied.add(key);
    }
    Chat.handleUpdate({ payload });
  },

  /** The name to post under. Startup guarantees it is set before any send. */
  name(): string {
    return Chat.selfName || t("ui.you");
  },

  idFor(p: ChatPayload | null | undefined): string | null {
    return p && p.seed != null ? String(p.seed) : null;
  },

  metaFromPayload(
    p: ChatPayload,
    creator: string,
    creatorAddr: string | null,
  ): ChallengeMeta {
    return {
      seed: Number(p.seed),
      creator,
      creatorAddr,
      playerCount: p.playerCount as number,
      botLevel: p.botLevel as IntelligenceLevel,
      mapSize: p.mapSize as MapSizeName,
      density: p.density as DensityName,
      humanIndex: p.humanIndex as number,
      landMass: (p.landMass as number) || MAP_SIZES[p.mapSize as MapSizeName],
      created: (p.created as number) || 0,
    };
  },

  describeMap(meta: ChallengeMeta): string {
    return t("chat.mapDetails", {
      difficulty: intelligenceName(meta.botLevel),
      size: mapSizeName(meta.mapSize),
      players: meta.playerCount,
      seed: meta.seed,
    });
  },

  challengeInfoText(meta: ChallengeMeta): string {
    const day = Daily.dateOf(meta && meta.seed);
    if (day)
      return t("chat.sharedDaily", {
        name: Chat.name(),
        date: Daily.label(day),
      });
    return t("chat.sharedChallenge", {
      name: Chat.name(),
      difficulty: intelligenceName(meta.botLevel),
      size: mapSizeName(meta.mapSize),
      players: meta.playerCount,
      seed: meta.seed,
    });
  },

  resultInfoText(
    setup: Partial<ChallengeMeta>,
    victory: boolean,
    round: number,
    aborted: boolean,
  ): string {
    const key = aborted ? "GaveUp" : victory ? "Beat" : "Lost";
    const day = Daily.dateOf(setup && setup.seed);
    if (day) {
      const level = (setup.mode || setup.botLevel) as IntelligenceLevel;
      const modeSuffix = t("mode.suffix", { mode: intelligenceName(level) });
      return t("chat.result" + key + "Daily", {
        name: Chat.name(),
        date: Daily.label(day),
        round,
        modeSuffix,
      }).replace(/\s+$/, "");
    }
    return t("chat.result" + key, {
      name: Chat.name(),
      round,
      map: Chat.describeMap(setup as ChallengeMeta),
    });
  },

  sendChallenge(meta: ChallengeMeta): boolean {
    return Chat.send(
      Object.assign(
        {
          t: "challenge" as const,
          creator: Chat.name(),
          creatorAddr: Chat.selfAddr,
        },
        meta,
      ),
      Chat.challengeInfoText(meta),
      true,
    );
  },

  sendResult(
    id: string | null,
    victory: boolean,
    round: number,
    aborted: boolean,
    mode?: IntelligenceLevel | null,
    cfgIn?: ChallengeMeta | GameConfig | null,
    applyLocally?: boolean,
  ): boolean {
    const c = id ? Chat.challenges.get(id) : null;
    const cfg = cfgIn || (c && c.meta) || null;
    const setup: Partial<ChallengeMeta> = cfg
      ? {
          // a stored seed may be a string; ids and payloads use numbers
          seed: Number(cfg.seed),
          playerCount: cfg.playerCount,
          humanIndex: cfg.humanIndex,
          botLevel: cfg.botLevel,
          mapSize: cfg.mapSize,
          density: cfg.density,
        }
      : {};
    if (Daily.dateOf(setup.seed) && mode) {
      setup.mode = mode;
      setup.botLevel = mode;
    }
    return Chat.send(
      Object.assign(
        {
          t: "result" as const,
          addr: Chat.selfAddr,
          name: Chat.name(),
          victory,
          round,
          aborted: !!aborted,
          created: Date.now(),
        },
        setup,
      ),
      Chat.resultInfoText(setup, victory, round, aborted),
      applyLocally,
    );
  },

  // best result per challenge (by player)
  bestFor(id: string): ChallengeResult | null {
    const c = Chat.challenges.get(id);
    if (!c) return null;
    let best = null;
    for (const r of c.results) {
      if (r.addr !== Chat.selfAddr) continue;
      if (
        !best ||
        (r.victory && !best.victory) ||
        (r.victory === best.victory && r.round < best.round && !r.aborted)
      )
        best = r;
    }
    return best;
  },
};

// ---------------------------------------------------------------------------
// Game flow
// ---------------------------------------------------------------------------
const Flow = {
  prefsFromSettings() {
    App.prefs.showEnemyTurns = $input("pref-show-enemy-turns").checked;
    App.prefs.enemySpeed = parseInt($select("pref-enemy-speed").value, 10);
    App.prefs.warnForgotten = $input("pref-warn-forgotten").checked;
    Store.set("prefs", App.prefs);
  },

  loadPrefs() {
    const p = Store.get("prefs", null);
    if (p) Object.assign(App.prefs, p);
    $input("pref-show-enemy-turns").checked = App.prefs.showEnemyTurns;
    $select("pref-enemy-speed").value = String(App.prefs.enemySpeed);
    $input("pref-warn-forgotten").checked = App.prefs.warnForgotten;
  },

  setupFromConfig(cfg: SetupConfig): GameState {
    const players: GamePlayer[] = [];
    for (let i = 0; i < cfg.playerCount; i++) {
      players.push({
        index: asPlayerIndex(i),
        type: (i === cfg.humanIndex ? "HUMAN" : "BOT") as GamePlayer["type"],
        roundOfDefeat: null,
      });
    }
    const gs = GameStateHelper.createEmpty();
    GameStateHelper.initializeMap(
      gs,
      players,
      cfg.landMass,
      cfg.density,
      null,
      cfg.seed,
    );
    gs.botIntelligence = cfg.botLevel;
    gs.challengeId = cfg.challengeId || null;
    gs.config = {
      seed: cfg.seed,
      playerCount: cfg.playerCount,
      humanIndex: cfg.humanIndex,
      botLevel: cfg.botLevel,
      mapSize: cfg.mapSize,
      density: cfg.density,
      landMass: cfg.landMass,
      challengeId: cfg.challengeId || null,
    };
    return gs;
  },

  MENU_MAP: {
    seed: 1796203156215,
    playerCount: 6,
    humanIndex: 0,
    botLevel: "LEVEL_2",
    mapSize: "SMALL",
    density: "MEDIUM",
    landMass: MAP_SIZES.SMALL,
  } as SetupConfig,

  menuPreview(): void {
    const gs = Flow.setupFromConfig(Flow.MENU_MAP);
    App.renderer?.updateGameState(gs);
    layoutForMap(gs, { left: 8, bottom: 8, right: 8, top: 8 });
  },

  startFromSetup(): void {
    // The chosen colour lives in Setup.values.humanIndex (set by renderColors).
    // This used to read a `data-selected` attribute that nothing ever wrote, so
    // the picked colour was silently ignored and player 1 was always used.
    Setup.clampHumanIndex();
    const humanIndex = Setup.values.humanIndex | 0;
    const count = parseInt(Setup.values.numbots, 10) + 1;
    if (humanIndex >= count) {
      toast(t("toast.colorNotOccupied"));
      return;
    }
    let seed = parseInt($input("seed-input").value, 10);
    if (!isFinite(seed) || seed < 0) seed = Daily.randomSeed();
    const cfg: SetupConfig = {
      seed,
      playerCount: count,
      humanIndex,
      botLevel: Setup.values.difficulty,
      mapSize: Setup.values.mapsize,
      density: Setup.values.density,
      landMass: MAP_SIZES[Setup.values.mapsize],
    };
    // Opened from a link: if nothing was changed, play it as that map so the
    // result is reported back to the chat. Editing any value turns it back into
    // a normal game.
    let challenge: string | null = null;
    const link = Setup.challenge;
    if (link) {
      const c = link.cfg;
      // A daily lets the player pick the difficulty; that choice is reported in
      // the chat line, so it must not count as "the setup was changed".
      const isDaily = Daily.isDaily(c.seed);
      const same =
        c.seed === cfg.seed &&
        c.playerCount === cfg.playerCount &&
        c.humanIndex === cfg.humanIndex &&
        (isDaily || c.botLevel === cfg.botLevel) &&
        c.mapSize === cfg.mapSize &&
        Setup.densityName(c.density) === Setup.densityName(cfg.density);
      if (same) challenge = String(cfg.seed);
    }
    Setup.setMode(false);
    this.beginGame(cfg, challenge);
  },

  beginGame(cfg: SetupConfig, challenge?: string | null): void {
    App.challengeReported = false;
    App.undoStack = [];
    Store.remove("game");
    Store.remove("save");
    App.gameOverShown = false;
    App.spectating = false;
    App.gs = Flow.setupFromConfig(cfg);
    if (challenge) App.gs.challengeId = challenge;
    hideAllOverlays();
    show("hud");
    syncMusic();
    Store.remove("save");
    layoutForMap(App.gs);
    UI.onGameStateChanged(true);
    App.maybeStartEnemyTurn();
    if (App.gs.challengeId) Flow.announceChallenge();
  },

  // True while the running game is the challenge of the day.
  isDaily(gs?: GameState | null): boolean {
    const g = gs || App.gs;
    return !!(g && g.config && Daily.isDaily(g.config.seed));
  },

  // Is this map already in the chat? Either it was played from a link, or a
  // challenge for its seed is known. Dailies are in every chat by definition.
  alreadyShared(gs?: GameState | null): boolean {
    const g = gs || App.gs;
    if (!g || !g.config) return false;
    if (Flow.isDaily(g)) return true;
    if (g.challengeId != null) return true;
    return Chat.challenges.has(String(g.config.seed));
  },

  // Build the payload for "I beat this map in round N — can you?"
  challengeMetaFromState(
    gs: GameState,
    round?: number | null,
  ): ChallengeMeta | null {
    const cfg = gs.config;
    if (!cfg) return null;
    return {
      seed: cfg.seed as number,
      playerCount: cfg.playerCount,
      botLevel: cfg.botLevel,
      mapSize: cfg.mapSize,
      density: cfg.density,
      humanIndex: cfg.humanIndex,
      landMass: cfg.landMass,
      round: round == null ? null : round,
      created: Date.now(),
    };
  },

  announceChallenge(): void {
    const c =
      App.gs && App.gs.challengeId != null
        ? Chat.challenges.get(App.gs.challengeId)
        : null;
    if (c && c.meta && c.meta.creator)
      toast(t("ui.challengeBy", { creator: c.meta.creator }), 2600);
  },

  snapshot(): GameStateData {
    return GameStateHelper.serialize(App.gs as GameState);
  },

  pushUndo(): void {
    App.undoStack.push(Flow.snapshot());
    if (App.undoStack.length > 200) App.undoStack.shift();
    Flow.saveGame();
  },

  clearUndo(): void {
    const had = App.undoStack.length > 0;
    App.undoStack = [];
    if (!had) return;
    const bundle = Store.get<GameBundle | null>("game", null);
    if (bundle) Store.trySet("game", { save: bundle.save, undo: [] });
  },

  saveGame(): void {
    if (!App.gs || Flow.isGameOver()) return;
    const stack = App.undoStack;
    const bundle = {
      save: Flow.snapshot(),
      undo: stack as GameStateData[] | null,
    };
    if (!Store.trySet("game", bundle)) {
      App.undoStack = [];
      if (!Store.trySet("game", { save: bundle.save, undo: null })) {
        Store.set("save", bundle.save);
      }
    }
  },

  restoreIfAny(): boolean {
    const bundle = Store.get<GameBundle | null>("game", null);
    const save = bundle
      ? bundle.save
      : Store.get<GameStateData | null>("save", null);
    if (!save) return false;
    try {
      const gs = GameStateHelper.fromSerialized(save);
      if (!gs || !gs.tiles || gs.tiles.length === 0) return false;
      App.gs = gs;
      App.undoStack = (
        bundle && Array.isArray(bundle.undo) ? bundle.undo : []
      ).slice();
      hideAllOverlays();
      show("hud");
      syncMusic();
      layoutForMap(gs);
      UI.onGameStateChanged(true);
      App.maybeStartEnemyTurn();
      return true;
    } catch (e) {
      return false;
    }
  },

  isGameOver(): boolean {
    if (!App.gs) return false;
    const alive = App.gs.players.filter((p) => p.roundOfDefeat == null);
    return alive.length <= 1 || App.gs.winner != null;
  },

  human(): GamePlayer | null {
    return (App.gs && App.gs.players.find((p) => p.type === "HUMAN")) || null;
  },

  activeIsHuman(): boolean {
    return App.activeIsHuman();
  },

  maybeStartEnemyTurn(): void {
    return App.maybeStartEnemyTurn();
  },

  // While spectating, the defeated human seat has no kingdoms left; skip it.
  autoPlaySeat(): void {
    if (!App.gs || !App.spectating) return;
    const active = App.gs.players[App.gs.playerTurn];
    if (active.type !== "HUMAN") {
      Flow.startEnemyTurn();
      return;
    }
    setTimeout(
      () => {
        if (!App.gs || !App.spectating) return;
        GameStateHelper.endTurn(App.gs);
        App.gs.activeKingdom = null;
        UI.onGameStateChanged(false);
        if (Flow.checkGameEnd()) return;
        App.maybeStartEnemyTurn();
      },
      App.prefs.showEnemyTurns ? 400 : 0,
    );
  },

  // Drives one bot turn, yielding between steps so the UI can animate it.
  startEnemyTurn(): void {
    if (!App.gs) return;
    const active = App.gs.players[App.gs.playerTurn];
    if (active.type !== "BOT") return;
    App.enemyRunning = true;
    UI.updateHud();
    const intel = INTELLIGENCE[App.gs.botIntelligence] || INTELLIGENCE.LEVEL_1;
    App.botGenerator = BotAi.doTurn(App.gs, intel);
    const speed =
      App.prefs.showEnemyTurns && !App.skipEnemyDisplay
        ? App.prefs.enemySpeed
        : 0;
    if (speed === 0) {
      // fast-forward without rendering intermediate states
      for (;;) {
        const r = App.botGenerator.next();
        if (r.done) break;
      }
      App.botGenerator = null;
      App.enemyRunning = false;
      Flow.finishEnemyTurn();
      return;
    }
    const step = () => {
      App.botTimer = null;
      if (!App.gs || !App.botGenerator) return;
      const r = App.botGenerator.next();
      if (r.done) {
        App.botGenerator = null;
        App.enemyRunning = false;
        Flow.finishEnemyTurn();
        return;
      }
      (App.renderer as MapRenderer).updateGameState(App.gs);
      UI.updateHud();
      App.botTimer = setTimeout(step, speed);
    };
    App.botTimer = setTimeout(step, speed);
  },

  skipEnemyTurn(): void {
    if (!App.gs || App.botGenerator == null) return;
    App.skipEnemyDisplay = true;
    if (App.botTimer) {
      clearTimeout(App.botTimer);
      App.botTimer = null;
    }
    for (;;) {
      const r = App.botGenerator.next();
      if (r.done) break;
    }
    App.botGenerator = null;
    App.enemyRunning = false;
    Flow.finishEnemyTurn();
  },

  stopEnemyTurn(): void {
    if (App.botTimer) {
      clearTimeout(App.botTimer);
      App.botTimer = null;
    }
    App.botGenerator = null;
    App.enemyRunning = false;
  },

  finishEnemyTurn(): void {
    if (!App.gs) return;
    // end the bot's turn
    GameStateHelper.endTurn(App.gs);
    App.gs.activeKingdom = null;
    Flow.clearUndo();
    UI.onGameStateChanged(false);
    if (Flow.checkGameEnd()) return;
    if (App.activeIsHuman() && App.gs.heldObject == null) {
      // fresh human turn
      Flow.saveGame();
    }
    App.maybeStartEnemyTurn();
  },

  checkGameEnd(): boolean {
    if (!App.gs) return false;
    const alive = App.gs.players.filter((p) => p.roundOfDefeat == null);
    const human = Flow.human();
    const humanDefeated = human == null || human.roundOfDefeat != null;
    if (alive.length <= 1 || App.gs.winner != null) {
      if (!App.gameOverShown) {
        App.spectating = false;
        UI.showGameOver(
          !App.spectating,
          humanDefeated && App.gs.winner !== (human ? human.index : -1),
        );
      }
      return true;
    }
    if (humanDefeated && !App.spectating) {
      if (!App.gameOverShown) UI.showDefeatedDialog();
      return true;
    }
    return false;
  },

  // Report the end of a challenge game exactly once per session.
  reportChallengeEnd(
    victory: boolean,
    round: number,
    aborted?: boolean,
  ): boolean {
    const gs = App.gs as GameState;
    const id = gs.challengeId;
    if (!id) return false;
    if (App.challengeReported) return false;
    App.challengeReported = true;
    const cfg = gs.config || null;
    const sent = Chat.sendResult(
      id,
      victory,
      round,
      !!aborted,
      cfg && cfg.botLevel,
      cfg,
    );
    const c = Chat.challenges.get(id);
    if (c) UI.renderChallengeList();
    return sent;
  },

  // ---------- player input handling ----------
  onTap(worldX: number, worldY: number): void {
    if (!App.gs || !Flow.activeIsHuman() || App.enemyRunning || App.spectating)
      return;
    const gs = App.gs;
    const hex = HexMapHelper.worldCoordsToHexCoords({ x: worldX, y: worldY });
    const tile = GameStateHelper.tileAt(gs, hex);
    const player = gs.players[gs.playerTurn];
    const now = Date.now();
    const key = hex.x + "," + hex.y;
    App.lastTap = { key, time: now };

    GameStateHelper.prepare(gs);
    let didSomething = false;

    // clicking a tile of the active player's kingdom selects that kingdom
    if (
      tile != null &&
      tile.player === player.index &&
      tile.kingdom != null &&
      gs.heldObject == null &&
      InputValidationHelper.checkChangeActiveKingdom(gs, player.index, tile)
    ) {
      Sound.play("click");
      Flow.tryMove({ type: "ACTIVATE_KINGDOM", pos: tile.pos });
    } else if (tile != null) {
      if (gs.heldObject == null) {
        if (InputValidationHelper.checkPickupObject(gs, player.index, tile)) {
          Flow.tryMove({ type: "PICK_UP", pos: tile.pos });
        }
      } else {
        if (tile.player === player.index) {
          if (InputValidationHelper.checkCombineUnits(gs, player.index, tile)) {
            Flow.tryMove({ type: "COMBINE_UNITS", pos: tile.pos });
          } else if (
            InputValidationHelper.checkPlaceOwn(gs, player.index, tile)
          ) {
            Flow.tryMove({ type: "PLACE_OWN", pos: tile.pos });
          }
        } else if (InputValidationHelper.checkConquer(gs, player.index, tile)) {
          Flow.tryMove({ type: "CONQUER", pos: tile.pos });
        }
      }
    }
    UI.onGameStateChanged(false);
  },

  tryMove(move: PlayerMove): boolean {
    const gs = App.gs;
    if (!gs) return false;
    GameStateHelper.prepare(gs);
    const player = gs.players[gs.playerTurn];
    if (
      !InputValidationHelper.checkPlayerMove(
        gs,
        player.index,
        move,
        App.undoStack.length > 0,
      )
    )
      return false;
    const tile = move.pos ? GameStateHelper.tileAt(gs, move.pos) : null;
    const target = tile != null ? tile.content : null;
    const held = gs.heldObject;
    if (move.type !== "ACTIVATE_KINGDOM") Flow.pushUndo();
    GameStateHelper.applyPlayerMove(gs, move);
    GameStateHelper.prepare(gs);
    Flow.playMoveSound(move, target, held);
    Flow.afterHumanMove(move);
    return true;
  },

  playMoveSound(
    move: PlayerMove,
    target: Content | null,
    held: Content | null,
  ): void {
    switch (move.type) {
      case "COMBINE_UNITS":
        Sound.play("upgrade");
        return;
      case "BUY_PEASANT":
        if (held != null && held.k === "unit") Sound.play("upgrade");
        return;
      case "PLACE_OWN":
        if (held != null && held.k === "tower") Sound.play("setup");
        else if (Content.isBlocking(target)) Sound.play("whoosh");
        return;
      case "CONQUER":
        Sound.play(
          target != null &&
            (target.k === "unit" ||
              target.k === "capital" ||
              target.k === "tower")
            ? "metalhit"
            : "whoosh",
        );
        return;
      default:
        return;
    }
  },

  afterHumanMove(move: PlayerMove): void {
    // `dirty` is not read anywhere and copy() does not save it; kept as-is.
    (App.gs as GameState & { dirty?: boolean }).dirty = true;
    UI.onGameStateChanged(false);
    Flow.saveGame();
    if (App.pendingMoveTimer) clearTimeout(App.pendingMoveTimer);
    // only offer "all moves done" feedback after moves that consume a unit
    const consumesUnit =
      move &&
      (move.type === "PLACE_OWN" ||
        move.type === "CONQUER" ||
        move.type === "COMBINE_UNITS");
    if (!consumesUnit) return;
    App.pendingMoveTimer = setTimeout(() => {
      if (!App.gs || !Flow.activeIsHuman() || App.enemyRunning) return;
      if (App.gs.heldObject != null) return;
      if (Flow.allMovesDone()) UI.showHint(t("hud.allMovesDone"));
    }, 500);
  },

  willMergeOnBuy(): boolean {
    const gs = App.gs;
    if (gs == null || !Flow.canBuyFromSelection()) return false;
    const held = gs.heldObject;
    return held != null && held.k === "unit";
  },

  canBuyFromSelection(): boolean {
    return !!(
      App.gs &&
      App.gs.activeKingdom != null &&
      Flow.activeIsHuman() &&
      !App.enemyRunning
    );
  },

  buyPeasant(): void {
    if (!Flow.canBuyFromSelection()) return;
    if (Flow.tryMove({ type: "BUY_PEASANT" })) {
      const held = App.gs && App.gs.heldObject;
      if (held && held.k === "unit" && held.t === "BARON") {
        // upgrades keep the held object; nothing else to do
      }
    } else {
      toast(t("toast.notEnoughPeasant"));
    }
  },

  buyTower(): void {
    if (!Flow.canBuyFromSelection()) return;
    if (!Flow.tryMove({ type: "BUY_TOWER" })) toast(t("toast.notEnoughTower"));
  },

  undo(): void {
    if (!App.gs || !Flow.activeIsHuman() || App.enemyRunning) return;
    if (App.undoStack.length === 0) {
      toast(t("toast.nothingToUndo"));
      return;
    }
    const snap = App.undoStack.pop();
    App.gs = GameStateHelper.fromSerialized(snap as GameStateData);
    App.lastTap = { key: null, time: 0 };
    UI.onGameStateChanged(false);
    Flow.saveGame();
  },

  endTurnClick(): void {
    if (!App.gs || !Flow.activeIsHuman() || App.enemyRunning) return;
    if (App.gs.heldObject != null) {
      toast(t("toast.placeFirst"));
      return;
    }
    const forgotten = App.prefs.warnForgotten
      ? GameStateHelper.getFirstForgottenKingdom(App.gs)
      : null;
    if (forgotten != null) {
      dialog(t("dlg.endTurn.title"), t("dlg.endTurn.text"), [
        { label: t("dlg.endTurn.yes"), action: () => Flow.endTurn() },
        { label: t("dlg.endTurn.keep"), subtle: true },
      ]);
      return;
    }
    Flow.endTurn();
  },

  endTurn(): void {
    if (!App.gs) return;
    Flow.clearUndo();
    GameStateHelper.endTurn(App.gs);
    App.gs.activeKingdom = null;
    App.lastTap = { key: null, time: 0 };
    UI.onGameStateChanged(false);
    if (Flow.checkGameEnd()) return;
    App.maybeStartEnemyTurn();
  },

  allMovesDone(): boolean {
    const gs = App.gs as GameState;
    const activeIndex = gs.players[gs.playerTurn].index;
    for (const k of gs.kingdoms) {
      if (k.player !== activeIndex) continue;
      for (const ti of k.tiles) {
        const tile = gs.tiles[ti];
        if (
          tile.content != null &&
          tile.content.k === "unit" &&
          tile.content.canAct
        )
          return false;
      }
      if (k.savings >= UNITS.PEASANT.cost && Flow.hasEmptyTile(k)) return false;
    }
    return true;
  },

  // Whether a kingdom has a tile a bought unit could be put on.
  hasEmptyTile(k: Kingdom): boolean {
    for (const ti of k.tiles)
      if (App.gs?.tiles[ti]?.content == null) return true;
    return false;
  },

  shareResult(): boolean {
    const gs = App.gs;
    if (!gs || !gs.config) return false;
    if (Flow.isDaily(gs)) return false;
    const id = String(gs.config.seed);
    const round = gs.winningRound || gs.round;
    const human = Flow.human();
    const victory =
      gs.winner != null && human != null && gs.winner === human.index;
    gs.challengeId = id;
    if (gs.config) gs.config.challengeId = id;
    if (App.challengeReported) return false;
    App.challengeReported = true;
    const sent = Chat.sendResult(
      id,
      victory,
      round,
      false,
      gs.config.botLevel,
      gs.config,
      true,
    );
    if (sent) toast(t("toast.resultShared"));
    return sent;
  },

  shareCurrentChallenge(): boolean {
    const gs = App.gs;
    if (!gs) return false;
    // A daily is not shareable: everyone already has the day, and posting its
    // settings as a challenge would put a duplicate map in the chat. Whoever
    // gets here (the menu hides the row) keeps their game untouched.
    if (Flow.isDaily(gs)) return false;
    const meta = Flow.challengeMetaFromState(gs);
    if (!meta) {
      toast(t("toast.noShareable"));
      return false;
    }
    if (!Chat.sendChallenge(meta)) return false;
    gs.challengeId = String(meta.seed);
    if (gs.config) gs.config.challengeId = gs.challengeId;
    App.challengeReported = false;
    toast(t("toast.challengeShared"));
    Flow.saveGame();
    return true;
  },
};

// ---------------------------------------------------------------------------
// Setup screen state
// ---------------------------------------------------------------------------
/** The setup dialog's state. `numbots` stays a string because it comes straight
 *  from the DOM and is parsed where it is used. */
interface SetupValues {
  difficulty: IntelligenceLevel;
  mapsize: MapSizeName;
  density: DensityName;
  numbots: string;
  humanIndex: number;
}

type PickerKey = "difficulty" | "mapsize" | "density" | "numbots";

const DAILY_HIDDEN: PickerKey[] = ["mapsize", "density", "numbots"];

/** A challenge the setup dialog is previewing. */
interface SetupChallenge {
  cfg: LinkConfig;
  kind: "shared" | "daily";
}

const Setup = {
  values: {
    difficulty: "LEVEL_3",
    mapsize: "MEDIUM",
    // Compact. This is the single source of truth: Setup.init() applies these
    // values to the dialog, so the `class="active"` in index.html must match or
    // it will be overridden on startup.
    density: "DENSE",
    numbots: "5",
    humanIndex: 0,
  } as SetupValues,
  // Set when the dialog was opened from a challenge deep link: the game that
  // Start begins is that challenge, not a fresh one.
  challenge: null as SetupChallenge | null,

  // Setup.values doubles as the dialog's state AND the stored preference, so a
  // challenge preview has to snapshot the player's own settings and restore
  // them, otherwise previewing someone's map would silently change the default
  // for the next normal game.
  saved: null as SetupValues | null,

  PICKERS: {
    difficulty: {
      values: Object.keys(INTELLIGENCE),
      label: (v: string) => t("diff." + v),
    },
    mapsize: {
      values: Object.keys(MAP_SIZES),
      label: (v: string) => t("size." + v),
    },
    density: {
      values: Object.keys(DENSITIES),
      label: (v: string) => t("density." + v),
    },
    numbots: {
      values: ["1", "2", "3", "4", "5"],
      label: (v: string) => v,
    },
  } as unknown as Record<
    PickerKey,
    { values: string[]; label: (v: string) => string }
  >,
  locked: false, // true while the challenge of the day is open

  clampHumanIndex(): void {
    const count = parseInt(Setup.values.numbots, 10) + 1;
    if (Setup.values.humanIndex >= count) {
      Setup.values.humanIndex = 0;
      Store.set("setup", Setup.values);
    }
  },

  showValues(): void {
    Setup.clampHumanIndex();
    for (const key of Object.keys(Setup.PICKERS) as PickerKey[]) {
      const spec = Setup.PICKERS[key];
      $(key).textContent = spec.label(String(Setup.values[key]));
    }
    Setup.renderColors();
    Setup.renderPreview();
  },

  dropPreview(): void {
    if (Setup.challenge) return;
    App.gs = null;
    App.renderer?.clear();
  },

  renderPreview(reframe?: boolean): void {
    if ($("setup").classList.contains("hidden")) return;
    const seed = parseInt($input("seed-input").value, 10);
    const cfg: SetupConfig = {
      seed: isFinite(seed) && seed >= 0 ? seed : 0,
      playerCount: parseInt(Setup.values.numbots, 10) + 1,
      humanIndex: Setup.values.humanIndex,
      botLevel: Setup.values.difficulty,
      mapSize: Setup.values.mapsize,
      density: Setup.values.density,
      landMass: MAP_SIZES[Setup.values.mapsize],
    };
    App.gs = Flow.setupFromConfig(cfg);
    UI.onGameStateChanged(true);
    if (reframe) Setup.framePreview();
  },

  framePreview(): void {
    if (!App.gs || $("setup").classList.contains("hidden")) return;
    const panel = $("setup").querySelector(".panel") as HTMLElement;
    const top = panel.getBoundingClientRect().top;
    const side = Math.max(
      8,
      Math.round((window.innerWidth - panel.offsetWidth) / 2),
    );
    layoutForMap(App.gs, {
      left: side,
      right: side,
      top: 12,
      bottom: Math.max(8, Math.round(window.innerHeight - top + 12)),
    });
  },

  // The density is a name in the UI but a number in the generator (Densities
  // enum: LOOSE 3, MEDIUM 0, DENSE -3). Challenge payloads in the wild can
  // carry either, so normalise to the name the dialog uses.
  densityName(v: unknown): DensityName {
    if (typeof v === "string" && DENSITIES[v as DensityName] != null)
      return v as DensityName;
    for (const k of Object.keys(DENSITIES))
      if (DENSITIES[k as DensityName] === v) return k as DensityName;
    return "MEDIUM";
  },

  // Fills the dialog from a challenge config without starting anything. The
  // values live in the dialog only; cancelling leaves the player's own saved
  // preferences (Store "setup") untouched.
  prefill(cfg: LinkConfig): void {
    Setup.saved = Object.assign({}, Setup.values);
    Setup.challenge = { cfg: Object.assign({}, cfg), kind: "shared" };
    Setup.values.difficulty = cfg.botLevel;
    Setup.values.mapsize = cfg.mapSize;
    Setup.values.density = Setup.densityName(cfg.density);
    Setup.values.numbots = String(Math.max(1, cfg.playerCount - 1));
    Setup.values.humanIndex = cfg.humanIndex;
    $input("seed-input").value = String(cfg.seed);
    Setup.showValues();
    Setup.renderPreview();
    Setup.setMode("shared");
    Setup.framePreview();
  },

  // Opens the New Game dialog pre-filled with today's map. Same dialog as a
  // shared challenge, so the player can see what they are about to play.
  // Opens today's dialog, or the dialog for a shared link's day. A past day is
  // still playable so an old message stays useful; the reporting below treats
  // it like any other daily.
  openDaily(day?: string): void {
    const meta = Daily.meta(day || Daily.key());
    hide("menu");
    show("setup");
    Setup.prefill(meta);
    if (Setup.challenge) Setup.challenge.kind = "daily";
    Setup.setMode("daily");
    Setup.framePreview();
  },

  // Disables the setup controls. Used for the daily challenge, where every
  // player must get the identical map. The player's own values are restored by
  // setMode(false), so nothing leaks into a later normal game.
  // `on` is false | "shared" | "daily". A daily keeps the difficulty editable,
  // because that choice is reported in the chat line.
  lock(on: boolean | "shared" | "daily"): void {
    // Guard the handlers as well as the buttons: a disabled button does not stop
    // a programmatic click, and a changed setting would silently make the daily
    // a different game from everyone else's.
    Setup.locked = !!on;
    const daily = on === "daily";
    $("seed-row").classList.toggle("hidden", !!on);
    for (const key of DAILY_HIDDEN)
      $(key).closest(".setup-row")?.classList.toggle("hidden", daily);
    // difficulty is the one control a daily leaves editable, so it is handled
    // separately: locking is not additive, a previous lock must be undone
    const free = daily ? "difficulty" : null;
    const controls: [string, PickerKey | null][] = [
      ["setup-color", null],
      ...(Object.keys(Setup.PICKERS) as PickerKey[]).map(
        (k): [string, PickerKey] => [k, k],
      ),
      ["seed-input", null],
      ["btn-random-seed", null],
    ];
    for (const [id, key] of controls) {
      const el = $<HTMLButtonElement | HTMLInputElement>(id);
      const locked = !!on && key !== free;
      el.disabled = locked;
      el.classList.toggle("self-disabled", locked);
    }
  },

  // Banner + button label: makes it obvious that Start begins a shared
  // challenge (and that leaving the values alone plays the identical map).
  setMode(on: boolean | "shared" | "daily"): void {
    // `on` is false | "shared" | "daily"
    // Everything except the difficulty is locked for a daily: changing those
    // would silently turn it into a different game. lock() takes the mode
    // itself, not a boolean, so it knows what to leave editable.
    Setup.lock(on);
    const title = $("setup-title");
    if (title) {
      title.textContent =
        on && Setup.challenge
          ? mapTitle(Setup.challenge.cfg as ChallengeMeta)
          : t("menu.newGame");
    }
    $("btn-start").textContent = on
      ? t("setup.startChallenge")
      : t("setup.start");
    if (!on) {
      Setup.challenge = null;
      if (Setup.saved) {
        Object.assign(Setup.values, Setup.saved);
        Setup.saved = null;
        Store.set("setup", Setup.values);
        // repaint the dialog so the restored values are what is shown
        Setup.showValues();
      }
    }
  },
  init(): void {
    const saved = Store.get("setup", null);
    if (saved) Object.assign(Setup.values, saved);
    for (const key of Object.keys(Setup.PICKERS) as PickerKey[])
      $(key).onclick = () => Setup.openPicker(key);
    $("setup-color").onclick = () => Setup.openColorPicker();
    $("btn-random-seed").onclick = () => {
      if (Setup.locked) return;
      Setup.syncSeedUi(true);
    };
    $input("seed-input").addEventListener("input", () =>
      Setup.renderPreview(true),
    );
    Setup.showValues();
  },

  canChange(key: PickerKey | "humanIndex"): boolean {
    return (
      !Setup.locked ||
      (key === "difficulty" &&
        !!Setup.challenge &&
        Setup.challenge.kind === "daily")
    );
  },

  showPicker(
    title: string,
    options: HTMLElement[],
    pick: (btn: HTMLElement) => void,
  ): void {
    $("picker-title").textContent = title;
    const wrap = $("picker-options");
    wrap.innerHTML = "";
    for (const o of options) {
      o.onclick = () => {
        hide("picker");
        pick(o);
      };
      wrap.appendChild(o);
    }
    show("picker");
  },

  openPicker(key: PickerKey): void {
    if (!Setup.canChange(key)) return;
    const spec = Setup.PICKERS[key];
    const options = spec.values.map((v) => {
      const b = document.createElement("button");
      b.className =
        "option-btn hex" + (v === String(Setup.values[key]) ? " active" : "");
      b.setAttribute("data-value", v);
      b.textContent = spec.label(v);
      return b;
    });
    Setup.showPicker(
      t(key === "numbots" ? "setup.enemies" : "setup." + key),
      options,
      (btn) => {
        (Setup.values as unknown as Record<string, string | number>)[key] =
          btn.getAttribute("data-value") || "";
        Store.set("setup", Setup.values);
        if (key === "numbots") Setup.syncSeedUi();
        Setup.showValues();
        Setup.renderPreview(key !== "difficulty");
      },
    );
  },

  openColorPicker(): void {
    if (!Setup.canChange("humanIndex")) return;
    const count = parseInt(Setup.values.numbots, 10) + 1;
    const options = [] as HTMLElement[];
    for (let i = 0; i < count; i++) {
      const b = document.createElement("button");
      b.className =
        "swatch hex" + (i === Setup.values.humanIndex ? " active" : "");
      b.style.setProperty("--hex-face", PLAYER_COLOR_CSS[i]);
      b.title = t("setup.player", { n: i + 1 });
      b.setAttribute("aria-label", t("setup.player", { n: i + 1 }));
      options.push(b);
    }
    Setup.showPicker(t("setup.color"), options, (btn) => {
      Setup.values.humanIndex = options.indexOf(btn);
      Store.set("setup", Setup.values);
      Setup.showValues();
    });
  },

  renderColors(): void {
    const btn = $("setup-color");
    btn.style.setProperty(
      "--hex-face",
      PLAYER_COLOR_CSS[Setup.values.humanIndex],
    );
    btn.title = t("setup.color");
    btn.setAttribute("aria-label", t("setup.color"));
  },

  syncSeedUi(forceNew?: boolean): void {
    const input = $input("seed-input");
    if (forceNew || !input.value || input.value === "0") {
      // 13 digits like the original game. Retry on the rare same-millisecond
      // repeat so two New Games never share an island.
      let seed = Daily.randomSeed();
      for (let i = 0; i < 8 && String(seed) === input.value; i++)
        seed = Daily.randomSeed();
      input.value = String(seed);
      Setup.renderPreview(true);
    }
  },
};

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
const UI = {
  hudHeldObject: undefined as undefined,
  _hintTimer: null as ReturnType<typeof setTimeout> | null,
  _returnToGameAfterHowto: false,

  openMenu(): void {
    show("menu");
    $("menu-main").classList.remove("hidden");
    show("menu-logo");
    for (const id of ["menu-settings", "menu-about"]) hide(id);
    UI.updateChallengeBadge();
    Flow.menuPreview();
  },

  onGameStateChanged(full: boolean): void {
    if (!App.gs) return;
    (App.renderer as MapRenderer).updateGameState(App.gs);
    UI.updateHud();
    UI.updateHand(true);
  },

  updateHud(): void {
    const gs = App.gs;
    if (!gs) return;
    GameStateHelper.prepare(gs);
    const active = gs.players[gs.playerTurn];
    const human = Flow.human();
    const activeColor = PLAYER_COLOR_CSS[active.index];
    (
      $<SVGSVGElement>("turn-hex").querySelector("polygon") as SVGPolygonElement
    ).setAttribute("fill", activeColor);

    const line1 = $("hud-line1");
    const line2 = $("hud-line2");
    const bottom = $("hud-bottom");

    if (App.spectating) {
      line1.textContent = t("hud.spectating");
      line1.classList.remove("warn");
      line2.textContent = t("hud.roundEnemy", {
        round: gs.round,
        who: active.type === "HUMAN" ? "…" : t("hud.enemy"),
      });
      bottom.classList.add("enemy-turn");
      $button("btn-endturn").disabled = true;
      $button("btn-peasant").disabled = true;
      $button("btn-tower").disabled = true;
      $button("btn-undo").disabled = true;
      return;
    }
    if (App.gameOverShown) {
      const human = Flow.human();
      const humanWon =
        gs.winner != null && human != null && gs.winner === human.index;
      line1.textContent = humanWon
        ? t("hud.victory")
        : human == null || human.roundOfDefeat != null
          ? t("hud.defeat")
          : t("hud.gameOver");
      line1.classList.remove("warn");
      line2.textContent = t("hud.round", {
        round: gs.winningRound || gs.round,
      });
      bottom.classList.add("enemy-turn");
      $button("btn-endturn").disabled = true;
      $button("btn-peasant").disabled = true;
      $button("btn-tower").disabled = true;
      $button("btn-undo").disabled = true;
      return;
    }
    if (active.type === "BOT") {
      line1.textContent = t("hud.enemyTurn");
      line1.classList.remove("warn");
      line2.textContent = t("hud.round", { round: gs.round });
      bottom.classList.add("enemy-turn");
      $button("btn-endturn").disabled = true;
    } else {
      bottom.classList.remove("enemy-turn");
      $button("btn-endturn").disabled = false;
      const kingdom =
        gs.activeKingdom != null ? gs.kingdomById.get(gs.activeKingdom) : null;
      if (kingdom != null) {
        const income = GameStateHelper.getKingdomIncome(gs, kingdom);
        const salaries = GameStateHelper.getKingdomSalaries(gs, kingdom);
        const balance = income - salaries;
        const balanceText = balance < 0 ? String(balance) : "+" + balance;
        const bankrupt = kingdom.savings + balance < 0;
        line1.innerHTML = "";
        const span = document.createElement("span");
        span.textContent = t("hud.savings", {
          savings: kingdom.savings,
          balance: balanceText,
        });
        if (bankrupt) span.className = "warn";
        line1.appendChild(span);
        line2.textContent = t("hud.roundTurn", {
          round: gs.round,
          turn:
            active.index === (human ? human.index : -1)
              ? t("hud.yourTurn")
              : t("hud.enemy"),
        });
      } else {
        line1.textContent = t("hud.selectKingdom");
        line1.classList.remove("warn");
        line2.textContent = t("hud.round", { round: gs.round });
      }
    }
    const myKingdom =
      gs.activeKingdom != null ? gs.kingdomById.get(gs.activeKingdom) : null;
    const canBuy = active.type === "HUMAN" && myKingdom != null;
    $button("btn-peasant").disabled = !(canBuy && myKingdom.savings >= 10);
    $button("btn-tower").disabled = !(canBuy && myKingdom.savings >= 15);
    $button("btn-undo").disabled =
      !(active.type === "HUMAN" && App.undoStack.length > 0) ||
      App.enemyRunning;
    const skipping = App.enemyRunning && !App.spectating;
    const turnButtons = ["btn-undo", "btn-peasant", "btn-tower"] as const;
    for (const id of turnButtons) $(id).classList.toggle("gone", skipping);
    $button("btn-endturn").classList.toggle("hidden", skipping);
    $("btn-skip").classList.toggle("hidden", !skipping);
    UI.updateHand(false);
  },

  showMapDetails(): void {
    if (!App.gs) return;
    const cfg = App.gs.config;
    if (!cfg) return;
    const meta: ChallengeMeta = {
      seed: Number(cfg.seed),
      playerCount: cfg.playerCount,
      humanIndex: cfg.humanIndex,
      botLevel: cfg.botLevel,
      mapSize: cfg.mapSize,
      density: cfg.density,
      landMass: cfg.landMass,
    };
    const lines = [
      t("mapinfo.size", { size: mapSizeName(cfg.mapSize) }),
      t("mapinfo.density", { density: t("density." + cfg.density) }),
      t("mapinfo.enemies", { count: cfg.playerCount - 1 }),
      t("mapinfo.difficulty", { difficulty: intelligenceName(cfg.botLevel) }),
    ];
    dialog(mapTitle(meta), lines.join("\n"), [
      { label: t("ui.close"), primary: true },
    ]);
  },

  paintSprite(element: HTMLElement, name: string, boxPx: number): void {
    const sp = TextureAtlasHelper.sprite(name, 0);
    if (!sp.image) return; // sheets not decoded yet: painted again after load
    const ink = spriteInk(sp);
    const scale = boxPx / Math.max(ink.w, ink.h);
    element.style.imageRendering = "pixelated";
    element.style.backgroundRepeat = "no-repeat";
    element.style.backgroundImage = `url(${sp.image.src})`;
    element.style.backgroundSize =
      sp.image.naturalWidth * scale +
      "px " +
      sp.image.naturalHeight * scale +
      "px";
    const offX = boxPx / 2 - (ink.x + ink.w / 2) * scale - sp.x * scale;
    const offY = boxPx / 2 - (ink.y + ink.h / 2) * scale - sp.y * scale;
    element.style.backgroundPosition = `${offX}px ${offY}px`;
    element.style.width = boxPx + "px";
    element.style.height = boxPx + "px";
  },

  renderToolIcons(): void {
    for (const el of document.querySelectorAll<HTMLElement>(
      ".tool-icon[data-icon]",
    )) {
      const px = parseFloat(el.dataset.size || "46");
      UI.paintSprite(el, el.dataset.icon as string, px);
    }
  },

  updateHand(force?: boolean): void {
    const gs = App.gs;
    const hand = $("hand");
    if (!gs || gs.heldObject == null) {
      hand.classList.add("hidden");
      App.hudHeldObject = null;
      return;
    }
    const held = gs.heldObject;
    hand.classList.remove("hidden");
    const key =
      held.k +
      ":" +
      (held.k === "unit" ? held.t : "") +
      ":" +
      (held.k === "unit" && held.canAct ? 1 : 0);
    if (!force && key === App.hudHeldObject) return;
    App.hudHeldObject = key;
    const name = TextureAtlasHelper.regionNameForContent(held);
    const sp = TextureAtlasHelper.sprite(name, 0);
    const inner = $("hand-inner");
    // show the sprite by windowing its sheet with background positioning
    const scale = 52 / sp.w;
    inner.style.backgroundImage = `url(${sp.image.src})`;
    inner.style.backgroundSize =
      sp.image.naturalWidth * scale +
      "px " +
      sp.image.naturalHeight * scale +
      "px";
    inner.style.backgroundPosition = `${-sp.x * scale}px ${-sp.y * scale}px`;
    inner.style.width = sp.w * scale + "px";
    inner.style.height = sp.h * scale + "px";
    $("hand-count").textContent =
      Content.strength(held) > 0 ? String(Content.strength(held)) : "";
    $("hand-count").style.display =
      Content.strength(held) > 0 ? "block" : "none";
  },

  showHint(text: string): void {
    const hint = $("hint");
    hint.textContent = text;
    hint.classList.remove("hidden");
    if (this._hintTimer) clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => hint.classList.add("hidden"), 3200);
  },

  showGameOver(humanLost: boolean, redraw?: boolean): void {
    if (App.gameOverShown && !redraw) return;
    App.gameOverShown = true;
    const gs = App.gs as GameState;
    const human = Flow.human();
    const humanWon =
      gs.winner != null && human != null && gs.winner === human.index;
    const stillAlive = gs.players.filter((p) => p.roundOfDefeat == null).length;
    const defeatedEveryone = humanWon && stillAlive <= 1;
    const winRound = gs.winningRound || gs.round;
    let title, text;
    if (humanWon) {
      title = t("over.victoryTitle");
      text = defeatedEveryone
        ? t("over.allDefeated", { round: winRound })
        : t("over.surrendered", { round: winRound });
    } else {
      title = t("over.defeatTitle");
      if (gs.winner != null) {
        text =
          gs.winner === (human ? human.index : -1)
            ? t("over.wonRound", { round: winRound })
            : t("over.enemyMajority", { round: winRound });
      } else {
        text = t("over.allConquered", { round: gs.round });
      }
    }
    if (humanWon && !redraw) Sound.play("WLTK");
    $("gameover-title").textContent = title;
    $("gameover-text").textContent = text;
    Flow.reportChallengeEnd(humanWon, winRound, false);
    const buttons = $("gameover-buttons");
    buttons.innerHTML = "";
    const add = (label: string, cls: string, action: () => void): void => {
      const b = document.createElement("button");
      b.className = "big-btn " + cls;
      b.textContent = label;
      b.onclick = action;
      buttons.appendChild(b);
    };
    if (!Flow.alreadyShared(gs)) {
      add(t("over.shareMap"), "primary", () => {
        if (!Flow.shareResult()) return;
        UI.showGameOver(humanLost, true);
      });
    }
    add(t("over.newGame"), "", () => {
      flowLeaveGame("setup");
      Setup.setMode(false);
      Setup.syncSeedUi(true);
    });
    add(t("over.mainMenu"), "subtle", () => {
      flowLeaveGame("menu");
    });
    Store.remove("save");
    show("gameover");
    // freeze the HUD: it must not claim it is an enemy's turn behind the dialog
    UI.updateHud();
  },

  showDefeatedDialog(): void {
    const gs = App.gs as GameState;
    const round = (Flow.human() as GamePlayer).roundOfDefeat || gs.round;
    dialog(t("over.defeatTitle"), t("dlg.defeat.text", { round }), [
      {
        label: t("hud.spectating"),
        primary: true,
        action: () => {
          App.spectating = true;
          App.gameOverShown = false;
          App.maybeStartEnemyTurn();
        },
      },
      {
        label: t("over.newGame"),
        action: () => {
          Store.remove("save");
          Store.remove("game");
          Flow.clearUndo();
          App.gs = null;
          showOverlayOnly("setup");
          Setup.setMode(false);
          Setup.syncSeedUi(true);
        },
      },
      {
        label: t("over.mainMenu"),
        subtle: true,
        action: () => {
          Store.remove("save");
          Store.remove("game");
          Flow.clearUndo();
          App.gs = null;
          showOverlayOnly("menu");
          Flow.menuPreview();
        },
      },
    ]);
    Flow.reportChallengeEnd(false, round, false);
    Store.remove("save");
  },

  updateChallengeBadge(): void {
    const unseen = UI.unseenChallenges();
    const badge = $("challenge-badge");
    badge.textContent = String(unseen);
    badge.classList.toggle("visible", unseen > 0);
  },

  unseenChallenges(): number {
    const seen = Store.get<Record<string, boolean>>("challengesSeen", {}) || {};
    let count = 0;
    for (const id of Chat.challenges.keys()) if (!seen[id]) count++;
    return count;
  },

  markChallengesSeen(): void {
    const seen = Store.get<Record<string, boolean>>("challengesSeen", {}) || {};
    for (const id of Chat.challenges.keys()) seen[id] = true;
    Store.set("challengesSeen", seen);
    UI.updateChallengeBadge();
  },

  renderChallengeList(): void {
    const list = $("challenge-list");
    list.innerHTML = "";
    const items = [...Chat.challenges.values()].filter(
      (c): c is ChatChallenge & { meta: ChallengeMeta } => !!c.meta,
    );
    items.sort((a, b) => (b.meta.created || 0) - (a.meta.created || 0));
    if (items.length === 0) {
      const p = document.createElement("p");
      p.className = "small";
      p.textContent = t("list.empty");
      list.appendChild(p);
      return;
    }
    for (const c of items) {
      const m = c.meta;
      const div = document.createElement("div");
      div.className = "challenge-item";
      const info = document.createElement("div");
      info.className = "info";
      const day = Daily.dateOf(m.seed);
      // A link may point at another day than today's. Only today's may be
      // played from here (an old day is settled), but the card still names it.
      const today = day === Daily.key();
      const title = document.createElement("div");
      title.className = "title";
      title.textContent = mapTitle(m);
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = mapMetaText(m);
      info.appendChild(title);
      info.appendChild(meta);
      const mine = Chat.bestFor(String(c.meta.seed));
      if (mine) {
        const res = document.createElement("div");
        res.className = "meta";
        res.textContent = mine.aborted
          ? t("list.youGaveUp")
          : mine.victory
            ? t("list.yourBestWin", { round: mine.round })
            : t("list.yourBestLoss", { round: mine.round });
        if (mine.victory) res.classList.add("beaten");
        info.appendChild(res);
      }
      // everyone's reported results, so players can compare
      if (c.results.length > 0) {
        const board = document.createElement("div");
        board.className = "challenge-board";
        const sorted = c.results.slice().sort((a, b) => {
          if (a.aborted !== b.aborted) return a.aborted ? 1 : -1;
          if (a.victory !== b.victory) return a.victory ? -1 : 1;
          return (a.round || 1e9) - (b.round || 1e9);
        });
        for (const r of sorted) {
          const row = document.createElement("div");
          row.className =
            "board-row" + (r.addr === Chat.selfAddr ? " you" : "");
          const name = document.createElement("span");
          name.className = "board-name";
          name.textContent =
            (r.addr === Chat.selfAddr ? t("ui.you") : r.name) +
            (r.addr === m.creatorAddr ? " ★" : "");
          const val = document.createElement("span");
          val.className = "board-val" + (r.victory ? " won" : "");
          val.textContent = r.aborted
            ? t("board.gaveUp")
            : r.victory
              ? t("board.won", { round: r.round })
              : t("board.lost", { round: r.round });
          if (r.mode) val.textContent += ` · ${Daily.modeLabel(r.mode)}`;
          row.appendChild(name);
          row.appendChild(val);
          board.appendChild(row);
        }
        info.appendChild(board);
      }
      div.appendChild(info);
      const play = document.createElement("button");
      play.className = "big-btn primary small";
      // a daily challenge is joined, not handed out: only today's can be played
      play.textContent = day && !today ? t("ui.expired") : t("ui.play");
      play.disabled = !!day && !today;
      play.onclick = () => {
        UI.markChallengesSeen();
        Flow.beginGame(
          {
            seed: m.seed,
            playerCount: m.playerCount,
            humanIndex: m.humanIndex,
            botLevel: m.botLevel,
            mapSize: m.mapSize,
            density: m.density,
            landMass: m.landMass || MAP_SIZES[m.mapSize] || 50,
          },
          String(m.seed),
        );
      };
      div.appendChild(play);
      list.appendChild(div);
    }
  },
};

function mapSizeName(size: MapSizeName): string {
  // unknown sizes fall through to the raw key rather than disappearing
  const key = "size." + size;
  const name = t(key);
  return name === key ? size : name;
}

function flowLeaveGame(overlay: "setup" | "menu"): void {
  Store.remove("save");
  Store.remove("game");
  Flow.clearUndo();
  App.gs = null;
  showOverlayOnly(overlay);
  if (overlay === "menu") Flow.menuPreview();
}

// ---------------------------------------------------------------------------
// Input: pan / zoom / taps
// ---------------------------------------------------------------------------
interface PointerPos {
  x: number;
  y: number;
}

interface TapStart extends PointerPos {
  time: number;
  moved: boolean;
  button: number;
}

interface PinchState {
  dist: number;
  cx: number;
  cy: number;
  zoom: number;
}

const Input = {
  pointers: new Map<number, PointerPos>(),
  drag: null as { lastX: number; lastY: number } | null,
  pinch: null as PinchState | null,
  tapStart: null as TapStart | null,
  tapAccepts: true,
  longPressTimer: null as ReturnType<typeof setTimeout> | null,
  longPressFired: false,

  init(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("pointerdown", (e) => Input.pointerDown(e));
    canvas.addEventListener("pointermove", (e) => Input.pointerMove(e));
    canvas.addEventListener("pointerup", (e) => Input.pointerUp(e));
    canvas.addEventListener("pointercancel", (e) => Input.pointerCancel(e));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
        Input.zoomAt(e.offsetX, e.offsetY, factor);
      },
      { passive: false },
    );
    canvas.addEventListener("mousedown", (e) => {
      if (e.button === 2) {
        e.preventDefault();
        e.stopPropagation();
        Flow.buyPeasant();
      } else if (e.button === 1) {
        e.preventDefault();
        Flow.buyTower();
      }
    });
    window.addEventListener("keydown", (e) => {
      if (!App.gs) return;
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "SELECT"))
        return;
      if (
        e.key === "Backspace" ||
        (e.key === "z" && (e.ctrlKey || e.metaKey))
      ) {
        e.preventDefault();
        Flow.undo();
      } else if (e.key === "1") {
        Flow.buyPeasant();
      } else if (e.key === "2") {
        Flow.buyTower();
      } else if (e.key === "e") {
        Flow.endTurnClick();
      }
    });
  },

  zoomAt(sx: number, sy: number, factor: number): void {
    const cam = App.camera;
    const before = cam.screenToWorld(sx, sy);
    cam.zoom = Math.min(Math.max(cam.zoom * factor, 0.02), 6);
    const after = cam.screenToWorld(sx, sy);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
  },

  initPreview(overlay: HTMLElement): void {
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target instanceof Element && e.target.closest(".panel")) return;
      overlay.setPointerCapture(e.pointerId);
      Input.begin(e, false);
    });
    overlay.addEventListener("pointermove", (e) => Input.pointerMove(e));
    overlay.addEventListener("pointerup", (e) => Input.pointerUp(e));
    overlay.addEventListener("pointercancel", (e) => Input.pointerCancel(e));
    overlay.addEventListener(
      "wheel",
      (e) => {
        if (e.target instanceof Element && e.target.closest(".panel")) return;
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
        Input.zoomAt(e.clientX, e.clientY, factor);
      },
      { passive: false },
    );
  },

  pointerDown(e: PointerEvent): void {
    const canvas = e.target as HTMLCanvasElement;
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    Input.begin(e);
  },

  begin(e: PointerEvent, accept = true): void {
    Input.tapAccepts = accept;
    Input.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Input.pointers.size === 1) {
      Input.tapStart = {
        x: e.clientX,
        y: e.clientY,
        time: Date.now(),
        moved: false,
        button: e.button,
      };
      Input.drag = { lastX: e.clientX, lastY: e.clientY };
      if (Input.tapAccepts && (e.pointerType !== "mouse" || e.button === 0)) {
        Input.longPressTimer = setTimeout(() => {
          if (Input.tapStart && !Input.tapStart.moved) {
            Input.longPressFired = true;
            Flow.buyTower();
          }
        }, 650);
      }
    } else if (Input.pointers.size === 2) {
      if (Input.longPressTimer) clearTimeout(Input.longPressTimer);
      const pts = [...Input.pointers.values()];
      Input.pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2,
        zoom: App.camera.zoom,
      };
      if (Input.tapStart) Input.tapStart.moved = true;
    }
  },

  pointerMove(e: PointerEvent): void {
    if (!Input.pointers.has(e.pointerId)) return;
    Input.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Input.pointers.size === 2 && Input.pinch) {
      const pts = [...Input.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const factor = Input.pinch.dist / Math.max(dist, 1);
      App.camera.zoom = Math.min(Math.max(Input.pinch.zoom * factor, 0.02), 6);
      const cam = App.camera;
      // pan with the midpoint
      cam.x -= (cx - Input.pinch.cx) * cam.zoom;
      cam.y += (cy - Input.pinch.cy) * cam.zoom;
      Input.pinch.cx = cx;
      Input.pinch.cy = cy;
      return;
    }
    if (Input.tapStart) {
      const dx = e.clientX - Input.tapStart.x;
      const dy = e.clientY - Input.tapStart.y;
      if (Math.hypot(dx, dy) > 8) {
        Input.tapStart.moved = true;
        if (Input.longPressTimer) clearTimeout(Input.longPressTimer);
      }
    }
    if (Input.drag) {
      const dx = e.clientX - Input.drag.lastX;
      const dy = e.clientY - Input.drag.lastY;
      if (Input.tapStart && Input.tapStart.moved) {
        App.camera.x -= dx * App.camera.zoom;
        App.camera.y += dy * App.camera.zoom;
      }
      Input.drag.lastX = e.clientX;
      Input.drag.lastY = e.clientY;
    }
  },

  pointerUp(e: PointerEvent): void {
    if (Input.longPressTimer) clearTimeout(Input.longPressTimer);
    Input.pointers.delete(e.pointerId);
    if (Input.pointers.size < 2) Input.pinch = null;
    if (Input.pointers.size > 0) return;
    Input.drag = null;
    const start = Input.tapStart;
    Input.tapStart = null;
    if (!start || start.moved || Input.longPressFired) {
      Input.longPressFired = false;
      return;
    }
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse")
      return;
    if (!Input.tapAccepts) return;
    // convert to world coords
    const rect = $<HTMLCanvasElement>("map").getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = App.camera.screenToWorld(sx, sy);
    Flow.onTap(world.x, world.y);
  },

  pointerCancel(e: PointerEvent): void {
    Input.pointers.delete(e.pointerId);
    if (Input.longPressTimer) clearTimeout(Input.longPressTimer);
    Input.tapStart = null;
    Input.drag = null;
    Input.pinch = null;
  },
};

// ---------------------------------------------------------------------------
// Menu wiring
// ---------------------------------------------------------------------------
function wireMenu(): void {
  $("btn-newgame").onclick = () => {
    hide("menu");
    Setup.setMode(false);
    show("setup");
    Setup.syncSeedUi(true);
  };
  $("btn-daily").onclick = () => Setup.openDaily();
  $("btn-challenges").onclick = () => {
    hide("menu");
    show("challenges");
    UI.renderChallengeList();
    UI.markChallengesSeen();
  };
  $("btn-howto").onclick = () => {
    hide("menu");
    show("howto");
  };
  $("btn-settings").onclick = () => {
    hide("menu-main");
    hide("menu-logo");
    show("menu-settings");
  };
  $("btn-about").onclick = () => {
    hide("menu-main");
    hide("menu-logo");
    show("menu-about");
  };
  $("btn-setup-back").onclick = () => {
    Setup.setMode(false);
    Setup.dropPreview();
    hide("setup");
    show("menu");
    hide("hud");
    syncMusic();
    Flow.menuPreview();
  };
  $("btn-start").onclick = () => {
    hide("setup");
    Flow.startFromSetup();
  };
  for (const b of document.querySelectorAll<HTMLElement>("[data-back]")) {
    b.onclick = () => {
      if (b.getAttribute("data-back") === "picker") {
        hide("picker");
        return;
      }
      if (UI._returnToGameAfterHowto) {
        UI._returnToGameAfterHowto = false;
        hide("howto");
        show("hud");
        syncMusic();
        return;
      }
      hide("menu-about");
      hide("menu-settings");
      hide("howto");
      hide("challenges");
      show("menu");
      show("menu-main");
      show("menu-logo");
      hide("hud");
      syncMusic();
      Flow.menuPreview();
    };
  }
  for (const id of [
    "pref-show-enemy-turns",
    "pref-enemy-speed",
    "pref-warn-forgotten",
  ]) {
    $opt(id)?.addEventListener("change", () => Flow.prefsFromSettings());
  }
  $("btn-menu").onclick = () => {
    if (!App.gs) {
      UI.openMenu();
      return;
    }
    // A daily must not be shared as a challenge: the day is the challenge and
    // everyone already has it, so sharing would post a duplicate map into the
    // chat. The row is left out entirely rather than shown disabled.
    const inDaily = Flow.isDaily(App.gs);
    dialog(t("hud.menu"), "", [
      {
        label: t("dlg.menu.share"),
        primary: true,
        hidden: inDaily,
        action: () => Flow.shareCurrentChallenge(),
      },
      {
        label: t("dlg.menu.resign"),
        action: () => {
          dialog(t("dlg.resign.title"), t("dlg.resign.text"), [
            {
              label: t("dlg.resign.confirm"),
              primary: true,
              action: () => {
                if (App.gs && App.gs.challengeId && App.gs.round > 1)
                  Flow.reportChallengeEnd(false, App.gs.round, true);
                Flow.stopEnemyTurn();
                Store.remove("save");
                Store.remove("game");
                Flow.clearUndo();
                App.gs = null;
                hide("hud");
                syncMusic();
                UI.openMenu();
              },
            },
            { label: t("ui.cancel"), subtle: true },
          ]);
        },
      },
      {
        label: t("menu.mapInfo"),
        action: () => UI.showMapDetails(),
      },
      {
        label: t("howto.title"),
        action: () => {
          hide("hud");
          syncMusic();
          show("howto");
          UI._returnToGameAfterHowto = true;
        },
      },
      {
        label: t("ui.back"),
        subtle: true,
        action: () => {},
      },
    ]);
  };
  $button("btn-undo").onclick = () => Flow.undo();
  $button("btn-peasant").onclick = () => Flow.buyPeasant();
  $button("btn-tower").onclick = () => Flow.buyTower();
  $button("btn-endturn").onclick = () => Flow.endTurnClick();
  $button("btn-skip").onclick = () => Flow.skipEnemyTurn();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = window.innerWidth;
  const h = window.innerHeight;
  App.renderer?.resize(w, h, dpr);
}

// Port of IngameScreen.centerMap + MapRenderer.placeCameraForFullMapView.
// The camera zoom is only ever multiplied by the fitting factor (exactly like
// the original); start from a neutral zoom for a deterministic framing.
function layoutForMap(
  gs?: GameState | null,
  margins?: { left: number; bottom: number; right: number; top: number },
): void {
  gs = gs || App.gs;
  if (!gs) return;
  const coords = gs.tiles.map((t) => t.pos);
  // HUD margins: the top info bar and the bottom button bar are not map area
  const m = margins || { left: 26, bottom: 92, right: 26, top: 64 };
  App.camera.zoom = 1;
  App.camera.placeForFullMap(coords, m.left, m.bottom, m.right, m.top);
}

function frame(ts: number): void {
  if (!App.lastFrameTs) App.lastFrameTs = ts;
  const dt = Math.min((ts - App.lastFrameTs) / 1000, 0.1);
  App.lastFrameTs = ts;
  (App.renderer as MapRenderer).render(dt);
  requestAnimationFrame(frame);
}

window.addEventListener("resize", () => {
  resize();
  Setup.framePreview();
});

document.addEventListener("DOMContentLoaded", async () => {
  buildDom();
  if (Chat.selfName == null) Chat.selfName = t("ui.you");
  try {
    await TextureAtlasHelper.load();
  } catch (e) {
    console.error("sprite sheets failed to load", e);
  }
  UI.renderToolIcons();
  const canvas = $<HTMLCanvasElement>("map");
  App.renderer = new MapRenderer(canvas, App.camera);
  resize();
  Input.init(canvas);
  Input.initPreview($("setup"));
  Flow.loadPrefs();
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target instanceof Element ? e.target : null;
      const button = el != null ? el.closest("button") : null;
      if (button == null) return;
      if (button.id === "btn-peasant" && Flow.willMergeOnBuy()) return;
      Sound.play("click");
    },
    true,
  );

  const playMusic = (e?: Event) => {
    const el = e?.target instanceof Element ? e.target : null;
    if (el?.closest("#btn-start, #challenge-list .big-btn") != null) return;
    if ($("hud").classList.contains("hidden")) Sound.playMusic();
  };
  window.addEventListener("pointerdown", playMusic, true);
  playMusic();

  Setup.init();
  wireMenu();
  Chat.init();
  UI.updateChallengeBadge();

  // Deep link (?t=challenge&id=...): the update listener is attached by
  // Chat.init() above, so by the time this runs the challenge the link refers
  // to is normally already known. Prefer the link over restoring the last game.
  const link = DeepLink.parse();
  if (link) {
    DeepLink.apply(link);
  } else {
    const restored = Flow.restoreIfAny();
    if (!restored) {
      UI.openMenu();
    } else {
      layoutForMap();
    }
  }

  // Messengers that navigate the already-running app instead of restarting it
  // fire hashchange; treat it exactly like a fresh deep link.
  window.addEventListener("hashchange", () => {
    const target = DeepLink.parse();
    if (target) DeepLink.apply(target);
  });

  requestAnimationFrame(frame);
});

// expose on window object for testing
window.__feudalTactics = {
  App,
  Store,
  toast,
  show,
  hide,
  showOverlayOnly,
  hideAllOverlays,
  dialog,
  DeepLink,
  Daily,
  Chat,
  Flow,
  Setup,
  UI,
  mapSizeName,
  Input,
  wireMenu,
  resize,
  layoutForMap,
  frame,
  I18N,
  t,
  Sound,
  TextureAtlasHelper,
  MapCamera,
  MapRenderer,
  PLAYER_COLOR_CSS,
  HexMapHelper,
  INTELLIGENCE,
  MAP_SIZES,
  DENSITIES,
  Content,
  GameStateHelper,
  InputValidationHelper,
  UNITS,
  UNIT_BY_STRENGTH,
  BotAi,
  GameStateConverter,
  HEX_OUTER_RADIUS,
  HEXTILE_WIDTH,
  HEXTILE_HEIGHT,
  javaRound,
  WIN_LANDMASS_PERCENTAGE,
};
