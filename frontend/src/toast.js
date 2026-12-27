import { createContext, useContext } from "react";

// Pop-up messages ("toasts") that any component can show:
//   const toast = useToast();
//   toast.success("Copied");   toast.error("Couldn't reach the backend");
//
// A "context" lets components deep in the page reach something from the top without
// passing it down through every component in between. ToastProvider (in
// components/Toasts.jsx) wraps the whole app and fills it in.
export const ToastContext = createContext(null);

export function useToast() {
  return useContext(ToastContext);
}
