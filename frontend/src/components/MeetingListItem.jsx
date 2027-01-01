import { useEffect, useRef, useState } from "react";
import { deleteJson, patchJson } from "../api";
import { useToast } from "../toast";

// One meeting in the sidebar, with a ⋯ button that opens a menu (Rename, Delete).
//   onOpen():            show this meeting
//   onRenamed(meeting):  after a rename
//   onDeleted(id):       after a delete
function MeetingListItem({ meeting, dateText, selected, onOpen, onRenamed, onDeleted }) {
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const itemRef = useRef(null);
  const savingRef = useRef(false); // Enter saves, then the box loses focus: save only once

  // Close the menu when you click anywhere else or press Escape
  useEffect(() => {
    if (!menuOpen) return;
    function closeOnOutsideClick(e) {
      if (!itemRef.current.contains(e.target)) setMenuOpen(false);
    }
    function closeOnEscape(e) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  function startRenaming() {
    setMenuOpen(false);
    setTitle(meeting.title);
    setRenaming(true);
  }

  async function saveTitle() {
    if (savingRef.current) return;
    if (!title.trim() || title.trim() === meeting.title) {
      setRenaming(false);
      return;
    }
    savingRef.current = true;
    setBusy(true);
    try {
      onRenamed(await patchJson(`/meetings/${meeting.id}`, { title }));
      setRenaming(false);
      toast.success("Renamed");
    } catch (err) {
      toast.error(err.message);
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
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

  if (renaming) {
    return (
      <li className="meeting-item renaming">
        <input
          className="title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") saveTitle();
            if (e.key === "Escape") setRenaming(false);
          }}
          onBlur={saveTitle}
          autoFocus
          disabled={busy}
          aria-label="New name"
        />
      </li>
    );
  }

  return (
    <li ref={itemRef} className={`meeting-item ${menuOpen ? "menu-open" : ""}`}>
      <button className={`meeting-open ${selected ? "selected" : ""}`} onClick={onOpen} disabled={busy}>
        <span className="meeting-list-title">{meeting.title}</span>
        <span className="meeting-list-date">{dateText}</span>
      </button>
      <button
        className="meeting-dots"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label={`Options for ${meeting.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="Options"
        disabled={busy}
      >
        ⋯
      </button>
      {menuOpen && (
        <div className="meeting-menu" role="menu">
          <button role="menuitem" onClick={startRenaming}>Rename</button>
          <button role="menuitem" className="danger" onClick={handleDelete}>Delete meeting</button>
        </div>
      )}
    </li>
  );
}

export default MeetingListItem;
