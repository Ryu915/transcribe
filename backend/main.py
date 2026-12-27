import os
import tempfile
from datetime import datetime, timezone

from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import db
import llm
import transcriber

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

db.init_db() # Create table in db

@app.get("/health")
def health():
    return {"status": "ok"}


def meeting_response(meeting_id):
    """The full meeting, in the shape the frontend expects."""
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    return {
        "id": meeting["id"],
        "title": meeting["title"],
        "created_at": meeting["created_at"],
        "text": meeting["transcript"],
        "segments": meeting["segments"],
        "summary": db.get_latest_summary(meeting_id),
        "mom": db.get_latest_mom(meeting_id),
    }


@app.post("/transcribe")
def transcribe(
    file: UploadFile,
    two_channel: bool = Form(False),   # True for app recordings: left = your mic, right = meeting
    my_name: str = Form("You"),        # label for your side of the conversation
):
    # Save uploaded audio to a temporary file on disk
    extension = os.path.splitext(file.filename)[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=extension) as temp:
        temp.write(file.file.read())
        audio_path = temp.name

    # Run Whisper on it and then delete the temp file
    try:
        segments = None
        if two_channel:
            segments = transcriber.transcribe_two_channels(audio_path, my_name.strip() or "You")
        if segments is None:  # an upload, a mic-only recording, or not actually stereo
            segments = transcriber.transcribe_audio(audio_path)
    finally:
        os.remove(audio_path)

    text = transcriber.segments_to_text(segments)
    meeting_id = db.save_meeting(file.filename, text, segments)
    return meeting_response(meeting_id)


@app.get("/meetings/{meeting_id}")
def get_meeting(meeting_id: int):
    return meeting_response(meeting_id)

@app.get("/meetings")
def get_meetings():
    return db.list_meetings()


class RenameRequest(BaseModel):
    title: str


@app.patch("/meetings/{meeting_id}")
def rename_meeting(meeting_id: int, request: RenameRequest):
    title = request.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="The meeting name can't be empty")
    if not db.rename_meeting(meeting_id, title):
        raise HTTPException(status_code=404, detail="Meeting not found")
    return meeting_response(meeting_id)


@app.delete("/meetings/{meeting_id}")
def delete_meeting(meeting_id: int):
    if not db.delete_meeting(meeting_id):
        raise HTTPException(status_code=404, detail="Meeting not found")
    return {"deleted": True}


# ---------- Summary: fixed format, generated right after transcribing ----------

def ensure_meeting_still_exists(meeting_id):
    """The AI takes a while. If the meeting was deleted meanwhile, don't save the result."""
    if db.get_meeting(meeting_id) is None:
        raise HTTPException(status_code=404, detail="The meeting was deleted")


@app.post("/meetings/{meeting_id}/summary")
def create_summary(meeting_id: int):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")

    content = llm.generate_summary(meeting["transcript"])
    ensure_meeting_still_exists(meeting_id)
    db.save_summary(meeting_id, llm.LOCAL_MODEL, content)
    return db.get_latest_summary(meeting_id)


# ---------- MOM: follows a format you saved ----------

def local_date(utc_text):
    """SQLite stores UTC ("2026-12-23 20:15:00"). Convert to this Mac's local date: "24 Dec 2026"."""
    utc_time = datetime.fromisoformat(utc_text).replace(tzinfo=timezone.utc)
    return utc_time.astimezone().strftime("%d %b %Y")


class MomRequest(BaseModel):
    template_id: int


@app.post("/meetings/{meeting_id}/mom")
def create_mom(meeting_id: int, request: MomRequest):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    template = db.get_template(request.template_id)
    if template is None:
        raise HTTPException(status_code=404, detail="MOM format not found")

    meeting_date = local_date(meeting["created_at"])
    content = llm.generate_mom(meeting["transcript"], template["content"], meeting_date)
    ensure_meeting_still_exists(meeting_id)
    db.save_mom(meeting_id, template["id"], llm.LOCAL_MODEL, content)
    return db.get_latest_mom(meeting_id)


# ---------- MOM formats: save, list and delete ----------

class TemplateIn(BaseModel):
    name: str
    content: str


@app.get("/templates")
def get_templates():
    return db.list_templates()


@app.post("/templates")
def create_template(template: TemplateIn):
    name = template.name.strip()
    content = template.content.strip()
    if not name or not content:
        raise HTTPException(status_code=400, detail="Name and format can't be empty")
    template_id = db.save_template(name, content)
    return db.get_template(template_id)


@app.delete("/templates/{template_id}")
def remove_template(template_id: int):
    if not db.delete_template(template_id):
        raise HTTPException(status_code=404, detail="MOM format not found")
    return {"deleted": True}
