// Shows what the backend is doing while it transcribes, e.g.
// "Transcribing your side · 42% · about 1 min left", with a progress bar.
// progress = { stage, fraction (0 to 1), elapsed (seconds) } from GET /progress/{job_id}
function TranscribeProgress({ progress }) {
  const stage = progress?.stage ?? "Uploading the recording";
  const fraction = progress?.fraction ?? 0;
  const percent = Math.round(fraction * 100);

  return (
    <div className="progress">
      <p>
        {stage}... <strong>{percent}%</strong>
        <span className="muted"> · {timeLeft(progress)}</span>
      </p>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

// If 25% took 20 seconds, the rest takes about 60 more
function timeLeft(progress) {
  if (!progress || progress.fraction < 0.05 || progress.elapsed < 3) return "working out the time left";
  const seconds = (progress.elapsed / progress.fraction) * (1 - progress.fraction);
  if (seconds < 60) return "less than a minute left";
  return `about ${Math.round(seconds / 60)} min left`;
}

export default TranscribeProgress;
