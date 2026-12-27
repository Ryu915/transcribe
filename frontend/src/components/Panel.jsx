import { useState } from "react";

// A card with a title bar. The coloured dot before the title makes each section easy to spot.
// "actions" are optional buttons shown on the right of the title bar (e.g. Copy).
// With a "collapseKey", clicking the title folds the card away, and it stays folded
// next time (remembered in the browser under that key).
function Panel({ title, accent = "#646669", actions, collapseKey, children }) {
  const storageKey = `collapsed:${collapseKey}`;
  const [collapsed, setCollapsed] = useState(
    () => Boolean(collapseKey) && localStorage.getItem(storageKey) === "1"
  );

  function toggle() {
    setCollapsed(!collapsed);
    localStorage.setItem(storageKey, collapsed ? "0" : "1");
  }

  const heading = (
    <h2>
      <span className="panel-dot" style={{ background: accent }} />
      {title}
    </h2>
  );

  return (
    <section className={`panel ${collapsed ? "collapsed" : ""}`}>
      <div className="panel-header">
        {collapseKey ? (
          <button
            className="panel-toggle"
            onClick={toggle}
            aria-expanded={!collapsed}
            title={collapsed ? "Show" : "Hide"}
          >
            <span className="chevron">{collapsed ? "▸" : "▾"}</span>
            {heading}
          </button>
        ) : (
          heading
        )}
        {actions && <div className="panel-actions">{actions}</div>}
      </div>
      {/* "hidden" instead of removing it: Copy still finds the formatted text while folded */}
      <div className="panel-body" hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}

export default Panel;
