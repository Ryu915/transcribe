import { useState } from "react";

const API_URL = "http://127.0.0.1:8000";

function App() {

  const [file, setFile] = useState(null);
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleTranscribe() {
    setLoading(true); 
    setError("");
    setTranscript(null);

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

      {error && <p style={{ color: "red" }}>{error}</p>}

      {transcript && (
        <section>
          <h2>Transcipt</h2>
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