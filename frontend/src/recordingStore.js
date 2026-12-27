// Keeps live recordings safe in the browser's own database (IndexedDB) while they record.
//
// The recorder hands us a piece of audio every second, and we save each piece right away.
// If the tab crashes, is closed, or the upload fails, the pieces are still here next time
// and can be joined back into the recording. A recording is deleted from here only once
// it has been transcribed successfully.
//
// IndexedDB is built into the browser: no server, nothing leaves this Mac.
// Its API is old-fashioned (events instead of promises), so we wrap it in promises below.

const DB_NAME = "meeting-transcriber";
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      // Runs the first time (or when DB_VERSION goes up): create the "tables"
      request.onupgradeneeded = () => {
        const db = request.result;
        // One entry per recording: { id, startedAt, mimeType, fields }
        db.createObjectStore("recordings", { keyPath: "id" });
        // One entry per 1-second piece: { recordingId, index, blob }
        const chunks = db.createObjectStore("chunks", { autoIncrement: true });
        chunks.createIndex("byRecording", "recordingId");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
}

// Run something in a transaction and wait until it's safely written
async function run(storeNames, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    Promise.resolve(work(tx)).then((value) => (result = value));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Start keeping a new recording. "fields" is what the backend needs to transcribe it
// later ({ two_channel, my_name }). Returns the recording's id.
export async function startRecording(mimeType, fields) {
  const id = crypto.randomUUID();
  await run(["recordings"], "readwrite", (tx) =>
    tx.objectStore("recordings").put({ id, startedAt: Date.now(), mimeType, fields })
  );
  return id;
}

export function addChunk(recordingId, index, blob) {
  return run(["chunks"], "readwrite", (tx) =>
    tx.objectStore("chunks").add({ recordingId, index, blob })
  );
}

// Recordings that were never transcribed, newest first, with their length in seconds
export async function listRecordings() {
  return run(["recordings", "chunks"], "readonly", async (tx) => {
    const recordings = await requestResult(tx.objectStore("recordings").getAll());
    const byRecording = tx.objectStore("chunks").index("byRecording");
    for (const recording of recordings) {
      // One piece per second, so the number of pieces is roughly the length
      recording.seconds = await requestResult(byRecording.count(recording.id));
    }
    return recordings.sort((a, b) => b.startedAt - a.startedAt);
  });
}

// Join the pieces back into one audio file
export async function getRecordingFile(recordingId) {
  const { recording, chunks } = await run(["recordings", "chunks"], "readonly", async (tx) => ({
    recording: await requestResult(tx.objectStore("recordings").get(recordingId)),
    chunks: await requestResult(tx.objectStore("chunks").index("byRecording").getAll(recordingId)),
  }));
  chunks.sort((a, b) => a.index - b.index);
  const blob = new Blob(chunks.map((c) => c.blob), { type: recording.mimeType });
  const extension = recording.mimeType.includes("mp4") ? "mp4" : "webm";
  return {
    file: new File([blob], `${recordingName(recording.startedAt)}.${extension}`, {
      type: recording.mimeType,
    }),
    fields: recording.fields,
  };
}

export async function deleteRecording(recordingId) {
  await run(["recordings", "chunks"], "readwrite", async (tx) => {
    tx.objectStore("recordings").delete(recordingId);
    const keys = await requestResult(
      tx.objectStore("chunks").index("byRecording").getAllKeys(recordingId)
    );
    for (const key of keys) tx.objectStore("chunks").delete(key);
  });
}

// "Meeting 2026-12-23 15-30"
export function recordingName(time = Date.now()) {
  const d = new Date(time);
  const pad = (n) => String(n).padStart(2, "0");
  return `Meeting ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
}
