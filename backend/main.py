import os
import tempfile
from datetime import datetime, timezone

from fastapi import FastAPI, Form, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import db
import exporter
import llm
import progress
import transcriber

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

db.init_db() # Create table in db


# The ollama library raises ConnectionError when the Ollama app isn't running.
# Turn that into a message the frontend can show, instead of a bare "500".
@app.exception_handler(ConnectionError)
def ollama_not_running(request, exc):
    return JSONResponse(
        status_code=503,
        content={"detail": "Can't reach Ollama. Open the Ollama app and try again."},
    )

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
    job_id: str = Form(""),            # made up by the browser, to ask GET /progress/{job_id}
):
    report = lambda stage, fraction: progress.update(job_id, stage, fraction)
    report("Saving the upload", 0)

    # Save uploaded audio to a temporary file on disk
    extension = os.path.splitext(file.filename)[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=extension) as temp:
        temp.write(file.file.read())
        audio_path = temp.name

    # Run Whisper on it and then delete the temp file
    try:
        segments = None
        if two_channel:
            segments = transcriber.transcribe_two_channels(
                audio_path, my_name.strip() or "You", report
            )
        if segments is None:  # an upload, a mic-only recording, or not actually stereo
            segments = transcriber.transcribe_one_channel(audio_path, report)
    finally:
        os.remove(audio_path)
        progress.finish(job_id)

    text = transcriber.segments_to_text(segments)
    meeting_id = db.save_meeting(file.filename, text, segments)
    return meeting_response(meeting_id)


@app.get("/progress/{job_id}")
def get_progress(job_id: str):
    job = progress.get(job_id)
    if job is None:
        # Not started yet (still uploading) or already finished
        return {"stage": None, "fraction": 0, "elapsed": 0}
    return job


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


# ---------- AI models ----------

@app.get("/models")
def get_models():
    models = llm.list_models()
    return {"models": models, "default": llm.default_model([m["id"] for m in models])}


def pick_model(requested):
    """Use the model the user chose, after checking it's installed. None = the default."""
    installed = [m["id"] for m in llm.list_models()]
    if not installed:
        raise HTTPException(
            status_code=400, detail="No AI models installed. In a terminal: ollama pull qwen3:8b"
        )
    if requested is None:
        return llm.default_model(installed)
    if requested not in installed:
        raise HTTPException(
            status_code=400,
            detail=f"{requested} isn't installed. In a terminal: ollama pull {requested}",
        )
    return requested


# ---------- Summary: fixed format, generated right after transcribing ----------

class SummaryRequest(BaseModel):
    model: str | None = None

def ensure_has_speech(meeting):
    """An empty transcript would make the AI write nonsense ("Please provide the transcript")."""
    if not meeting["transcript"].strip():
        raise HTTPException(
            status_code=400,
            detail="No speech was found in this meeting, so there's nothing to write up. Was the microphone muted?",
        )


def ensure_meeting_still_exists(meeting_id):
    """The AI takes a while. If the meeting was deleted meanwhile, don't save the result."""
    if db.get_meeting(meeting_id) is None:
        raise HTTPException(status_code=404, detail="The meeting was deleted")


@app.post("/meetings/{meeting_id}/summary")
def create_summary(meeting_id: int, request: SummaryRequest | None = None):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    ensure_has_speech(meeting)
    model = pick_model(request.model if request else None)

    content = llm.generate_summary(model, meeting["transcript"])
    ensure_meeting_still_exists(meeting_id)
    db.save_summary(meeting_id, model, content)
    return db.get_latest_summary(meeting_id)


# ---------- Auto-name: the AI names the meeting from its summary ----------

class AutoTitleRequest(BaseModel):
    model: str | None = None
    force: bool = False  # True = also replace a name you typed yourself (the Auto-name button)


@app.post("/meetings/{meeting_id}/auto-title")
def auto_title(meeting_id: int, request: AutoTitleRequest):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    if meeting["title_edited"] and not request.force:
        return {"title": meeting["title"], "changed": False}  # you named it: leave it alone
    summary = db.get_latest_summary(meeting_id)
    if summary is None:
        raise HTTPException(status_code=400, detail="Generate a summary first: the name is made from it")

    title = llm.generate_title(pick_model(request.model), summary["content"])
    changed = bool(title) and db.set_auto_title(meeting_id, title, force=request.force)
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="The meeting was deleted")
    return {"title": meeting["title"], "changed": changed}


# ---------- MOM: follows a format you saved ----------

def local_date(utc_text):
    """SQLite stores UTC ("2026-12-23 20:15:00"). Convert to this Mac's local date: "24 Dec 2026"."""
    utc_time = datetime.fromisoformat(utc_text).replace(tzinfo=timezone.utc)
    return utc_time.astimezone().strftime("%d %b %Y")


class MomRequest(BaseModel):
    template_id: int
    model: str | None = None


@app.post("/meetings/{meeting_id}/mom")
def create_mom(meeting_id: int, request: MomRequest):
    meeting = db.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="Meeting not found")
    template = db.get_template(request.template_id)
    if template is None:
        raise HTTPException(status_code=404, detail="MOM format not found")
    ensure_has_speech(meeting)

    model = pick_model(request.model)

    meeting_date = local_date(meeting["created_at"])
    content = llm.generate_mom(model, meeting["transcript"], template["content"], meeting_date)
    ensure_meeting_still_exists(meeting_id)
    db.save_mom(meeting_id, template["id"], model, content)
    return db.get_latest_mom(meeting_id)


# ---------- Export the summary or MOM as a Word document ----------

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@app.get("/meetings/{meeting_id}/{kind}.docx")
def export_docx(meeting_id: int, kind: str):
    if kind == "summary":
        latest = db.get_latest_summary(meeting_id)
    elif kind == "mom":
        latest = db.get_latest_mom(meeting_id)
    else:
        raise HTTPException(status_code=404, detail="Can only export 'summary' or 'mom'")
    if latest is None:
        raise HTTPException(status_code=404, detail=f"This meeting has no {kind} yet")
    return Response(exporter.markdown_to_docx(latest["content"]), media_type=DOCX_TYPE)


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


@app.put("/templates/{template_id}")
def edit_template(template_id: int, template: TemplateIn):
    name = template.name.strip()
    content = template.content.strip()
    if not name or not content:
        raise HTTPException(status_code=400, detail="Name and format can't be empty")
    if not db.update_template(template_id, name, content):
        raise HTTPException(status_code=404, detail="MOM format not found")
    return db.get_template(template_id)


@app.delete("/templates/{template_id}")
def remove_template(template_id: int):
    if not db.delete_template(template_id):
        raise HTTPException(status_code=404, detail="MOM format not found")
    return {"deleted": True}
