
import os
import tempfile
import mlx_whisper
from fastapi import FastAPI, UploadFile
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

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

    return {
        "text": result["text"],
        "segments": segments
    }