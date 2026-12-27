import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getJson, postFile, postJson } from "./api";
import CopyButton from "./components/CopyButton";
import ExportButtons from "./components/ExportButtons";
import MeetingHeader from "./components/MeetingHeader";
import ModelPicker from "./components/ModelPicker";
import Panel from "./components/Panel";
import Recorder from "./components/Recorder";
import TemplateManager from "./components/TemplateManager";
import TranscribeProgress from "./components/TranscribeProgress";

function App() {
  const [file, setFile] = useState(null);
  const [meetings, setMeetings] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

  // Installed AI models, and which one writes summaries and MOMs (remembered in the browser)
  const [models, setModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState(localStorage.getItem("aiModel") ?? "");
  // A copy in a ref: the summary starts after a transcription that may take minutes,
  // and should use the model chosen by THEN, not the one chosen when it started.
  const modelRef = useRef(selectedModel);

  // The open meeting and what the AI wrote for it
  const [transcript, setTranscript] = useState(null);
  const [summary, setSummary] = useState(null);
  const [mom, setMom] = useState(null);

  // What's in progress. We store WHICH meeting is being worked on (not just true/false),
  // so "Writing summary..." only shows on that meeting, not on one you opened meanwhile.
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState(null); // { stage, fraction, elapsed }
  const [summarizingId, setSummarizingId] = useState(null);
  const [momGeneratingId, setMomGeneratingId] = useState(null);
  const [error, setError] = useState("");

  // The id of the meeting on screen right now. A ref (not state) because the slow
  // AI calls need to check its CURRENT value when they finish, not the value from
  // when they started.
  const openMeetingIdRef = useRef(null);

  // Point at the rendered summary / MOM, so the Copy buttons can copy them formatted
  const summaryRef = useRef(null);
  const momRef = useRef(null);

  const summarizing = transcript && summarizingId === transcript.id;
  const generatingMom = transcript && momGeneratingId === transcript.id;

  // Load meetings and MOM formats once, when the page first opens
  useEffect(() => {
    getJson("/meetings")
      .then((data) => setMeetings(data))
      .catch((err) => setError(err.message));
    getJson("/templates")
      .then((data) => setTemplates(data))
      .catch((err) => setError(err.message));
    getJson("/models")
      .then((data) => {
        setModels(data.models);
        // Keep the remembered choice if it's still installed, otherwise use the default
        const ids = data.models.map((m) => m.id);
        if (!ids.includes(modelRef.current)) chooseModel(data.default ?? "");
      })
      .catch((err) => setError(err.message));
  }, []);

  function chooseModel(id) {
    setSelectedModel(id);
    modelRef.current = id;
    localStorage.setItem("aiModel", id);
  }

  // What to send to the backend: the chosen model, or nothing (= the backend's default)
  function modelForRequest() {
    return modelRef.current || undefined;
  }

  async function loadMeetings() {
    try {
      setMeetings(await getJson("/meetings"));
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadTemplates() {
    const data = await getJson("/templates");
    setTemplates(data);
    // If the selected format was just deleted, clear the selection
    setSelectedTemplateId((current) =>
      data.some((t) => String(t.id) === current) ? current : ""
    );
  }

  function showMeeting(meeting) {
    openMeetingIdRef.current = meeting.id;
    setTranscript(meeting);
    setSummary(meeting.summary ?? null);
    setMom(meeting.mom ?? null);
  }

  async function openMeeting(id) {
    setError("");
    try {
      showMeeting(await getJson(`/meetings/${id}`));
    } catch (err) {
      setError(err.message);
    }
  }

  function handleRenamed(updated) {
    if (openMeetingIdRef.current === updated.id) {
      // Keep everything else on screen, just swap in the new title
      setTranscript((current) => ({ ...current, title: updated.title }));
    }
    loadMeetings();
  }

  // Ask the AI to name the meeting from its summary.
  // force = false: only if you haven't renamed it yourself (runs after every summary)
  // force = true:  the Auto-name button, which replaces any name
  async function autoName(meetingId, force) {
    const result = await postJson(`/meetings/${meetingId}/auto-title`, {
      model: modelForRequest(),
      force,
    });
    if (result.changed) handleRenamed({ id: meetingId, title: result.title });
  }

  function handleDeleted(id) {
    if (openMeetingIdRef.current === id) {
      openMeetingIdRef.current = null;
      setTranscript(null);
      setSummary(null);
      setMom(null);
    }
    loadMeetings();
  }

  // Step 1: transcribe, then Step 2: summarize automatically.
  // Used for both uploaded files and live recordings.
  // "fields" carries recording info: { two_channel, my_name }
  async function transcribeFile(fileToSend, fields = {}) {
    setTranscribing(true);
    setTranscribeProgress(null);
    setError("");

    // A random id for this transcription. While the upload request is busy, we ask
    // the backend "how far along is <id>?" every second, on a separate request.
    const jobId = crypto.randomUUID();
    let polling = true;
    const timer = setInterval(async () => {
      try {
        const progress = await getJson(`/progress/${jobId}`);
        if (polling) setTranscribeProgress(progress.stage ? progress : null);
      } catch {
        // a missed update doesn't matter, the next one comes in a second
      }
    }, 1000);

    let meeting = null;
    try {
      meeting = await postFile("/transcribe", fileToSend, { ...fields, job_id: jobId });
      showMeeting(meeting);
      loadMeetings(); // refresh the list so the new meeting shows up
    } catch (err) {
      setError(err.message);
    } finally {
      polling = false;
      clearInterval(timer);
      setTranscribing(false);
    }

    if (meeting) {
      generateSummary(meeting.id);
    }
  }

  async function generateSummary(meetingId) {
    setSummarizingId(meetingId);
    setError("");
    try {
      const data = await postJson(`/meetings/${meetingId}/summary`, { model: modelForRequest() });
      // Only show it if that meeting is still the one on screen
      if (openMeetingIdRef.current === meetingId) setSummary(data);
      // Then name the meeting from the summary. A failure here isn't worth an error
      // banner: the meeting just keeps its current name.
      autoName(meetingId, false).catch(() => {});
    } catch (err) {
      if (openMeetingIdRef.current === meetingId) setError(err.message);
    } finally {
      setSummarizingId((current) => (current === meetingId ? null : current));
    }
  }

  async function generateMom() {
    const meetingId = transcript.id;
    setMomGeneratingId(meetingId);
    setError("");
    try {
      const data = await postJson(`/meetings/${meetingId}/mom`, {
        template_id: Number(selectedTemplateId),
        model: modelForRequest(),
      });
      if (openMeetingIdRef.current === meetingId) setMom(data);
    } catch (err) {
      if (openMeetingIdRef.current === meetingId) setError(err.message);
    } finally {
      setMomGeneratingId((current) => (current === meetingId ? null : current));
    }
  }

  return (
    <main className="app">
      <header className="topbar">
        <h1 className="logo">
          <span className="logo-mark">◉</span> meeting transcriber
        </h1>
        <ModelPicker models={models} value={selectedModel} onChange={chooseModel} />
      </header>

      {error && <p className="error">{error}</p>}

      <Panel title="New meeting" accent="#ca4754">
        <h3>Record live</h3>
        <Recorder onRecorded={transcribeFile} disabled={transcribing} />

        <h3>Or upload a recording</h3>
        <input
          type="file"
          accept="audio/*,video/*"
          onChange={(e) => setFile(e.target.files[0])}
        />{" "}
        <button onClick={() => transcribeFile(file)} disabled={!file || transcribing}>
          {transcribing ? "Transcribing..." : "Transcribe"}
        </button>
        {transcribing && <TranscribeProgress progress={transcribeProgress} />}
      </Panel>

      <Panel title="Past meetings">
        {meetings.length === 0 ? (
          <p>No meetings yet.</p>
        ) : (
          <ul className="meeting-list">
            {meetings.map((m) => (
              <li
                key={m.id}
                onClick={() => openMeeting(m.id)}
                className={transcript?.id === m.id ? "selected" : ""}
              >
                {m.title} <span className="muted">· {formatDateTime(m.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <TemplateManager templates={templates} onChange={loadTemplates} />

      {transcript && (
        <>
          <MeetingHeader
            key={transcript.id}
            meeting={transcript}
            dateText={formatDateTime(transcript.created_at)}
            onRenamed={handleRenamed}
            onAutoName={() => autoName(transcript.id, true)}
            canAutoName={Boolean(summary) && !summarizing}
            onDeleted={handleDeleted}
          />

          <Panel
            title="Summary"
            accent="#7fa7d9"
            actions={
              summary &&
              !summarizing && (
                <>
                  <CopyButton contentRef={summaryRef} text={summary.content} />
                  <ExportButtons
                    meetingId={transcript.id}
                    meetingTitle={transcript.title}
                    kind="summary"
                    content={summary.content}
                    onError={setError}
                  />
                </>
              )
            }
          >
            {summarizing && <p>Writing summary...</p>}
            {summary && !summarizing && (
              <>
                <div ref={summaryRef} className="markdown">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{summary.content}</ReactMarkdown>
                </div>
                <p className="muted"><small>Written by {summary.model}</small></p>
              </>
            )}
            <button onClick={() => generateSummary(transcript.id)} disabled={summarizing}>
              {summary ? "Regenerate summary" : "Generate summary"}
            </button>
          </Panel>

          <Panel
            title="Minutes of Meeting"
            accent="#8cbf7f"
            actions={
              mom &&
              !generatingMom && (
                <>
                  <CopyButton contentRef={momRef} text={mom.content} />
                  <ExportButtons
                    meetingId={transcript.id}
                    meetingTitle={transcript.title}
                    kind="mom"
                    content={mom.content}
                    onError={setError}
                  />
                </>
              )
            }
          >
            {templates.length === 0 ? (
              <p>Add a MOM format in the "MOM formats" panel above, then generate the MOM here.</p>
            ) : (
              <p>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                >
                  <option value="">Choose a MOM format...</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>{" "}
                <button onClick={generateMom} disabled={!selectedTemplateId || generatingMom}>
                  {generatingMom ? "Writing MOM..." : "Generate MOM"}
                </button>
              </p>
            )}
            {mom && !generatingMom && (
              <>
                <div ref={momRef} className="markdown">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{mom.content}</ReactMarkdown>
                </div>
                <p className="muted">
                  <small>
                    Format: {mom.template_name ?? "deleted format"} · Written by {mom.model}
                  </small>
                </p>
              </>
            )}
          </Panel>

          <Panel title="Transcript" accent="#646669">
            {transcript.segments.map((s, i) => (
              <p key={i} className="segment">
                <span className="time">{formatTime(s.start)}</span>
                {s.speaker && (
                  <span className={`speaker ${s.speaker === "Others" ? "others" : "me"}`}>
                    {s.speaker}
                  </span>
                )}
                {s.text}
              </p>
            ))}
          </Panel>
        </>
      )}
    </main>
  );
}

// Turns 75.3 seconds into "1:15"
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

// The database stores UTC ("2026-12-23 09:29:04"). Show it in your local time: "23 Dec 2026, 2:59 pm"
function formatDateTime(utcText) {
  if (!utcText) return "";
  const date = new Date(utcText.replace(" ", "T") + "Z"); // "Z" marks it as UTC
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default App;
