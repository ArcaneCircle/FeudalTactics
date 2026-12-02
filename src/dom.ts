import logo from "@assets/logo.png";
import { I18N, t } from "./i18n";
import { DENSITIES, INTELLIGENCE, MAP_SIZES, TOWER_COST, UNITS } from "./core";
import type { DensityName, MapSizeName, UnitType } from "./core";

type Attrs = Record<string, string | number | boolean | undefined>;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs,
  children?: (Node | string | null | undefined)[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs)
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === false) continue;
      if (k === "class") node.className = String(v);
      else if (k === "text") node.textContent = String(v);
      else node.setAttribute(k, v === true ? "" : String(v));
    }
  if (children) for (const c of children) if (c != null) node.append(c);
  return node;
}

function btn(
  key: string,
  opts: { id?: string; class?: string } = {},
): HTMLButtonElement {
  return el("button", {
    id: opts.id,
    class: opts.class,
    "data-i18n": key,
    text: t(key),
  });
}

function iconBtn(
  id: string,
  key: string,
  child?: Node | string,
): HTMLButtonElement {
  const b = el("button", {
    id,
    class: "round-btn hex",
    "data-i18n-title": key,
    title: t(key),
    "aria-label": t(key),
  });
  if (child != null) b.append(child);
  return b;
}

function segBtn(
  value: string,
  key?: string,
  active?: boolean,
): HTMLButtonElement {
  return el("button", {
    class: active ? "active" : undefined,
    "data-value": value,
    "data-i18n": key,
    text: key != null ? t(key) : value,
  });
}

function segmented(id: string, buttons: HTMLButtonElement[]): HTMLElement {
  return el("div", { id, class: "segmented" }, buttons);
}

function label(key: string): HTMLElement {
  return el("span", { "data-i18n": key, text: t(key) });
}

function formRow(labelKey: string, control: Node, id?: string): HTMLElement {
  return el("div", { class: "form-row", id }, [label(labelKey), control]);
}

const TURN_HEX_SVG = "http://www.w3.org/2000/svg";

function turnHex(): SVGSVGElement {
  const svg = document.createElementNS(TURN_HEX_SVG, "svg");
  svg.setAttribute("id", "turn-hex");
  svg.setAttribute("width", "34");
  svg.setAttribute("height", "30");
  svg.setAttribute("viewBox", "0 0 34 30");
  const poly = document.createElementNS(TURN_HEX_SVG, "polygon");
  poly.setAttribute("points", "8.5,1 25.5,1 34,15 25.5,29 8.5,29 0,15");
  poly.setAttribute("fill", "#3373cc");
  svg.append(poly);
  return svg;
}

