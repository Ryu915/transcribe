// A card with a coloured top edge and a title bar, so each section is easy to tell apart.
// "actions" are optional buttons shown on the right of the title bar (e.g. Copy).
function Panel({ title, accent = "#9aa0a6", actions, children }) {
  return (
    <section className="panel" style={{ borderTopColor: accent }}>
      <div className="panel-header">
        <h2>{title}</h2>
        {actions && <div className="panel-actions">{actions}</div>}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export default Panel;
