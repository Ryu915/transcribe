// Colour themes, taken from Monkeytype's open-source theme list
// (github.com/monkeytypegame/monkeytype, frontend/src/ts/constants/themes.ts).
// Each theme is just 7 colours. index.css uses them through CSS variables
// (--bg, --main, ...), so switching theme only means changing those variables.
//   bg      page background         sub     quiet text: labels, times
//   main    the accent colour       subAlt  cards, buttons, inputs
//   caret   text cursor             text    normal text
//   error   errors, Delete, recording dot
// A list (not an object) so the order is kept: JavaScript would put "8008" first.
export const THEME_LIST = [
  { name: "serika dark", bg: "#323437", main: "#e2b714", caret: "#e2b714", sub: "#646669", subAlt: "#2c2e31", text: "#d1d0c5", error: "#ca4754" },
  { name: "serika", bg: "#e1e1e3", main: "#e2b714", caret: "#e2b714", sub: "#aaaeb3", subAlt: "#d1d3d8", text: "#323437", error: "#da3333" },
  { name: "carbon", bg: "#313131", main: "#f66e0d", caret: "#f66e0d", sub: "#616161", subAlt: "#2b2b2b", text: "#f5e6c8", error: "#e72d2d" },
  { name: "8008", bg: "#333a45", main: "#f44c7f", caret: "#f44c7f", sub: "#939eae", subAlt: "#2e343d", text: "#e9ecf0", error: "#da3333" },
  { name: "bento", bg: "#2d394d", main: "#ff7a90", caret: "#ff7a90", sub: "#4a768d", subAlt: "#263041", text: "#fffaf8", error: "#ee2a3a" },
  { name: "olivia", bg: "#1c1b1d", main: "#deaf9d", caret: "#deaf9d", sub: "#4e3e3e", subAlt: "#262223", text: "#f2efed", error: "#bf616a" },
  { name: "bliss", bg: "#262727", main: "#f0d3c9", caret: "#f0d3c9", sub: "#665957", subAlt: "#343231", text: "#fff", error: "#bd4141" },
  { name: "horizon", bg: "#1c1e26", main: "#c4a88a", caret: "#bbbbbb", sub: "#db886f", subAlt: "#17181f", text: "#bbbbbb", error: "#d55170" },
  { name: "oblivion", bg: "#313231", main: "#a5a096", caret: "#a5a096", sub: "#5d6263", subAlt: "#3a3b3b", text: "#f7f5f1", error: "#dd452e" },
  { name: "miami nights", bg: "#18181a", main: "#e4609b", caret: "#e4609b", sub: "#47bac0", subAlt: "#0f0f10", text: "#fff", error: "#fff591" },
  { name: "matrix", bg: "#000000", main: "#15ff00", caret: "#15ff00", sub: "#006500", subAlt: "#032000", text: "#d1ffcd", error: "#da3333" },
  { name: "dracula", bg: "#282a36", main: "#bd93f9", caret: "#bd93f9", sub: "#6272a4", subAlt: "#20222c", text: "#f8f8f2", error: "#ff5555" },
  { name: "catppuccin", bg: "#1e1e2e", main: "#cba6f7", caret: "#f2cdcd", sub: "#7f849c", subAlt: "#181825", text: "#cdd6f4", error: "#f38ba8" },
  { name: "nord", bg: "#242933", main: "#88c0d0", caret: "#eceff4", sub: "#929aaa", subAlt: "#2e3440", text: "#d8dee9", error: "#bf616a" },
  { name: "nord light", bg: "#eceff4", main: "#8fbcbb", caret: "#8fbcbb", sub: "#6a7791", subAlt: "#d8dee9", text: "#8fbcbb", error: "#bf616a" },
  { name: "gruvbox dark", bg: "#282828", main: "#d79921", caret: "#fabd2f", sub: "#665c54", subAlt: "#212121", text: "#ebdbb2", error: "#fb4934" },
  { name: "gruvbox light", bg: "#fbf1c7", main: "#689d6a", caret: "#689d6a", sub: "#a89984", subAlt: "#daceae", text: "#3c3836", error: "#cc241d" },
  { name: "monokai", bg: "#272822", main: "#a6e22e", caret: "#66d9ef", sub: "#e6db74", subAlt: "#1f201b", text: "#e2e2dc", error: "#f92672" },
  { name: "rose pine", bg: "#1f1d27", main: "#9ccfd8", caret: "#f6c177", sub: "#c4a7e7", subAlt: "#282533", text: "#e0def4", error: "#eb6f92" },
  { name: "rose pine dawn", bg: "#fffaf3", main: "#56949f", caret: "#ea9d34", sub: "#c4a7e7", subAlt: "#f0e9df", text: "#286983", error: "#b4637a" },
  { name: "solarized dark", bg: "#002b36", main: "#859900", caret: "#dc322f", sub: "#2aa198", subAlt: "#00222b", text: "#268bd2", error: "#d33682" },
  { name: "solarized light", bg: "#fdf6e3", main: "#859900", caret: "#dc322f", sub: "#2aa198", subAlt: "#e2d8be", text: "#181819", error: "#d33682" },
  { name: "github", bg: "#212830", main: "#41ce5c", caret: "#41ce5c", sub: "#788386", subAlt: "#141b23", text: "#ccdae6", error: "#c23e3a" },
  { name: "vscode", bg: "#1e1e1e", main: "#007acc", caret: "#569cd6", sub: "#4d4d4d", subAlt: "#191919", text: "#d4d4d4", error: "#f44747" },
  { name: "paper", bg: "#eeeeee", main: "#444444", caret: "#444444", sub: "#b2b2b2", subAlt: "#dddddd", text: "#444444", error: "#d70000" },
];

