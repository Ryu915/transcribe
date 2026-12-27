import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { putJson } from "../api";
import { useToast } from "../toast";
import CopyButton from "./CopyButton";
import ExportButtons from "./ExportButtons";
import Panel from "./Panel";

// The Summary or MOM panel: shows the AI's text, with Copy, Word, Markdown and Edit.
// Editing switches the text to a Markdown box; saving stores your version as the new one
// (the AI's original stays in the database).
//   kind:    "summary" or "mom"
//   doc:     { content, model, edited, ... } or null
//   busy:    true while the AI is (re)writing it
//   before / after: extra controls shown above / below the text (e.g. Generate buttons)
//   onSaved(doc): called with the saved version
function DocPanel({ kind, title, accent, meeting, doc, busy, busyText, footer, before, after, onSaved }) {
  const toast = useToast();
  const contentRef = useRef(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setDraft(doc.content);
    setEditing(true);
  }

  function cancel() {
    if (draft !== doc.content && !window.confirm("Discard your changes?")) return;
    setEditing(false);
  }

  async function save() {
    setSaving(true);
    try {
      const saved = await putJson(`/meetings/${meeting.id}/${kind}`, { content: draft });
      onSaved(saved);
      setEditing(false);
      toast.success("Saved your changes");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Keyboard: Cmd/Ctrl + Enter saves, Escape cancels
  function handleKeyDown(e) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") cancel();
  }

  const showDoc = doc && !busy;
  const actions = showDoc && !editing && (
    <>
      <CopyButton contentRef={contentRef} text={doc.content} />
      <ExportButtons meetingId={meeting.id} meetingTitle={meeting.title} kind={kind} content={doc.content} />
      <button onClick={startEditing}>Edit</button>
    </>
  );

  // Grow the box with the text, between 8 and 30 lines
  const rows = Math.min(30, Math.max(8, draft.split("\n").length + 2));

  return (
    <Panel title={title} accent={accent} collapseKey={kind} actions={actions}>
      {!editing && before}
      {busy && <p>{busyText}</p>}

      {showDoc && editing && (
        <div className="editor">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={rows}
            autoFocus
            spellCheck
          />
          <p className="muted editor-help">
            <small>
              Markdown: <code>## Heading</code> <code>**bold**</code> <code>- bullet</code>{" "}
              <code>| table | row |</code> · ⌘ Enter to save · Esc to cancel
            </small>
          </p>
          <button onClick={save} disabled={saving || !draft.trim()}>
            {saving ? "Saving..." : "Save changes"}
          </button>{" "}
          <button onClick={cancel} disabled={saving}>
            Cancel
          </button>
        </div>
      )}

      {showDoc && !editing && (
        <>
          <div ref={contentRef} className="markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{doc.content}</ReactMarkdown>
          </div>
          <p className="muted">
            <small>
              {footer}
              {doc.edited ? " · edited by you" : ""}
            </small>
          </p>
        </>
      )}

      {!editing && after}
    </Panel>
  );
}

export default DocPanel;
