// Sidebar controls of the UTM grid, built from a list so every setting is one line. Settings are
// only stored in the browser if the user asks for it (checkbox "remember").
import { formatNumber } from "./i18n";
import { m } from "./paraglide/messages.js";
import {
  DEFAULT_GRID,
  epsgCode,
  gridZone,
  GRID_CHOICES,
  GRID_RANGES,
  type GridSettings,
  sanitizeGrid,
} from "./print/grid";
import { formatDistance } from "./print/scale";
import type { UtmZone } from "./print/utm";
import { currentLayout, getState, setState, subscribe } from "./state";

const STORAGE_KEY = "utm-grid";

/** Settings stored by an earlier visit, or null. */
export function loadGrid(): GridSettings | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? sanitizeGrid(JSON.parse(stored)) : null;
  } catch {
    return null;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function switchRow(text: string, input: HTMLInputElement): HTMLElement {
  const label = element("label", "switch");
  input.type = "checkbox";
  const track = element("span", "switch__track");
  track.setAttribute("aria-hidden", "true");
  label.append(input, track, element("span", "", text));
  return label;
}

function fieldRow(text: string, control: HTMLElement): HTMLElement {
  const label = element("label", "field");
  label.append(element("span", "field__label", text), control);
  return label;
}

type Key = keyof GridSettings;

/** "32 · EPSG:25832" */
const zoneName = (z: UtmZone) => `${z.zone} · EPSG:${epsgCode(z).code}`;

export function initGridPanel(root: HTMLElement): void {
  const syncers: ((s: GridSettings) => void)[] = [];
  const set = (key: Key, value: unknown) =>
    setState({ grid: { ...getState().grid, [key]: value } });

  const toggle = (key: Key, text: string) => {
    const input = document.createElement("input");
    input.id = `grid-${key}`;
    input.addEventListener("change", () => set(key, input.checked));
    syncers.push((s) => (input.checked = s[key] as boolean));
    return switchRow(text, input);
  };
  const select = (
    key: Extract<Key, keyof typeof GRID_CHOICES>,
    text: string,
    name: (value: string) => string,
  ) => {
    const input = element("select");
    input.id = `grid-${key}`;
    for (const value of GRID_CHOICES[key]) input.add(new Option(name(value), value));
    input.addEventListener("change", () => set(key, input.value));
    syncers.push((s) => (input.value = s[key]));
    return fieldRow(text, input);
  };
  const slider = (key: keyof typeof GRID_RANGES, text: string, unit: string) => {
    const input = element("input");
    input.type = "range";
    input.id = `grid-${key}`;
    for (const [k, v] of Object.entries(GRID_RANGES[key])) input.setAttribute(k, String(v));
    const output = element("output");
    input.addEventListener("input", () => set(key, Number(input.value)));
    syncers.push((s) => {
      input.value = String(s[key]);
      output.textContent = `${formatNumber(s[key], { maximumFractionDigits: 2 })} ${unit}`;
    });
    const row = fieldRow(text, input);
    row.querySelector(".field__label")!.append(" · ", output);
    return row;
  };
  const color = (key: "color" | "labelColor", text: string) => {
    const input = element("input", "grid-color");
    input.type = "color";
    input.id = `grid-${key}`;
    input.addEventListener("input", () => set(key, input.value));
    syncers.push((s) => (input.value = s[key]));
    return fieldRow(text, input);
  };
  const group = (title: string, ...children: HTMLElement[]) => {
    const details = element("details", "layers__section");
    const body = element("div", "toggles grid-group");
    body.append(...children);
    details.append(element("summary", "", title), body);
    return details;
  };

  const names = (map: Record<string, () => string>) => (value: string) => map[value]?.() ?? value;
  const distance = (value: string) => formatDistance(Number(value));

  const body = element("div", "grid-settings");
  body.append(
    group(
      m.grid_group_lines(),
      select("spacing", m.grid_spacing(), (v) => (v === "auto" ? m.grid_auto() : distance(v))),
      select(
        "style",
        m.grid_style(),
        names({
          lines: m.grid_style_lines,
          crosses: m.grid_style_crosses,
          edges: m.grid_style_edges,
        }),
      ),
      color("color", m.grid_color()),
      slider("width", m.grid_width(), "mm"),
      slider("opacity", m.grid_opacity(), "%"),
      select(
        "dash",
        m.grid_dash(),
        names({
          solid: m.grid_dash_solid,
          dashed: m.grid_dash_dashed,
          dotted: m.grid_dash_dotted,
        }),
      ),
      slider("crossSize", m.grid_cross_size(), "mm"),
      toggle("boldTenKm", m.grid_bold_ten()),
      select("ticks", m.grid_ticks(), (v) => (v === "0" ? m.grid_none() : distance(v))),
    ),
    group(
      m.grid_group_labels(),
      toggle("labels", m.grid_labels()),
      select(
        "format",
        m.grid_format(),
        names({
          map: m.grid_format_map,
          km: m.grid_format_km,
          m: m.grid_format_m,
        }),
      ),
      select(
        "placement",
        m.grid_placement(),
        names({
          inside: m.grid_inside,
          outside: m.grid_outside,
        }),
      ),
      toggle("labelTop", m.grid_label_top()),
      toggle("labelBottom", m.grid_label_bottom()),
      toggle("labelLeft", m.grid_label_left()),
      toggle("labelRight", m.grid_label_right()),
      toggle("labelInterior", m.grid_label_interior()),
      toggle("axisLetters", m.grid_axis_letters()),
      slider("fontSize", m.grid_font_size(), "pt"),
      toggle("bold", m.grid_bold()),
      color("labelColor", m.grid_label_color()),
      toggle("halo", m.grid_halo()),
      toggle("info", m.grid_info()),
    ),
  );

  const zone = select("zone", m.grid_zone(), (v) =>
    v === "auto" ? m.grid_auto() : zoneName({ zone: Number(v), south: false }),
  );
  body.append(group(m.grid_group_expert(), zone));
  // "Automatic" names the zone it currently stands for.
  const automatic = zone.querySelector("option")!;
  const syncAutomatic = () => {
    const center = currentLayout()?.center;
    automatic.textContent = center
      ? `${m.grid_auto()}: ${zoneName(gridZone("auto", center))}`
      : m.grid_auto();
  };
  syncAutomatic();
  subscribe((s, prev) => {
    if (s.print !== prev.print) syncAutomatic();
  });

  const remember = document.createElement("input");
  remember.id = "grid-remember";
  remember.checked = loadGrid() !== null;
  const store = () => {
    try {
      if (remember.checked) localStorage.setItem(STORAGE_KEY, JSON.stringify(getState().grid));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage blocked: the settings then last for this visit only.
      remember.checked = false;
    }
  };
  remember.addEventListener("change", store);
  const reset = element("button", "button", m.grid_reset());
  reset.type = "button";
  reset.id = "grid-reset";
  reset.addEventListener("click", () =>
    setState({ grid: { ...DEFAULT_GRID, enabled: getState().grid.enabled } }),
  );
  body.append(switchRow(m.grid_remember(), remember), reset);

  root.append(toggle("enabled", m.grid_enabled()), body);

  const sync = () => {
    const s = getState().grid;
    body.hidden = !s.enabled;
    for (const f of syncers) f(s);
  };
  sync();
  subscribe((s, prev) => {
    if (s.grid !== prev.grid) {
      sync();
      store();
    }
  });
}
