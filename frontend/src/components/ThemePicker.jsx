import { useEffect, useRef, useState } from "react";
import { THEMES, THEME_LIST, applyTheme, saveTheme, savedTheme } from "../themes";

// A Monkeytype-style theme list: every row is painted in its own theme's colours,
// hovering a row previews that theme on the whole app, clicking it keeps it.
// Leaving the list (click outside or Escape) goes back to the chosen theme.
function ThemePicker() {
  const [current, setCurrent] = useState(savedTheme);
  const [open, setOpen] = useState(false);
  const pickerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function close() {
      applyTheme(current); // undo any hover preview
      setOpen(false);
    }
    function onMouseDown(e) {
      if (!pickerRef.current.contains(e.target)) close();
    }
    function onKeyDown(e) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    // Cleanup: remove the listeners when the list closes
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, current]);

  function choose(name) {
    setCurrent(name);
    saveTheme(name);
    applyTheme(name);
    setOpen(false);
  }

  return (
    <div className="theme-picker" ref={pickerRef}>
      <button onClick={() => setOpen(!open)} title="Change the colour theme">
        <Swatches theme={THEMES[current]} /> {current}
      </button>

      {open && (
        <div className="theme-list" onMouseLeave={() => applyTheme(current)}>
          {THEME_LIST.map(({ name, ...theme }) => (
            <button
              key={name}
              className={`theme-option ${name === current ? "chosen" : ""}`}
              style={{ background: theme.bg, color: theme.text }}
              onMouseEnter={() => applyTheme(name)}
              onFocus={() => applyTheme(name)}
              onClick={() => choose(name)}
            >
              <span>{name === current ? "✓ " : ""}{name}</span>
              <Swatches theme={theme} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Three dots showing a theme's accent, quiet and text colours
function Swatches({ theme }) {
  return (
    <span className="swatches" style={{ background: theme.bg }}>
      {[theme.main, theme.sub, theme.text].map((color, i) => (
        <span key={i} className="swatch" style={{ background: color }} />
      ))}
    </span>
  );
}

export default ThemePicker;
