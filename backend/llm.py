import ollama

LOCAL_MODEL = "qwen3:8b"

SYSTEM_PROMPT = """You are an assistant that writes Minutes of Meeting (MOM).
You will be given a meeting transcript. Write the MOM in Markdown using exactly these sections:

## Summary
2-4 sentences on what the meeting was about and its outcome.

## Key Discussion Points
Bullet points of the main topics discussed.

## Decisions
Bullet points of decisions that were made.

## Action Items
A table with columns: Owner | Task | Due Date

## Next Steps
Anything planned for after the meeting.

Rules:
- Only use information from the transcript. Never invent names, dates or facts.
- If a section has nothing, write "None mentioned."
- If an owner or due date is not stated, write "Not specified"."""


def generate_mom(transcript):
    response = ollama.chat(
        model=LOCAL_MODEL,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": transcript},
        ],
        think=False,                    # skip Qwen's "thinking out loud"
        options={"num_ctx": 32768},     # context window: room for ~1-2 hour meetings
    )
    return response.message.content