function diceIcon(): SVGSVGElement {
  const svg = document.createElementNS(TURN_HEX_SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  const rect = document.createElementNS(TURN_HEX_SVG, "rect");
  for (const [k, v] of Object.entries({
    x: "3.5",
    y: "3.5",
    width: "17",
    height: "17",
    rx: "3.5",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
  }))
    rect.setAttribute(k, v);
  svg.append(rect);
  for (const [cx, cy] of [
    ["8.4", "8.4"],
    ["15.6", "8.4"],
    ["12", "12"],
    ["8.4", "15.6"],
    ["15.6", "15.6"],
  ]) {
    const c = document.createElementNS(TURN_HEX_SVG, "circle");
    c.setAttribute("cx", cx);
    c.setAttribute("cy", cy);
    c.setAttribute("r", "1.4");
    c.setAttribute("fill", "currentColor");
    svg.append(c);
  }
  return svg;
}

function hud(): HTMLElement {
  const menuBtn = iconBtn("btn-menu", "hud.menu", "☰");
  const icon = (name: string): HTMLElement =>
    el("span", { class: "tool-icon", "data-icon": name });

  return el("div", { id: "hud", class: "hidden" }, [
    el("div", { id: "hud-top" }, [
      el("div", { id: "turn-hex-wrap" }, [turnHex()]),
      el("div", { id: "hud-info" }, [
        el("div", { id: "hud-line1" }),
        el("div", { id: "hud-line2", class: "small" }),
      ]),
      el("div", { id: "hud-buttons" }, [menuBtn]),
    ]),
    el("div", { id: "hand", class: "hidden" }, [
      el("div", { id: "hand-inner" }),
      el("div", { id: "hand-count" }),
    ]),
    el("div", { id: "hud-bottom" }, [
      el(
        "button",
        { id: "btn-undo", class: "tool-btn", title: t("hud.undo") },
        [icon("undo_icon")],
      ),
      el(
        "button",
        {
          id: "btn-peasant",
          class: "tool-btn buy",
          title: t("hud.buyPeasant"),
        },
        [
          el("span", { class: "buy-label", text: "$" }),
          icon("peasant_icon"),
          el("span", { class: "price", text: String(UNITS.PEASANT.cost) }),
        ],
      ),
      el(
        "button",
        { id: "btn-tower", class: "tool-btn buy", title: t("hud.buyTower") },
        [
          el("span", { class: "buy-label", text: "$" }),
          icon("tower_icon"),
          el("span", { class: "price", text: String(TOWER_COST) }),
        ],
      ),
      el(
        "button",
        { id: "btn-skip", class: "tool-btn hidden", title: t("hud.skipTurn") },
        [icon("skip_icon")],
      ),
      el(
        "button",
        { id: "btn-endturn", class: "tool-btn", title: t("hud.endTurn") },
        [icon("endturn_icon")],
      ),
    ]),
    el("div", { id: "hint", class: "hidden" }),
  ]);
}

function settingsPanel(): HTMLElement {
  const row = (labelKey: string, control: HTMLElement): HTMLElement =>
    el("label", { class: "setting-row hex" }, [label(labelKey), control]);

  const speed = el("select", { id: "pref-enemy-speed", class: "hex" });
  for (const [value, label, selected] of [
    ["600", "0.5×", false],
    ["300", "1×", true],
    ["150", "2×", false],
  ] as [string, string, boolean][])
    speed.append(el("option", { value, selected, text: label }));

  return el("div", { id: "menu-settings", class: "hidden" }, [
    el("h2", { "data-i18n": "menu.settings", text: t("menu.settings") }),
    row(
      "settings.showEnemyTurns",
      el("input", {
        type: "checkbox",
        id: "pref-show-enemy-turns",
        checked: true,
      }),
    ),
    row("settings.enemySpeed", speed),
    row(
      "settings.warnForgotten",
      el("input", {
        type: "checkbox",
        id: "pref-warn-forgotten",
        checked: true,
      }),
    ),
    row(
      "settings.autoEnd",
      el("input", { type: "checkbox", id: "pref-auto-end" }),
    ),
    el("button", {
      class: "big-btn",
      "data-back": "menu-main",
      text: t("ui.back"),
    }),
  ]);
}

function aboutPanel(): HTMLElement {
  const p = (key: string, small?: boolean): HTMLElement => {
    const node = el("p", {
      class: small ? "small" : undefined,
      "data-i18n-html": key,
    });
    node.innerHTML = t(key);
    return node;
  };
  return el("div", { id: "menu-about", class: "hidden" }, [
    el("h2", { "data-i18n": "menu.about", text: t("menu.about") }),
    p("about.p1"),
    p("about.p2", true),
    p("about.p3", true),
    p("about.p4", true),
    p("about.credits", true),
    el("button", {
      class: "big-btn",
      "data-back": "menu-main",
      text: t("ui.back"),
    }),
  ]);
}

function menu(): HTMLElement {
  const challenges = el("button", { id: "btn-challenges", class: "big-btn" }, [
    label("menu.challenges"),
    el("span", { id: "challenge-badge", class: "badge", text: "0" }),
  ]);

  return el("div", { id: "menu", class: "overlay" }, [
    el("div", { class: "panel" }, [
      el("div", { id: "menu-logo", class: "logo-row" }, [
        el("img", { src: logo, alt: "", class: "logo-mini" }),
        el("div", {}, [
          el("h1", { text: "Feudal\u00a0Tactics" }),
          el("div", {
            class: "subtitle",
            "data-i18n": "menu.tagline",
            text: t("menu.tagline"),
          }),
        ]),
      ]),
      el("div", { id: "menu-main" }, [
        btn("menu.newGame", { id: "btn-newgame", class: "big-btn primary" }),
        btn("menu.daily", { id: "btn-daily", class: "big-btn" }),
        challenges,
        btn("howto.title", { id: "btn-howto", class: "big-btn" }),
        btn("menu.settings", { id: "btn-settings", class: "big-btn" }),
        btn("menu.about", { id: "btn-about", class: "big-btn subtle" }),
      ]),
      settingsPanel(),
      aboutPanel(),
    ]),
  ]);
}

function seedRow(): HTMLElement {
  return el("div", { class: "form-row", id: "seed-row" }, [
    el("span", { text: t("setup.seed") }),
    el("div", { class: "seed-row" }, [
      el("input", {
        type: "text",
        id: "seed-input",
        inputmode: "numeric",
        pattern: "[0-9]*",
      }),
      el(
        "button",
        {
          class: "small-btn",
          id: "btn-random-seed",
          "data-i18n-title": "setup.randomSeed",
          title: t("setup.randomSeed"),
          "aria-label": t("setup.randomSeed"),
        },
        [diceIcon()],
      ),
    ]),
  ]);
}

function setup(): HTMLElement {
  const diff = (Object.keys(INTELLIGENCE) as string[]).map((v) =>
    segBtn(v, "diff." + v, v === "LEVEL_3"),
  );
  const sizes = (Object.keys(MAP_SIZES) as MapSizeName[]).map((v) =>
    segBtn(v, "size." + v, v === "MEDIUM"),
  );
  const denses = (Object.keys(DENSITIES) as DensityName[]).map((v) =>
    segBtn(v, "density." + v, v === "DENSE"),
  );
  const bots = [1, 2, 3, 4, 5].map((n) =>
    segBtn(String(n), undefined, n === 5),
  );

  return el("div", { id: "setup", class: "overlay hidden" }, [
    el("div", { class: "panel" }, [
      el("h2", {
        id: "setup-title",
        "data-i18n": "menu.newGame",
        text: t("menu.newGame"),
      }),
      el("p", { id: "setup-challenge-note", class: "challenge-note hidden" }),
      formRow(
        "setup.color",
        el("div", { id: "color-picker", class: "swatches" }),
      ),
      formRow("setup.difficulty", segmented("difficulty", diff)),
      formRow("setup.mapsize", segmented("mapsize", sizes)),
      formRow("setup.density", segmented("density", denses)),
      formRow("setup.enemies", segmented("numbots", bots)),
      seedRow(),
      el("div", { class: "setup-buttons" }, [
        btn("ui.back", { id: "btn-setup-back", class: "big-btn subtle" }),
        btn("setup.start", { id: "btn-start", class: "big-btn primary" }),
      ]),
    ]),
  ]);
}

function challenges(): HTMLElement {
  return el("div", { id: "challenges", class: "overlay hidden" }, [
    el("div", { class: "panel" }, [
      el("h2", { "data-i18n": "menu.challenges", text: t("menu.challenges") }),
      el("p", {
        class: "small",
        "data-i18n": "list.intro",
        text: t("list.intro"),
      }),
      el("div", { id: "challenge-list" }),
      el("div", { class: "setup-buttons" }, [
        el("button", {
          class: "big-btn subtle",
          "data-back": "menu-main",
          text: t("ui.back"),
        }),
        el("button", {
          id: "btn-share-challenge-hidden",
          class: "big-btn primary",
          style: "display: none",
        }),
      ]),
    ]),
  ]);
}

function unitTable(): HTMLElement {
  const typeRow = (cell: "th" | "td", key: string): HTMLElement =>
    el(cell, { "data-i18n": key, text: t(key) });
  const order = Object.keys(UNITS) as UnitType[];
  return el("table", { class: "unit-table" }, [
    el("tr", {}, [
      typeRow("th", "howto.unit"),
      typeRow("th", "howto.strength"),
      typeRow("th", "howto.salary"),
    ]),
    ...order.map((type) =>
      el("tr", {}, [
        typeRow("td", "unit." + type),
        el("td", { text: String(UNITS[type].strength) }),
        el("td", { text: String(UNITS[type].salary) }),
      ]),
    ),
  ]);
}

function howto(): HTMLElement {
  const body = el("div", { class: "howto-body" });
  const p = (key: string): HTMLElement => {
    const node = el("p", { "data-i18n-html": key });
    node.innerHTML = t(key);
    return node;
  };
  for (const k of ["howto.p1", "howto.p2", "howto.p3"]) body.append(p(k));
  body.append(unitTable());
  for (const k of ["howto.p5", "howto.p6", "howto.p7", "howto.p8", "howto.p9"])
    body.append(p(k));

  return el("div", { id: "howto", class: "overlay hidden" }, [
    el("div", { class: "panel scrollable" }, [
      el("h2", { "data-i18n": "howto.title", text: t("howto.title") }),
      body,
      el("button", {
        class: "big-btn",
        "data-back": "menu-main",
        text: t("ui.back"),
      }),
    ]),
  ]);
}

function simpleOverlay(
  id: string,
  titleId: string,
  textId: string,
  buttonsId: string,
): HTMLElement {
  return el("div", { id, class: "overlay hidden" }, [
    el("div", { class: "panel narrow" }, [
      el("h2", { id: titleId }),
      el("div", { id: textId }),
      el("div", { id: buttonsId }),
    ]),
  ]);
}

function build(): void {
  const root = document.getElementById("app");
  if (root == null) return;
  root.textContent = "";
  root.append(
    el("canvas", { id: "map" }),
    hud(),
    menu(),
    setup(),
    challenges(),
    howto(),
    simpleOverlay("dialog", "dialog-title", "dialog-text", "dialog-buttons"),
    simpleOverlay(
      "gameover",
      "gameover-title",
      "gameover-text",
      "gameover-buttons",
    ),
    el("div", { id: "toast", class: "hidden" }),
  );
  document.documentElement.lang = I18N.lang;
}

export { build };
