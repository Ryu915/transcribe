// A card with a title bar. The coloured dot before the title makes each section easy to spot.
// "actions" are optional buttons shown on the right of the title bar (e.g. Copy).
function Panel({ title, accent = "#646669", actions, children }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>
          <span className="panel-dot" style={{ background: accent }} />
          {title}
        </h2>
        {actions && <div className="panel-actions">{actions}</div>}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export default Panel;
