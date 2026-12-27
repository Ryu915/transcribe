import { useState } from "react";
import { downloadFromServer, saveBlob } from "../api";
import { useToast } from "../toast";

// "Word" and "Markdown" download buttons for the summary or the MOM.
// kind is "summary" or "mom"; content is the Markdown the AI wrote.
function ExportButtons({ meetingId, meetingTitle, kind, content }) {
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const label = kind === "mom" ? "MOM" : "Summary";
  const baseName = `${fileSafe(meetingTitle)} - ${label}`;

  async function downloadWord() {
    setDownloading(true);
    try {
      // The backend builds the .docx from the latest saved version
      await downloadFromServer(`/meetings/${meetingId}/${kind}.docx`, `${baseName}.docx`);
      toast.success(`Downloaded "${baseName}.docx"`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  }

  function downloadMarkdown() {
    // Markdown is just text, so the browser can make this file by itself
    saveBlob(new Blob([content], { type: "text/markdown" }), `${baseName}.md`);
    toast.success(`Downloaded "${baseName}.md"`);
  }

  return (
    <>
      <button onClick={downloadWord} disabled={downloading}>
        {downloading ? "Exporting..." : "Word"}
      </button>
      <button onClick={downloadMarkdown}>Markdown</button>
    </>
  );
}

// "Meeting 2026-12-23 15-26.webm" -> "Meeting 2026-12-23 15-26"
// and remove characters that aren't allowed in file names.
function fileSafe(title) {
  return (
    title
      .replace(/\.(webm|wav|mp3|m4a|mp4|aiff?|ogg|flac|mov)$/i, "")
      .replace(/\s*:\s*/g, " - ") // "Website Redesign: Pricing" -> "Website Redesign - Pricing"
      .replace(/[/\\:*?"<>|]/g, "-")
      .trim() || "Meeting"
  );
}

export default ExportButtons;
