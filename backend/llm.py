from datetime import datetime, timezone
from functools import lru_cache

import ollama

import db
import providers
import search

# The default is the first of these that's installed. Bigger is better at following a
# MOM format and at working out who owns which task, and slower.
PREFERRED_MODELS = ["qwen3:14b", "qwen3:8b"]

# Fixed format, and complete: someone who missed the meeting should learn everything from it.
# No length limit: a long meeting gets a long summary.
SUMMARY_PROMPT = """You write complete summaries of meeting transcripts, for someone who missed the meeting
and needs to know everything that was discussed.

Write the summary in Markdown with exactly these sections:

## Overview
A few sentences: what the meeting was about, who took part (if names are mentioned) and the outcome.

## Topics Discussed
One ### heading per topic, in the order the topics came up. Under each heading, bullet points
covering everything said about that topic: facts, numbers, prices, names, options considered,
opinions, concerns, disagreements, and what was agreed.

## Decisions
Every decision that was made, as bullet points.

## Action Items
Bullet points in the form: **Owner** – task (due date).

## Open Questions
Anything left unresolved, or to be followed up later.

Rules:
- Cover EVERY topic and point in the meeting, including ones that came up briefly. Never drop a
  point to keep the summary short: there is no length limit, and a long meeting needs a long summary.
- Keep details exact: names, numbers, amounts, dates and deadlines as they were said.
- Leave out only small talk and technical chatter (greetings, "can you hear me", screen sharing).
- Only use information from the transcript. Never invent names, dates or facts.
- If a section has nothing, write "None mentioned."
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


# ---------- Long meetings ----------
#
# A local model reads at most num_ctx (32768) tokens at once, and Ollama silently DROPS
# anything beyond that. That's roughly 2 hours of talk. So for a longer meeting we first
# take detailed notes of each part, then write the summary or MOM from all the notes.
# (Claude and OpenAI models read far more at once, so they always get the whole transcript.)

INPUT_TOKENS = 20000  # of the 32768: leaves room for the instructions and a long answer


def estimated_tokens(text):
    # About 4 English characters per token. Hindi letters take 3 bytes each and roughly a
    # token each, so counting bytes / 3 is a safe guess for both.
    return len(text.encode()) // 3


def fits(model, text):
    return providers.is_cloud(model) or estimated_tokens(text) <= INPUT_TOKENS


def split_text(text, max_tokens):
    """Cut text into parts that each fit, at line breaks (or between words for a huge line)."""
    parts, current = [], ""
    for line in text.splitlines():
        while estimated_tokens(line) > max_tokens:  # one speaker talking for ages
            cut = line.rfind(" ", 0, max_tokens * 3 // 2) if " " in line else max_tokens
            cut = cut if cut > 0 else max_tokens
            parts.append(line[:cut])
            line = line[cut:].strip()
        if current and estimated_tokens(current + "\n" + line) > max_tokens:
            parts.append(current)
            current = ""
        current = f"{current}\n{line}" if current else line
    if current:
        parts.append(current)
    return parts


NOTES_PROMPT = """You take detailed notes on one part of a long meeting transcript.
Write bullet-point notes on EVERYTHING discussed in this part, in the order it came up:
every topic, fact, number, price, name, date, opinion, concern, decision, task (who and by when)
and open question. Keep details exact. Don't shorten things away: these notes replace the transcript.
Only use information from the transcript. Output only the notes."""


def fit_transcript(model, transcript):
    """The transcript if the model can read it whole. Otherwise detailed notes of it, made
    part by part. Returns (text, what_it_is)."""
    if fits(model, transcript):
        return transcript, "Transcript"
    text = transcript
    while not fits(model, text):  # notes of a very long meeting may need condensing again
        parts = split_text(text, INPUT_TOKENS)
        notes = [
            _chat(model, NOTES_PROMPT, f"Part {i} of {len(parts)}:\n\n{part}")
            for i, part in enumerate(parts, start=1)
        ]
        text = "\n\n".join(f"### Part {i}\n{note}" for i, note in enumerate(notes, start=1))
    return text, ("Detailed notes of the transcript, made part by part in order "
                  "(the meeting was too long to read in one go)")


def generate_summary(model, transcript):
    text, what = fit_transcript(model, transcript)
    message = text if what == "Transcript" else f"{what}:\n\n{text}"
    return _chat(model, SUMMARY_PROMPT, message)


def generate_mom(model, transcript, template, meeting_date):
    text, what = fit_transcript(model, transcript)
    message = f"Meeting date: {meeting_date}\n\n{what}:\n{text}"
    return _chat(model, MOM_PROMPT.format(template=template), message)


# ---------- Ask questions about your meetings ----------

ASK_PROMPT = """You answer questions about the user's meetings, using only the meeting material provided.

