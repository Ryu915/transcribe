import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const API_URL = "http://127.0.0.1:8000";

function App() {

  const [file, setFile] = useState(null);
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [meetings, setMeetings] = useState([]);
  const [mom, setMom] = useState(null);
  const [generating, setGenerating] = useState(false);

  async function loadMeetings() {
    const response = await fetch(`${API_URL}/meetings`);
    const data = await response.json();
    setMeetings(data);
  }

  async function openMeeting(id) {
    setError("");
    const response = await fetch(`${API_URL}/meetings/${id}`);
    if (!response.ok) {
      setError(`Could not open meeting: ${response.status}`);
      return;
    }
    const data = await response.json();
    setTranscript(data);
    setMom(data.summary); // show the saved MOM, if there is one
  }

  async function handleGenerateMom() {
    setGenerating(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/meetings/${transcript.id}/summary`, {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }
      setMom(await response.json());
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  // Load the meeting list once, when the page first opens
  useEffect(() => {
    fetch(`${API_URL}/meetings`)
      .then((response) => response.json())
      .then((data) => setMeetings(data));
  }, []);

  async function handleTranscribe() {
    setLoading(true); 
    setError("");
    setTranscript(null);
    setMom(null);

    // Package the file
    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await fetch(`${API_URL}/transcribe`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }
      const data = await response.json();
      setTranscript(data);
      loadMeetings(); // refresh the list so the new meeting shows up
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 720, margin: "40px auto", fontFamily: "system-ui"}}>
      <h1>Meeting Transcriber</h1>

      <input
        type="file"
        accept="audio/*,video/*"
        onChange={(e) => setFile(e.target.files[0])}
      />
      <button onClick={handleTranscribe} disabled={!file || loading}>
        {loading ? "Transcribing..." : "Transcribe"}
      </button>

      <h2>Past meetings</h2>
      <ul>
        {meetings.map((m) => (
          <li
            key={m.id}
            onClick={() => openMeeting(m.id)}
            style={{ cursor: "pointer" }}
          >
            {m.title} ({m.created_at})
          </li>
        ))}
      </ul>

      {error && <p style={{ color: "red" }}>{error}</p>}

      {transcript && (
        <section>
          <button onClick={handleGenerateMom} disabled={generating}>
            {generating ? "Writing MOM..." : "Generate MOM"}
          </button>

          {mom && (
            <div>
              <h2>Minutes of Meeting</h2>
              <p><small>Written by {mom.model}</small></p>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{mom.content}</ReactMarkdown>
            </div>
          )}

          <h2>Transcript</h2>
          {transcript.segments.map((s, i) => (
            <p key={i}>
              <strong>{formatTime(s.start)}</strong> {s.text}
            </p>
          ))}
        </section>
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

export default App;