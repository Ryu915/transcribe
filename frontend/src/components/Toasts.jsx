import { useCallback, useMemo, useRef, useState } from "react";
import { ToastContext } from "../toast";

const SHOW_FOR_MS = { success: 3000, error: 7000 }; // errors stay longer, they matter more

// Wraps the app, keeps the list of messages on screen, and draws them in a corner.
function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  // A copy of the list in a ref, so show() can check what's on screen right now
  const toastsRef = useRef([]);
  const nextId = useRef(0);

  const update = (list) => {
    toastsRef.current = list;
    setToasts(list);
  };

  const dismiss = useCallback((id) => {
    update(toastsRef.current.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (kind, message) => {
      // The same message twice at once (e.g. three "Can't reach the backend" when the
      // page loads) is shown once
      if (toastsRef.current.some((t) => t.kind === kind && t.message === message)) return;
      const id = ++nextId.current;
      update([...toastsRef.current, { id, kind, message }]);
      setTimeout(() => dismiss(id), SHOW_FOR_MS[kind]);
    },
    [dismiss]
  );

  // useMemo: the same object every render, so components using it don't redo work
  const toast = useMemo(
    () => ({
      success: (message) => show("success", message),
      error: (message) => show("error", message),
    }),
    [show]
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {/* aria-live: screen readers read new messages out loud */}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.kind}`}
            onClick={() => dismiss(t.id)}
            title="Click to close"
          >
            {t.kind === "error" ? "✕ " : "✓ "}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export default ToastProvider;
