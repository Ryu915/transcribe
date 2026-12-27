"""
Remembers how far along each transcription is, so the frontend can ask while it waits.

The browser makes up a random job id and sends it with the upload. While /transcribe is
busy, the browser asks GET /progress/{job_id} every second. Kept in memory only:
progress is useless once the transcription is done, so it doesn't go in the database.
"""
import threading
import time

_jobs = {}
_lock = threading.Lock()  # the transcription and the progress requests run on different threads


def update(job_id, stage, fraction):
    if not job_id:
        return
    with _lock:
        job = _jobs.setdefault(job_id, {"started": time.time()})
        job["stage"] = stage
        job["fraction"] = round(fraction, 3)


def get(job_id):
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return None
        return {
            "stage": job["stage"],
            "fraction": job["fraction"],
            "elapsed": round(time.time() - job["started"], 1),
        }


def finish(job_id):
    with _lock:
        _jobs.pop(job_id, None)
