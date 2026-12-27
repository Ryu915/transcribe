import { saveBlob } from "../api";
import { deleteRecording, getRecordingFile } from "../recordingStore";
import { useToast } from "../toast";
import Panel from "./Panel";

// Recordings that were saved in the browser but never transcribed: the tab crashed or was
// closed mid-meeting, or the upload failed. Each can be transcribed, downloaded or discarded.
//   recordings: [{ id, startedAt, seconds }] from listRecordings()
//   onTranscribe(file, fields, id): sends it off like a normal recording
//   onChanged(): reload the list
function RecoveredRecordings({ recordings, onTranscribe, onChanged, disabled }) {
  const toast = useToast();
  if (recordings.length === 0) return null;

  async function transcribe(id) {
    const { file, fields } = await getRecordingFile(id);
    onTranscribe(file, fields, id); // App deletes the saved copy once this succeeds
  }

  async function download(id) {
    const { file } = await getRecordingFile(id);
    saveBlob(file, file.name);
    toast.success(`Downloaded "${file.name}"`);
  }

  async function discard(id) {
    if (!window.confirm("Delete this recording for good? It hasn't been transcribed.")) return;
    await deleteRecording(id);
    onChanged();
    toast.success("Recording deleted");
  }

  return (
    <Panel title={`Unsaved recordings (${recordings.length})`} accent="#ca4754">
      <p className="muted">
        These were recorded but never transcribed, for example because the tab closed or
        the backend wasn't running. They're kept safe in this browser.
      </p>
      <ul className="recovered-list">
        {recordings.map((r) => (
          <li key={r.id}>
            <span>
              {new Date(r.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              <span className="muted"> · about {formatLength(r.seconds)}</span>
            </span>
            <span className="recovered-actions">
              <button onClick={() => transcribe(r.id)} disabled={disabled}>
                Transcribe
              </button>
              <button onClick={() => download(r.id)}>Download</button>
              <button className="danger" onClick={() => discard(r.id)} disabled={disabled}>
                Discard
              </button>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// 754 -> "12 min", 40 -> "40 sec"
function formatLength(seconds) {
  if (seconds < 60) return `${seconds} sec`;
  return `${Math.round(seconds / 60)} min`;
}

export default RecoveredRecordings;
