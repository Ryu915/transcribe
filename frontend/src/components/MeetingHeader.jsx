import { useState } from "react";
import { deleteJson, patchJson } from "../api";
import { useToast } from "../toast";

// The open meeting's title and date, with Rename and Delete.
//   onRenamed(meeting): called with the updated meeting after a rename
//   onAutoName():       asks the AI for a name (returns a promise)
//   canAutoName:        false until there's a summary to make the name from
//   onDeleted(id):      called after the meeting is deleted
function MeetingHeader({ meeting, dateText, onRenamed, onAutoName, canAutoName, onDeleted }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);

  function startEditing() {
    setTitle(meeting.title);
    setEditing(true);
  }

  async function saveTitle() {
    if (!title.trim() || title.trim() === meeting.title) {
      setEditing(false);
      return;
    }
    setBusy(true);
    try {
      const updated = await patchJson(`/meetings/${meeting.id}`, { title });
      onRenamed(updated);
      setEditing(false);
      toast.success("Renamed");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Keyboard shortcuts while typing: Enter saves, Escape cancels
  function handleKeyDown(e) {
    if (e.key === "Enter") saveTitle();
    if (e.key === "Escape") setEditing(false);
  }

  async function handleAutoName() {
    setBusy(true);
    setNaming(true);
    try {
      await onAutoName();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      setNaming(false);
    }
  }

  async function handleDelete() {
    const sure = window.confirm(
      `Delete "${meeting.title}"?\n\nIts transcript, summary and MOMs will be permanently deleted.`
    );
    if (!sure) return;
    setBusy(true);
    try {
      await deleteJson(`/meetings/${meeting.id}`);
      onDeleted(meeting.id);
      toast.success(`Deleted "${meeting.title}"`);
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="meeting-header">
      {editing ? (
        <div className="meeting-header-row">
          <input
            className="title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            disabled={busy}
          />
          <button onClick={saveTitle} disabled={busy || !title.trim()}>Save</button>
          <button onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
        </div>
      ) : (
        <div className="meeting-header-row">
          <h2 className="meeting-title">
            {meeting.title}
            <span className="meeting-date">{dateText}</span>
          </h2>
          <button
            onClick={handleAutoName}
            disabled={busy || !canAutoName}
            title="Let the AI name this meeting from its summary"
          >
            {naming ? "Naming..." : "Auto-name"}
          </button>
          <button onClick={startEditing} disabled={busy}>Rename</button>
          <button className="danger" onClick={handleDelete} disabled={busy}>Delete</button>
        </div>
      )}
    </div>
  );
}

export default MeetingHeader;
