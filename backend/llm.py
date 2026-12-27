import ollama

LOCAL_MODEL = "qwen3:8b"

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


def _chat(system_prompt, transcript):
    """Send instructions + transcript to the local model and return its answer."""
    response = ollama.chat(
        model=LOCAL_MODEL,
        messages=[
            {"role": "system", "content": system_prompt + SPEAKER_NOTE},
            {"role": "user", "content": transcript},
        ],
        think=False,                    # skip Qwen's "thinking out loud"
        options={"num_ctx": 32768},     # context window: room for ~1-2 hour meetings
    )
    return response.message.content


def generate_summary(transcript):
    return _chat(SUMMARY_PROMPT, transcript)


def generate_mom(transcript, template, meeting_date):
    message = f"Meeting date: {meeting_date}\n\nTranscript:\n{transcript}"
    return _chat(MOM_PROMPT.format(template=template), message)
