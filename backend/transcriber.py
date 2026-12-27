import os
import subprocess
import sys
import tempfile
import threading
import types

import mlx_whisper

WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo"

# Phrases Whisper tends to "hear" in silence. In a two-channel recording one side
# is often silent for minutes, so we drop these when they stand alone.
SILENCE_HALLUCINATIONS = {
    "thank you.", "thank you", "thanks for watching!", "thanks for watching.",
    "you", "bye.", ".", "okay.",
}


# ---------- Progress ----------
# mlx-whisper shows its progress with a terminal progress bar (tqdm). We swap that bar
# for a tiny class that passes the progress to us instead, so the app can show it.
# "threading.local" keeps the callback per request, in case two run at the same time.
_progress = threading.local()


class _ProgressBar:
    def __init__(self, total=None, **kwargs):
        self.total = total or 1
        self.done = 0

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def update(self, n):
        self.done += n
        callback = getattr(_progress, "callback", None)
        if callback:
            callback(min(self.done / self.total, 1.0))


# "mlx_whisper.transcribe" is also the name of a function, so fetch the module itself
sys.modules["mlx_whisper.transcribe"].tqdm = types.SimpleNamespace(tqdm=_ProgressBar)


def _no_report(stage, fraction):
    pass


def transcribe_audio(audio_path, speaker=None, skip_silence=False, on_progress=None):
    """
    Turn one audio file into a list of timestamped segments.
    on_progress(fraction) is called as Whisper works through the audio (0.0 to 1.0).
    """
    options = {}
    if skip_silence:
        # Word-level timing gives accurate start times after long silences, which
        # matters when we merge two channels by time. It also lets Whisper skip
        # made-up text in silent stretches.
        options = {"word_timestamps": True, "hallucination_silence_threshold": 2.0}

    _progress.callback = on_progress
    try:
        result = mlx_whisper.transcribe(
            audio_path,
            path_or_hf_repo=WHISPER_MODEL,
            condition_on_previous_text=False,  # stops Whisper repeating itself on long audio
            **options,
        )
    finally:
        _progress.callback = None

    segments = []
    for s in result["segments"]:
        text = s["text"].strip()
        if not text:
            continue
        if skip_silence and (
            s.get("no_speech_prob", 0) > 0.6 or text.lower() in SILENCE_HALLUCINATIONS
        ):
            continue
        words = s.get("words") or []
        start = words[0]["start"] if words else s["start"]
        end = words[-1]["end"] if words else s["end"]
        segments.append({"start": start, "end": end, "text": text, "speaker": speaker})

    # If EVERYTHING Whisper "heard" is one of its silence phrases, nobody actually spoke
    # (muted mic, silent file). A real "Thank you." in a real meeting is kept, because
    # then there's other speech around it.
    if all(s["text"].lower() in SILENCE_HALLUCINATIONS for s in segments):
        return []
    return segments


def transcribe_one_channel(audio_path, report=_no_report):
    """An upload or a mic-only recording: one pass, no speaker labels."""
    report("Transcribing", 0)
    return transcribe_audio(audio_path, on_progress=lambda f: report("Transcribing", f))


def transcribe_two_channels(audio_path, my_name, report=_no_report):
    """
    Recordings from the app are stereo: LEFT = your mic, RIGHT = the meeting tab.
    We split them, transcribe each side, label it, and merge by time.
    Returns None if the file isn't stereo, so the caller can fall back.
    report(stage, fraction) is told how far along we are: each side is half the work.
    """
    report("Separating your voice from the meeting audio", 0)
    with tempfile.TemporaryDirectory() as folder:
        mic_path = os.path.join(folder, "mic.wav")
        others_path = os.path.join(folder, "others.wav")
        split = subprocess.run(
            [
                "ffmpeg", "-loglevel", "error", "-y", "-i", audio_path,
                "-filter_complex", "[0:a]channelsplit=channel_layout=stereo[left][right]",
                "-map", "[left]", "-ar", "16000", mic_path,
                "-map", "[right]", "-ar", "16000", others_path,
            ],
            capture_output=True,
        )
        if split.returncode != 0:
            return None  # not a stereo file

        mine = "Transcribing your side"
        theirs = "Transcribing the other participants"
        report(mine, 0)
        segments = transcribe_audio(
            mic_path, speaker=my_name, skip_silence=True,
            on_progress=lambda f: report(mine, f * 0.5),
        )
        report(theirs, 0.5)
        segments += transcribe_audio(
            others_path, speaker="Others", skip_silence=True,
            on_progress=lambda f: report(theirs, 0.5 + f * 0.5),
        )

    segments.sort(key=lambda s: s["start"])
    return segments


def segments_to_text(segments):
    """
    Build the transcript text the AI reads.
    With speakers:  "Ishaan: ...\\nOthers: ..."  (back-to-back lines by one speaker are joined)
    Without:        one plain paragraph.
    """
    if not any(s.get("speaker") for s in segments):
        return " ".join(s["text"] for s in segments)

    lines = []  # list of [speaker, [texts]]
    for s in segments:
        if lines and lines[-1][0] == s["speaker"]:
            lines[-1][1].append(s["text"])
        else:
            lines.append([s["speaker"], [s["text"]]])
    return "\n".join(f"{speaker}: {' '.join(texts)}" for speaker, texts in lines)
