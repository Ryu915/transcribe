import { useEffect, useRef, useState } from "react";
import { addChunk, recordingName, startRecording } from "../recordingStore";
import { useToast } from "../toast";

// Records a live meeting: your microphone + the audio of the meeting's browser tab.
// They go into ONE stereo file: LEFT channel = your mic, RIGHT channel = everyone else.
// Keeping them apart is what lets the backend label lines "<your name>" vs "Others".
// When you stop, it hands the file to onRecorded(file, fields, recordingId).
// Every second of audio is also saved in the browser (recordingStore.js) while it records,
// so a crash or a failed upload doesn't lose the meeting. App deletes that copy once the
// recording has been transcribed.
// onStatusChange("recording" | "paused" | null) lets the sidebar show that a recording is running.
// onActiveRecording(id | null): which saved recording is still being recorded right now.
function Recorder({ onRecorded, onStatusChange, onActiveRecording, disabled }) {
  const toast = useToast();
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [includeTab, setIncludeTab] = useState(true);
  // Remembered in the browser (localStorage), so you only type it once
  const [myName, setMyName] = useState(() => localStorage.getItem("myName") || "");

  function handleNameChange(e) {
    setMyName(e.target.value);
    localStorage.setItem("myName", e.target.value);
  }

  // useRef keeps values between redraws without causing a redraw when they change.
  // Good for things the screen doesn't show, like the recorder object itself.
  const recorderRef = useRef(null);
  const streamsRef = useRef([]);
  const audioContextRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  // Warn before closing or refreshing the page mid-recording (the audio would be lost)
  useEffect(() => {
    if (!recording) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [recording]);

  async function start() {
    try {
      // 1. Your microphone
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamsRef.current = [mic];

      // 2. The meeting tab's audio (the other people). Chrome requires asking for
      //    video too; we simply don't record it.
      if (includeTab) {
        const tab = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
          selfBrowserSurface: "exclude", // don't offer this app's own tab
        });
        streamsRef.current.push(tab);
        if (tab.getAudioTracks().length === 0) {
          throw new Error(
            'No meeting audio was shared. Choose the meeting tab and turn on "Also share tab audio".'
          );
        }
        // Clicking Chrome's "Stop sharing" bar also finishes the recording
        tab.getVideoTracks()[0]?.addEventListener("ended", stop);
      }

      // 3. Put the mic on the LEFT channel and the tab on the RIGHT channel.
      //    (A ChannelMerger takes mono inputs and makes them channels of one stream.)
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      const mixed = audioContext.createMediaStreamDestination();
      const twoChannel = streamsRef.current.length === 2;
      if (twoChannel) {
        const merger = audioContext.createChannelMerger(2);
        streamsRef.current.forEach((stream, index) => {
          // index 0 = mic -> left, index 1 = tab -> right
          audioContext.createMediaStreamSource(stream).connect(merger, 0, index);
        });
        merger.connect(mixed);
      } else {
        // Mic only (in-person meeting): record it as-is
        audioContext.createMediaStreamSource(streamsRef.current[0]).connect(mixed);
      }

      // 4. Record the mixed stream, collecting a chunk every second
      const options = { audioBitsPerSecond: 64000 }; // ~30 MB per hour
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        options.mimeType = "audio/webm;codecs=opus";
      }
      const recorder = new MediaRecorder(mixed.stream, options);
      recorderRef.current = recorder;
      chunksRef.current = [];
      const fields = { two_channel: twoChannel, my_name: myName.trim() || "You" };
      const name = recordingName();

      // 5. Start a safety copy in the browser's database, one piece per second
      //    If the browser won't allow it (e.g. a private window), record without a backup.
      const recordingId = await startRecording(recorder.mimeType || "audio/webm", fields).catch(
        () => null
      );
      onActiveRecording(recordingId);
      let pieceNumber = 0;
      let warned = !recordingId;
      if (!recordingId) toast.error("Recording without a backup: don't close this tab until it's transcribed.");

      recorder.ondataavailable = (e) => {
        if (e.data.size === 0) return;
        chunksRef.current.push(e.data);
        if (!recordingId) return;
        addChunk(recordingId, pieceNumber++, e.data).catch(() => {
          // e.g. the disk is full. Keep recording in memory; just say the backup stopped.
          if (!warned) toast.error("Couldn't save a backup of this recording. Don't close the tab.");
          warned = true;
        });
      };
      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        const extension = type.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(chunksRef.current, { type });
        cleanup();
        onRecorded(new File([blob], `${name}.${extension}`, { type }), fields, recordingId);
      };

      recorder.start(1000);
      setSeconds(0);
      startTimer();
      setRecording(true);
      onStatusChange("recording");
    } catch (err) {
      cleanup();
      toast.error(
        err.name === "NotAllowedError"
          ? "Recording was cancelled or permission was denied."
          : err.message
      );
    }
  }

  function startTimer() {
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }

  // Pause: the recorder keeps the file open but adds nothing to it until you resume.
  // The paused stretch is simply left out, so the transcript's times skip over it.
  function pause() {
    recorderRef.current?.pause();
    clearInterval(timerRef.current);
    setPaused(true);
    onStatusChange("paused");
  }

  function resume() {
    recorderRef.current?.resume();
    startTimer();
    setPaused(false);
    onStatusChange("recording");
  }

  function stop() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop(); // fires recorder.onstop above
    }
  }

  // Release the mic and the tab share so Chrome's "recording" indicators go away
  function cleanup() {
    clearInterval(timerRef.current);
    streamsRef.current.forEach((stream) => stream.getTracks().forEach((t) => t.stop()));
    streamsRef.current = [];
    audioContextRef.current?.close();
    audioContextRef.current = null;
    recorderRef.current = null;
    setRecording(false);
    setPaused(false);
    onStatusChange(null);
    onActiveRecording(null);
  }

  if (recording) {
    return (
      <div className="recorder-controls">
        {paused ? (
          <span className="recording-indicator paused">❚❚ Paused {formatDuration(seconds)}</span>
        ) : (
          <span className="recording-indicator">● Recording {formatDuration(seconds)}</span>
        )}
        {paused ? (
          <button onClick={resume}>Resume</button>
        ) : (
          <button onClick={pause} title="Stop recording for a moment, e.g. during a break">
            Pause
          </button>
        )}
        <button onClick={stop}>Stop and transcribe</button>
      </div>
    );
  }

  return (
    <div>
      <p>
        <label>
          Your name (labels your lines in the transcript):{" "}
          <input value={myName} onChange={handleNameChange} placeholder="You" />
        </label>
      </p>
      <button onClick={start} disabled={disabled}>Start recording</button>{" "}
      <label>
        <input
          type="checkbox"
          checked={includeTab}
          onChange={(e) => setIncludeTab(e.target.checked)}
        />{" "}
        Include meeting tab audio (untick for in-person meetings)
      </label>
    </div>
  );
}

// 3725 -> "1:02:05"
function formatDuration(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export default Recorder;
