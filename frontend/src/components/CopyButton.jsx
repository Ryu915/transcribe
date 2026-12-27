import { useState } from "react";
import { useToast } from "../toast";

// Copies formatted content, so headings and tables survive when pasted into
// Gmail, Outlook, Google Docs or Word. Apps that only take plain text get the Markdown.
//   contentRef: points at the element showing the formatted content
//   text:       the plain Markdown version
function CopyButton({ contentRef, text }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const element = contentRef.current;
    try {
      if (element && window.ClipboardItem) {
        const html = withInlineTableBorders(element);
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Copied. Paste it into Gmail, Docs or Word");
    } catch {
      toast.error("Couldn't copy. Your browser may have blocked clipboard access.");
    }
  }

  return <button onClick={handleCopy}>{copied ? "Copied ✓" : "Copy"}</button>;
}

// Our table borders come from index.css, which doesn't travel with copied content.
// So we write the borders directly onto a copy of the table before copying it.
function withInlineTableBorders(element) {
  const clone = element.cloneNode(true);
  clone.querySelectorAll("table").forEach((table) => {
    table.setAttribute("style", "border-collapse: collapse;");
  });
  clone.querySelectorAll("th, td").forEach((cell) => {
    cell.setAttribute("style", "border: 1px solid #999; padding: 4px 8px; text-align: left;");
  });
  return clone.innerHTML;
}

export default CopyButton;
