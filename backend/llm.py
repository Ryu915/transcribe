from functools import lru_cache

import ollama

import providers

# The default is the first of these that's installed. Bigger is better at following a
# MOM format and at working out who owns which task, and slower.
PREFERRED_MODELS = ["qwen3:14b", "qwen3:8b"]

# Fixed format: a quick read of what happened
SUMMARY_PROMPT = """You summarize meeting transcripts.
Write the summary in Markdown with exactly these sections:

## Overview
2-4 sentences on what the meeting was about and its outcome.

## Key Points
The most important points discussed, as short bullet points.

## Action Items
Bullet points in the form: **Owner** – task (due date).

Rules:
- Only use information from the transcript. Never invent names, dates or facts.
- Keep it short: someone should be able to read it in under a minute.
- If there are no action items, write "None mentioned."
- If an owner or due date is not stated, write "Not specified"."""

# The user's own MOM format gets inserted where {template} is
MOM_PROMPT = """You write Minutes of Meeting (MOM) in a format the user provides.

Here is an example MOM that shows the required format:

<format>
{template}
</format>

Write the MOM for the meeting transcript the user sends, following that format exactly:
- Use the same sections, headings, order, tables and style as the example.
- Every detail in the example (project name, date, venue, attendees, topics, owners, deadlines, next meeting) belongs to a DIFFERENT meeting. Never copy any of them. Replace each one with information from the transcript, or write "Not mentioned".
- For the meeting date, use the "Meeting date" given above the transcript.
- Write deadlines and dates exactly as they were said in the transcript (for example "Thursday" or "next Tuesday at 11"). Never convert them into calendar dates.
- Never invent names, dates or facts.
- Output only the MOM in Markdown, with no extra commentary."""


# Added to both prompts, so the AI understands the "Name:" / "Others:" labels
SPEAKER_NOTE = """

About speaker labels: lines in the transcript may start with a label.
- "Others:" means the other participants. It can be several different people, not one person.
  Work out who said what from names used in the conversation. If it's unclear who will do a task, write "Not specified" rather than guessing.
- Any other label (for example "Ishaan:") is the name of the person who recorded the meeting.
- Refer to people by name. Don't use "he" or "she": you can't know anyone's pronouns from a name."""


# ---------- Which models can we use? ----------

@lru_cache
def _capabilities(model):
    """What a model can do, e.g. ["completion", "tools", "thinking"]. Asked once per model."""
    return ollama.show(model).capabilities or []


def local_models():
    """The Ollama models installed on this Mac that can write text. [] if Ollama isn't running."""
    try:
        installed = ollama.list().models
    except ConnectionError:
        return []
    models = []
    for m in installed:
        if "completion" not in _capabilities(m.model):
            continue  # e.g. embedding models, which can't write text
        size = m.details.parameter_size if m.details else None  # e.g. "14.8B"
        models.append({
            "id": m.model,
            "label": f"{m.model} ({size})" if size else m.model,
            "provider": "local",
        })
    return models


def list_models():
    """Every model you can pick: local ones first, then cloud ones that have an API key."""
    return local_models() + providers.cloud_models()


def default_model(models):
    """Prefer a local model (private and free). Only use the cloud if nothing is installed."""
    ids = [m["id"] for m in models]
    for model in PREFERRED_MODELS:
        if model in ids:
            return model
    local = [m["id"] for m in models if m["provider"] == "local"]
    if local:
        return local[0]
    return ids[0] if ids else None


# ---------- Talking to the model ----------

def _chat(model, system_prompt, transcript, about_speakers=True):
    """Send instructions + transcript to the chosen model and return its answer."""
    system_prompt = system_prompt + (SPEAKER_NOTE if about_speakers else "")
    if providers.is_cloud(model):
        return providers.chat(model, system_prompt, transcript)

    extra = {}
    if "thinking" in _capabilities(model):
        extra["think"] = False  # skip Qwen's "thinking out loud" (other models reject this option)

    response = ollama.chat(
        model=model,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": transcript},
        ],
        # Context window: room for ~1-2 hour meetings. Keep it the same for every call:
        # a different size makes Ollama reload the model, which takes seconds.
        options={"num_ctx": 32768},
        **extra,
    )
    return response.message.content


TITLE_PROMPT = """You name meetings. The user sends a meeting summary.
Reply with a short title, 3 to 8 words, naming the main topics of the meeting.
Examples: "Website redesign: budget and launch date", "Q3 hiring plan review".
Rules: no date, no quotes, no full stop at the end, no other text."""


def generate_title(model, summary):
    """A short meeting title, made from the summary (shorter and cleaner than the transcript)."""
    answer = _chat(model, TITLE_PROMPT, summary, about_speakers=False)
    return clean_title(answer)


def clean_title(answer):
    """Models sometimes add 'Title:', quotes, ** or a full stop. Strip them off."""
    lines = [line.strip() for line in answer.strip().splitlines() if line.strip()]
    if not lines:
        return ""
    title = lines[0]
    if title.lower().startswith("title:"):
        title = title[len("title:"):]
    # Strip again until nothing changes, for answers like "Pricing review".
    previous = None
    while title != previous:
        previous = title
        title = title.strip().strip("*#\"'“”").rstrip(".")
    return title[:80]


def generate_summary(model, transcript):
    return _chat(model, SUMMARY_PROMPT, transcript)


def generate_mom(model, transcript, template, meeting_date):
    message = f"Meeting date: {meeting_date}\n\nTranscript:\n{transcript}"
    return _chat(model, MOM_PROMPT.format(template=template), message)
