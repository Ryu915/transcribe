import { useState } from "react";
import { deleteJson, postJson } from "../api";
import Panel from "./Panel";

// Lets you paste in an example MOM, save it as a named format, and delete formats.
// "templates" and "onChange" come from App: App owns the list, this panel edits it.
function TemplateManager({ templates, onChange }) {
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSave(e) {
    e.preventDefault(); // stop the browser from reloading the page on form submit
    setSaving(true);
    setError("");
    try {
      await postJson("/templates", { name, content });
      setName("");
      setContent("");
      onChange(); // tell App to reload the list
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("Delete this MOM format?")) return;
    setError("");
    try {
      await deleteJson(`/templates/${id}`);
      onChange();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Panel title={`MOM formats (${templates.length})`} accent="#8e6bbf">
      {templates.length === 0 ? (
        <p>No formats yet. Add one below.</p>
      ) : (
        <ul>
          {templates.map((t) => (
            <li key={t.id}>
              {t.name} <button onClick={() => handleDelete(t.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}

      <details>
        <summary>+ Add a new format</summary>
        <form onSubmit={handleSave}>
          <p>
            <input
              placeholder="Format name, e.g. Client Sync"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%" }}
            />
          </p>
          <p>
            <textarea
              placeholder="Paste an example MOM here. The AI copies its sections, headings and tables."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={12}
              style={{ width: "100%" }}
            />
          </p>
          <button type="submit" disabled={!name.trim() || !content.trim() || saving}>
            {saving ? "Saving..." : "Save format"}
          </button>
        </form>
      </details>

      {error && <p style={{ color: "red" }}>{error}</p>}
    </Panel>
  );
}

export default TemplateManager;
