import { useState } from "react";
import { deleteJson, postJson, putJson } from "../api";
import { useToast } from "../toast";
import Panel from "./Panel";

// Lets you paste in an example MOM, save it as a named format, edit it and delete it.
// "templates" and "onChange" come from App: App owns the list, this panel edits it.
function TemplateManager({ templates, onChange }) {
  const toast = useToast();
  const [editingId, setEditingId] = useState(null); // which format is open for editing

  async function handleAdd(name, content) {
    await postJson("/templates", { name, content });
    onChange(); // tell App to reload the list
    toast.success(`Saved format "${name.trim()}"`);
  }

  async function handleEdit(id, name, content) {
    await putJson(`/templates/${id}`, { name, content });
    setEditingId(null);
    onChange();
    toast.success(`Updated format "${name.trim()}"`);
  }

  async function handleDelete(id) {
    if (!window.confirm("Delete this MOM format?")) return;
    try {
      await deleteJson(`/templates/${id}`);
      if (editingId === id) setEditingId(null);
      onChange();
      toast.success("Format deleted");
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Panel title={`MOM formats (${templates.length})`} accent="#b294d6">
      {templates.length === 0 ? (
        <p>No formats yet. Add one below.</p>
      ) : (
        <ul className="template-list">
          {templates.map((t) =>
            editingId === t.id ? (
              <li key={t.id}>
                <TemplateForm
                  initialName={t.name}
                  initialContent={t.content}
                  saveLabel="Save changes"
                  onSave={(name, content) => handleEdit(t.id, name, content)}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li key={t.id}>
                {t.name}{" "}
                <button onClick={() => setEditingId(t.id)}>Edit</button>{" "}
                <button onClick={() => handleDelete(t.id)}>Delete</button>
              </li>
            )
          )}
        </ul>
      )}

      <details>
        <summary>+ Add a new format</summary>
        <TemplateForm saveLabel="Save format" clearAfterSave onSave={handleAdd} />
      </details>
    </Panel>
  );
}

// The name + example MOM form. Used both to add a new format and to edit one.
// onSave(name, content) should throw if saving fails; the form then shows the error.
function TemplateForm({
  initialName = "",
  initialContent = "",
  saveLabel,
  clearAfterSave = false,
  onSave,
  onCancel,
}) {
  const [name, setName] = useState(initialName);
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault(); // stop the browser from reloading the page on form submit
    setSaving(true);
    setError("");
    try {
      await onSave(name, content);
      if (clearAfterSave) {
        setName("");
        setContent("");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p>
        <input
          placeholder="Format name, e.g. Client Sync"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </p>
      <p>
        <textarea
          placeholder="Paste an example MOM here. The AI copies its sections, headings and tables."
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={12}
        />
      </p>
      <button type="submit" disabled={!name.trim() || !content.trim() || saving}>
        {saving ? "Saving..." : saveLabel}
      </button>{" "}
      {onCancel && (
        <button type="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </form>
  );
}

export default TemplateManager;