Rules:
- Answer only from the material. If it doesn't contain the answer, say so plainly
  (for example "I couldn't find that in this meeting") and don't guess.
- Be specific: give names, numbers, dates and decisions exactly as they were said.
- After each fact, say where it came from in square brackets, copying the label of the line it
  came from, for example [12:34] or [Website redesign, 12:34].
- Write in Markdown. Be as brief as the question allows, but complete: if asked for a list
  (for example all action items), include every item in the material.
- Reply in the language the question is asked in."""

ALL_SUMMARIES_TOKENS = 10000  # how much of the "all meetings" material can be summaries


def local_date(utc_text):
    """"2026-12-23 20:15:00" (UTC) -> "24 Dec 2026" on this Mac's clock"""
    utc_time = datetime.fromisoformat(utc_text).replace(tzinfo=timezone.utc)
    return utc_time.astimezone().strftime("%d %b %Y")


def _timed_lines(segments, label=""):
    """"[12:34] Ishaan: Let's move the launch" - the time is what answers cite."""
    prefix = f"{label}, " if label else ""
    return "\n".join(
        f"[{prefix}{search.format_time(s['start'])}] {search.segment_line(s)}" for s in segments
    )


def _sources(passages):
    return [
        {"meeting_id": p["meeting_id"], "title": p["title"], "start": p["start"], "kind": p["kind"]}
        for p in passages
    ]


def answer_question(model, question, meeting_id=None, history=()):
    """Answer a question from one meeting (meeting_id) or from all of them.
    history: earlier [{"question", "answer"}] of this conversation, for follow-up questions.
    Returns {"answer", "sources", "how"}."""
    # Follow-ups like "who owns that?" only make sense with the previous question
    search_for = " ".join([*(h["question"] for h in history[-1:]), question])

    if meeting_id:
        meeting = db.get_meeting(meeting_id)
        whole = _timed_lines(meeting["segments"])
        if fits(model, whole):
            # A whole meeting usually fits: better than searching, nothing can be missed
            material, sources, how = f"The meeting transcript:\n{whole}", [], "Read the whole meeting"
        else:
            passages, method = search.search(search_for, meeting_id, limit=10)
            material = "Passages from the meeting transcript that match the question:\n\n" + "\n\n---\n\n".join(
                _passage_text(p, with_title=False) for p in passages
            )
            sources, how = _sources(passages), f"Searched the meeting ({method})"
    else:
        meetings = db.list_meetings()
        overview = "\n".join(f"- {m['title']} ({local_date(m['created_at'])})" for m in meetings)
        # Every meeting's summary (newest first, as many as fit): the big picture...
        summaries, used = [], 0
        for m in meetings:
            summary = db.get_latest_summary(m["id"])
            if not summary:
                continue
            used += estimated_tokens(summary["content"])
            if used > ALL_SUMMARIES_TOKENS:
                break
            summaries.append(f"### Summary of \"{m['title']}\" ({local_date(m['created_at'])})\n{summary['content']}")
        # ...plus the transcript passages that best match the question: the details
        passages, method = search.search(search_for, limit=10)
        passages = [p for p in passages if p["kind"] == "transcript"][:8]
        material = (
            f"All meetings, newest first:\n{overview}\n\n"
            + ("Meeting summaries (cite these as [meeting title]):\n\n" + "\n\n".join(summaries) + "\n\n" if summaries else "")
            + "Transcript passages that match the question:\n\n"
            + ("\n\n---\n\n".join(_passage_text(p, with_title=True) for p in passages) or "(none found)")
        )
        sources, how = _sources(passages), f"Searched {len(meetings)} meetings ({method})"

    earlier = "".join(
        f"Earlier question: {h['question']}\nYour answer: {h['answer'][:1500]}\n\n" for h in history[-4:]
    )
    message = f"{material}\n\n{earlier}Question: {question}"
    return {"answer": _chat(model, ASK_PROMPT, message), "sources": sources, "how": how}


def _passage_text(passage, with_title):
    label = passage["title"] if with_title else ""
    date = local_date(passage["date"])
    if passage["kind"] == "summary":
        return f"From the summary of \"{passage['title']}\" ({date}):\n{passage['text']}"
    meeting = db.get_meeting(passage["meeting_id"])
    segments = meeting["segments"][passage["first"]: passage["first"] + passage["count"]]
    heading = f"From \"{passage['title']}\" ({date}):\n" if with_title else ""
    return heading + _timed_lines(segments, label)
