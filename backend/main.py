
import os
import tempfile
import mlx_whisper
from fastapi import FastAPI, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import db
import llm

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

db.init_db() # Create table in db

WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo"

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/transcribe")
def transcribe(file: UploadFile):
    # Save uploaded audio to a temporary file on disk
    extension = os.path.splitext(file.filename)[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=extension) as temp:
        temp.write(file.file.read())
        audio_path = temp.name

    # Run Whisper on it and then delete the temp file
    try: 
        result = mlx_whisper.transcribe(audio_path, path_or_hf_repo=WHISPER_MODEL)
    finally:
        os.remove(audio_path)

    # Send back the full text and each timestamped piece
    segments = []
    for s in result["segments"]:
        segments.append(
            {"start": s["start"],
             "end": s["end"],
             "text": s["text"]
            }
        )

    meeting_id = db.save_meeting(file.filename, result["text"], segments)

    return {
        "id": meeting_id,
        "title": file.filename,
        "text": result["text"],
        "segments": segments
    }

@app.get("/meetings/{meeting_id}")
def get_meeting(meeting_id: int):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    return {
        "id": meeting["id"],
        "title": meeting["title"],
        "text": meeting["transcript"],
        "segments": meeting["segments"],
        "summary": db.get_latest_summary(meeting_id),
    }

@app.get("/meetings")
def get_meetings():
    return db.list_meetings()

@app.post("/meetings/{meeting_id}/summary")
def create_summary(meeting_id: int):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")

    content = llm.generate_mom(meeting["transcript"])
    db.save_summary(meeting_id, llm.LOCAL_MODEL, content)
    return db.get_latest_summary(meeting_id)
