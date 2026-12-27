import os
import subprocess
import tempfile

import mlx_whisper

WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo"

# Phrases Whisper tends to "hear" in silence. In a two-channel recording one side
# is often silent for minutes, so we drop these when they stand alone.
SILENCE_HALLUCINATIONS = {
    "thank you.", "thank you", "thanks for watching!", "thanks for watching.",
    "you", "bye.", ".", "okay.",
}


def transcribe_audio(audio_path, speaker=None, skip_silence=False):
    """Turn one audio file into a list of timestamped segments."""
    options = {}
    if skip_silence:
        # Word-level timing gives accurate start times after long silences, which
        # matters when we merge two channels by time. It also lets Whisper skip
        # made-up text in silent stretches.
        options = {"word_timestamps": True, "hallucination_silence_threshold": 2.0}

    result = mlx_whisper.transcribe(
        audio_path,
        path_or_hf_repo=WHISPER_MODEL,
        condition_on_previous_text=False,  # stops Whisper repeating itself on long audio
        **options,
    )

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
    return segments


def transcribe_two_channels(audio_path, my_name):
    """
    Recordings from the app are stereo: LEFT = your mic, RIGHT = the meeting tab.
    We split them, transcribe each side, label it, and merge by time.
    Returns None if the file isn't stereo, so the caller can fall back.
    """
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

        segments = transcribe_audio(mic_path, speaker=my_name, skip_silence=True)
        segments += transcribe_audio(others_path, speaker="Others", skip_silence=True)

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