// The same themes looked up by name: THEMES["nord"]
export const THEMES = Object.fromEntries(THEME_LIST.map((theme) => [theme.name, theme]));

export const DEFAULT_THEME = "serika dark";
const STORAGE_KEY = "theme";

export function savedTheme() {
  const name = localStorage.getItem(STORAGE_KEY);
  return name in THEMES ? name : DEFAULT_THEME;
}

export function saveTheme(name) {
  localStorage.setItem(STORAGE_KEY, name);
}

// Paint the whole app in a theme by setting the CSS variables on <html>
export function applyTheme(name) {
  const theme = THEMES[name] ?? THEMES[DEFAULT_THEME];
  const backgrounds = [theme.bg, theme.subAlt]; // text sits on both the page and the cards
  const root = document.documentElement.style;
  root.setProperty("--bg", theme.bg);
  root.setProperty("--sub-alt", theme.subAlt);
  // Some themes use very faint colours on purpose (Monkeytype shows words you haven't
  // typed yet in them). Here they're labels you need to read, so we nudge any colour
  // that's too faint until it's readable. Colours that are fine stay exactly as they are.
  root.setProperty("--text", readable(theme.text, backgrounds, 4.5));
  root.setProperty("--sub", readable(theme.sub, backgrounds, 3));
  root.setProperty("--main", readable(theme.main, backgrounds, 3));
  root.setProperty("--caret", theme.caret);
  root.setProperty("--error", readable(theme.error, backgrounds, 3));
  // Tells the browser to draw scrollbars and dropdown menus light or dark to match
  root.setProperty("color-scheme", luminance(theme.bg) > 0.4 ? "light" : "dark");
}

// ---------- Colour maths ----------

// "#e2b714" -> [226, 183, 20]
function toRgb(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function toHex(rgb) {
  return "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

// How bright a colour looks to the eye, from 0 (black) to 1 (white). The WCAG formula.
function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// 1 = no difference, 21 = black on white. Body text should be 4.5 or more.
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// Move the colour towards white (dark themes) or black (light themes), a little at a
// time, until it stands out enough from every background.
function readable(color, backgrounds, minimum) {
  const towards = luminance(backgrounds[0]) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  const start = toRgb(color);
  for (let step = 0; step <= 20; step++) {
    const amount = step / 20;
    const mixed = toHex(start.map((v, i) => v + (towards[i] - v) * amount));
    if (backgrounds.every((bg) => contrast(mixed, bg) >= minimum)) return mixed;
  }
  return toHex(towards);
}
