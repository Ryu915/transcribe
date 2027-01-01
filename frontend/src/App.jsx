import { useEffect, useRef, useState } from "react";
import { getJson, postFile, postJson } from "./api";
import AskPanel from "./components/AskPanel";
import DocPanel from "./components/DocPanel";
import MeetingHeader from "./components/MeetingHeader";
import MeetingListItem from "./components/MeetingListItem";
import ModelPicker from "./components/ModelPicker";
import Panel from "./components/Panel";
import ProvidersSettings from "./components/ProvidersSettings";
import Recorder from "./components/Recorder";
import RecoveredRecordings from "./components/RecoveredRecordings";
import TemplateManager from "./components/TemplateManager";
import ThemePicker from "./components/ThemePicker";
import TranscribeProgress from "./components/TranscribeProgress";
import { deleteRecording, listRecordings } from "./recordingStore";
import { useToast } from "./toast";

function App() {
  const toast = useToast();

  // Which page the right-hand side shows: "new" (record / upload), "ask", "formats", "providers" or "meeting"
  const [view, setView] = useState("new");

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
  // A moment of a transcript to show, after clicking a citation like [12:34] in an answer
  const [seekTarget, setSeekTarget] = useState(null); // { meetingId, seconds, request }
  const transcriptRef = useRef(null);
  const seekCountRef = useRef(0); // a new number per click, so clicking the same citation again still works

  // What's in progress. We store WHICH meeting is being worked on (not just true/false),
  // so "Writing summary..." only shows on that meeting, not on one you opened meanwhile.
  const [recordingStatus, setRecordingStatus] = useState(null); // "recording" | "paused" | null
  // Recordings saved in the browser that were never transcribed (crash, closed tab, failed upload)
  const [unsavedRecordings, setUnsavedRecordings] = useState([]);
  // The one being recorded right now: it's saved too, but it isn't "unsaved" yet
  const activeRecordingIdRef = useRef(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState(null); // { stage, fraction, elapsed }
  const [summarizingId, setSummarizingId] = useState(null);
  const [momGeneratingId, setMomGeneratingId] = useState(null);

  // The id of the meeting on screen right now. A ref (not state) because the slow
  // AI calls need to check its CURRENT value when they finish, not the value from
  // when they started.
  const openMeetingIdRef = useRef(null);

  const summarizing = transcript && summarizingId === transcript.id;
  const generatingMom = transcript && momGeneratingId === transcript.id;

  function applyModels(data) {
    setModels(data.models);
    // Keep the remembered choice if it's still available, otherwise use the default
    const ids = data.models.map((m) => m.id);
    if (!ids.includes(modelRef.current)) chooseModel(data.default ?? "");
  }

  // After adding or removing an API key, the list of models changes
  function reloadModels() {
    getJson("/models")
      .then(applyModels)
      .catch((err) => toast.error(err.message));
  }

  function reloadUnsavedRecordings() {
    listRecordings()
      .then((list) => setUnsavedRecordings(list.filter((r) => r.id !== activeRecordingIdRef.current)))
      .catch(() => {});
  }

  function chooseModel(id) {
    setSelectedModel(id);
    modelRef.current = id;
    localStorage.setItem("aiModel", id);
  }

  // What to send to the backend: the chosen model, or nothing (= the backend's default)
  function modelForRequest() {
    return modelRef.current || undefined;
  }

  // Load meetings, MOM formats and models once, when the page first opens.
  // (Placed after the functions it uses.)
  useEffect(() => {
    getJson("/meetings")
      .then((data) => setMeetings(data))
      .catch((err) => toast.error(err.message));
    getJson("/templates")
      .then((data) => setTemplates(data))
      .catch((err) => toast.error(err.message));
    getJson("/models")
      .then((data) => applyModels(data))
      .catch((err) => toast.error(err.message));
    listRecordings()
      .then((list) => {
        setUnsavedRecordings(list);
        if (list.length > 0) toast.error("Found a recording that wasn't transcribed. See New meeting.");
      })
      .catch(() => {}); // no browser storage: nothing to recover
    // Runs once on page load on purpose: applyModels is a new function every render,
    // so listing it here would reload everything after every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  async function loadMeetings() {
    try {
      setMeetings(await getJson("/meetings"));
    } catch (err) {
      toast.error(err.message);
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
    setView("meeting");
  }

  async function openMeeting(id) {
    try {
      showMeeting(await getJson(`/meetings/${id}`));
    } catch (err) {
      toast.error(err.message);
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
    if (result.changed) {
      handleRenamed({ id: meetingId, title: result.title });
      toast.success(`Named "${result.title}"`);
    }
  }

  function handleDeleted(id) {
    localStorage.removeItem(`ask:${id}`); // its chat goes too
    if (openMeetingIdRef.current === id) {
      openMeetingIdRef.current = null;
      setTranscript(null);
      setSummary(null);
      setMom(null);
      setView("new");
    }
    loadMeetings();
  }

  // Open a meeting at a moment of its transcript (seconds = null: just open it)
  async function seek(meetingId, seconds) {
    if (openMeetingIdRef.current !== meetingId || view !== "meeting") await openMeeting(meetingId);
    if (seconds !== null) setSeekTarget({ meetingId, seconds, request: ++seekCountRef.current });
  }

  // After a seek, scroll the highlighted line into view
  useEffect(() => {
    if (!seekTarget) return;
    transcriptRef.current
      ?.querySelector(".segment.highlight")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [seekTarget]);

  // Step 1: transcribe, then Step 2: summarize automatically.
  // Used for both uploaded files and live recordings.
  // "fields" carries recording info: { two_channel, my_name }
  // "recordingId": the browser's safety copy of a live recording, deleted once this works
  async function transcribeFile(fileToSend, fields = {}, recordingId = null) {
    setTranscribing(true);
    setTranscribeProgress(null);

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
      if (meeting.segments.length > 0) {
        toast.success("Transcribed. Writing the summary now");
      } else {
        toast.error("No speech was found in this recording. Was the microphone muted?");
      }
      if (recordingId) await deleteRecording(recordingId).catch(() => {});
    } catch (err) {
      toast.error(
        recordingId
          ? `${err.message} The recording is saved: try again from "Unsaved recordings".`
          : err.message
      );
    } finally {
      polling = false;
      clearInterval(timer);
      setTranscribing(false);
      if (recordingId) reloadUnsavedRecordings();
    }

    if (meeting && meeting.segments.length > 0) {
      generateSummary(meeting.id);
    }
  }

  async function generateSummary(meetingId) {
    setSummarizingId(meetingId);
    try {
      const data = await postJson(`/meetings/${meetingId}/summary`, { model: modelForRequest() });
      // Only show it if that meeting is still the one on screen
      if (openMeetingIdRef.current === meetingId) setSummary(data);
      toast.success("Summary ready");
      // Then name the meeting from the summary. A failure here isn't worth an error
      // message: the meeting just keeps its current name.
      autoName(meetingId, false).catch(() => {});
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSummarizingId((current) => (current === meetingId ? null : current));
    }
  }

  async function generateMom() {
    const meetingId = transcript.id;
    setMomGeneratingId(meetingId);
    try {
      const data = await postJson(`/meetings/${meetingId}/mom`, {
        template_id: Number(selectedTemplateId),
        model: modelForRequest(),
      });
      if (openMeetingIdRef.current === meetingId) setMom(data);
      toast.success("MOM ready");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setMomGeneratingId((current) => (current === meetingId ? null : current));
    }
  }

  // The transcript line a citation pointed to: the last one starting at or before that time
  let highlighted = -1;
  if (transcript && seekTarget?.meetingId === transcript.id) {
    transcript.segments.forEach((s, i) => {
      if (Math.floor(s.start) <= seekTarget.seconds) highlighted = i;
    });
  }

  // What the "New meeting" item in the sidebar says is going on, if anything
  let newMeetingStatus = null;
  if (recordingStatus === "recording") newMeetingStatus = <span className="live">● rec</span>;
  if (recordingStatus === "paused") newMeetingStatus = <span className="muted">❚❚ paused</span>;
  if (!newMeetingStatus && unsavedRecordings.length > 0) {
    newMeetingStatus = <span className="live-static">{unsavedRecordings.length} unsaved</span>;
  }
  if (transcribing) {
    const percent = Math.round((transcribeProgress?.fraction ?? 0) * 100);
    newMeetingStatus = <span className="muted">{percent}%</span>;
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="logo">
          <span className="logo-mark">◉</span> Meeting Transcriber
        </h1>
        <div className="topbar-controls">
          <ModelPicker models={models} value={selectedModel} onChange={chooseModel} />
          <ThemePicker />
        </div>
      </header>

      <div className="layout">
        {/* ---------- Left: where to go ---------- */}
        <aside className="sidebar">
          <nav>
            <button
              className={`nav-item ${view === "new" ? "active" : ""}`}
              onClick={() => setView("new")}
            >
              <span>+ New meeting</span>
              {newMeetingStatus}
            </button>
            <button
              className={`nav-item ${view === "ask" ? "active" : ""}`}
              onClick={() => setView("ask")}
            >
              <span>Ask your meetings</span>
            </button>
            <button
              className={`nav-item ${view === "formats" ? "active" : ""}`}
              onClick={() => setView("formats")}
            >
              <span>MOM formats</span>
              <span className="muted">{templates.length}</span>
            </button>
            <button
              className={`nav-item ${view === "providers" ? "active" : ""}`}
              onClick={() => setView("providers")}
            >
              <span>AI providers</span>
              <span className="muted">{models.some((m) => m.provider !== "local") ? "☁" : ""}</span>
            </button>
          </nav>

          <h2 className="sidebar-heading">meetings</h2>
          {meetings.length === 0 ? (
            <p className="muted sidebar-empty">No meetings yet.</p>
          ) : (
            <ul className="meeting-list">
              {meetings.map((m) => (
                <MeetingListItem
                  key={m.id}
                  meeting={m}
                  dateText={formatDateTime(m.created_at)}
                  selected={view === "meeting" && transcript?.id === m.id}
                  onOpen={() => openMeeting(m.id)}
                  onRenamed={handleRenamed}
                  onDeleted={handleDeleted}
                />
              ))}
            </ul>
          )}
        </aside>

        {/* ---------- Right: the page you picked ---------- */}
        <main className="content">
          {/* Hidden rather than removed when you look at something else, so a
              recording keeps going while you browse your other meetings */}
          <div hidden={view !== "new"}>
            <RecoveredRecordings
              recordings={unsavedRecordings}
              onTranscribe={transcribeFile}
              onChanged={reloadUnsavedRecordings}
              disabled={transcribing}
            />

            <Panel title="Record live" accent="#ca4754">
              <Recorder
                onRecorded={transcribeFile}
                onStatusChange={setRecordingStatus}
                onActiveRecording={(id) => (activeRecordingIdRef.current = id)}
                disabled={transcribing}
              />
            </Panel>

            <Panel title="Or upload a recording" accent="#ca4754">
              <input
                type="file"
                accept="audio/*,video/*"
                onChange={(e) => setFile(e.target.files[0])}
              />{" "}
              <button onClick={() => transcribeFile(file)} disabled={!file || transcribing}>
                {transcribing ? "Transcribing..." : "Transcribe"}
              </button>
            </Panel>

            {transcribing && (
              <Panel title="Transcribing" accent="#ca4754">
                <TranscribeProgress progress={transcribeProgress} />
              </Panel>
            )}
          </div>

          {view === "ask" && (
            <AskPanel
              title="Ask your meetings"
              meetingId={null}
              meetings={meetings}
              getModel={modelForRequest}
              onSeek={seek}
            />
          )}

          {view === "formats" && <TemplateManager templates={templates} onChange={loadTemplates} />}

          {view === "providers" && <ProvidersSettings onChange={reloadModels} />}

          {view === "meeting" && transcript && (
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

              <DocPanel
                key={`summary-${transcript.id}`}
                kind="summary"
                title="Summary"
                accent="#7fa7d9"
                meeting={transcript}
                doc={summary}
                busy={summarizing}
                busyText="Writing summary..."
                footer={summary && `Written by ${summary.model}`}
                onSaved={setSummary}
                after={
                  <button onClick={() => generateSummary(transcript.id)} disabled={summarizing}>
                    {summary ? "Regenerate summary" : "Generate summary"}
                  </button>
                }
              />

              <DocPanel
                key={`mom-${transcript.id}`}
                kind="mom"
                title="Minutes of Meeting"
                accent="#8cbf7f"
                meeting={transcript}
                doc={mom}
                busy={generatingMom}
                busyText="Writing MOM..."
                footer={mom && `Format: ${mom.template_name ?? "deleted format"} · Written by ${mom.model}`}
                onSaved={setMom}
                before={
                  templates.length === 0 ? (
                    <p>
                      No MOM formats yet.{" "}
                      <button onClick={() => setView("formats")}>Add a MOM format</button>
                    </p>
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
                  )
                }
              />

              <AskPanel
                key={`ask-${transcript.id}`}
                title="Ask about this meeting"
                meetingId={transcript.id}
                meetings={meetings}
                getModel={modelForRequest}
                onSeek={seek}
                collapseKey="ask"
              />

              <Panel
                title="Transcript"
                accent="#646669"
                collapseKey="transcript"
                openRequest={seekTarget?.meetingId === transcript.id ? seekTarget.request : undefined}
              >
                <div ref={transcriptRef}>
                {transcript.segments.length === 0 && (
                  <p className="muted">No speech was found in this recording.</p>
                )}
                {transcript.segments.map((s, i) => (
                  <p key={i} className={`segment ${i === highlighted ? "highlight" : ""}`}>
                    <span className="time">{formatTime(s.start)}</span>
                    {s.speaker && (
                      <span className={`speaker ${s.speaker === "Others" ? "others" : "me"}`}>
                        {s.speaker}
                      </span>
                    )}
                    {s.text}
                  </p>
                ))}
                </div>
              </Panel>
            </>
          )}
        </main>
      </div>
    </div>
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
