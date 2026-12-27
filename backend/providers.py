"""
Cloud AI providers: Claude (Anthropic) and OpenAI.

- API keys live in the macOS Keychain (via the "keyring" library), never in a file or the
  database. An ANTHROPIC_API_KEY / OPENAI_API_KEY environment variable also works.
- Cloud model ids look like "anthropic/claude-opus-5-6" or "openai/<model>", so the rest
  of the app can tell them apart from local Ollama models like "qwen3:14b".
- Using a cloud model sends the meeting's transcript to that company. Local models don't.
"""
import os
import time

import anthropic
import keyring
import openai

KEYCHAIN_SERVICE = "meeting-transcriber"

PROVIDERS = {
    "anthropic": {
        "name": "Claude (Anthropic)",
        "env": "ANTHROPIC_API_KEY",
        "keys_url": "https://platform.claude.com/",
    },
    "openai": {
        "name": "OpenAI",
        "env": "OPENAI_API_KEY",
        "keys_url": "https://platform.openai.com/api-keys",
    },
}

# Current Claude models, from Anthropic's models overview (checked December 2026).
CLAUDE_MODELS = [
    ("claude-opus-5-6", "Claude Opus 5.6"),      # best quality
    ("claude-sonnet-5-6", "Claude Sonnet 5.6"),  # faster, half the price
    ("claude-haiku-5-5", "Claude Haiku 5.5"),    # fastest, cheapest
]

# Room for Claude's thinking plus the answer. Thinking counts toward this limit.
CLAUDE_MAX_TOKENS = 16000


class ProviderError(Exception):
    """A problem with a cloud provider, worded so it can be shown to you as it is."""


# ---------- API keys ----------

def get_key(provider):
    return keyring.get_password(KEYCHAIN_SERVICE, provider) or os.environ.get(
        PROVIDERS[provider]["env"]
    )


def status(provider):
    """Whether a key is set, and where from. Only the last 4 characters are ever shown."""
    from_keychain = keyring.get_password(KEYCHAIN_SERVICE, provider)
    key = get_key(provider)
    return {
        "id": provider,
        "name": PROVIDERS[provider]["name"],
        "keys_url": PROVIDERS[provider]["keys_url"],
        "configured": bool(key),
        "source": "keychain" if from_keychain else ("environment" if key else None),
        "hint": f"…{key[-4:]}" if key else None,
    }


def save_key(provider, key):
    """Check the key with the provider first, then keep it in the Keychain."""
    _check_key(provider, key)
    keyring.set_password(KEYCHAIN_SERVICE, provider, key)
    _openai_models_cache.clear()


def remove_key(provider):
    try:
        keyring.delete_password(KEYCHAIN_SERVICE, provider)
    except keyring.errors.PasswordDeleteError:
        pass  # wasn't there
    _openai_models_cache.clear()


def _check_key(provider, key):
    """Listing models is free and needs a valid key, so it's a safe test."""
    try:
        if provider == "anthropic":
            anthropic.Anthropic(api_key=key, max_retries=1).models.list(limit=1)
        else:
            openai.OpenAI(api_key=key, max_retries=1).models.list()
    except Exception as error:
        raise _friendly(provider, error) from error


# ---------- Which cloud models can be picked ----------

_openai_models_cache = {}  # {"at": time, "models": [...]}


def _openai_model_ids(key):
    """
    OpenAI changes its lineup often, so we ask it which models your account can use
    instead of hard-coding names. We keep text models ("gpt-...") and leave out the
    special ones (voice, images, search...). Remembered for 10 minutes.
    """
    cached = _openai_models_cache.get("models")
    if cached is not None and time.time() - _openai_models_cache["at"] < 600:
        return cached
    skip = ("audio", "realtime", "tts", "transcribe", "image", "search", "embedding",
            "live", "moderation", "instruct", "codex", "computer")
    models = openai.OpenAI(api_key=key, max_retries=1).models.list()
    ids = [
        m for m in sorted(models, key=lambda m: m.created, reverse=True)
        if m.id.startswith("gpt-") and not any(word in m.id for word in skip)
    ]
    result = [m.id for m in ids[:8]]  # the 8 newest
    _openai_models_cache.update(at=time.time(), models=result)
    return result


def cloud_models():
    """Models from every provider that has a key."""
    models = []
    if get_key("anthropic"):
        for model_id, label in CLAUDE_MODELS:
            models.append({"id": f"anthropic/{model_id}", "label": label, "provider": "anthropic"})
    key = get_key("openai")
    if key:
        try:
            for model_id in _openai_model_ids(key):
                models.append({"id": f"openai/{model_id}", "label": model_id, "provider": "openai"})
        except Exception:
            pass  # offline or key revoked: OpenAI models just don't show up for now
    return models


def is_cloud(model):
    return model.startswith(("anthropic/", "openai/"))


# ---------- Sending a request ----------

def chat(model, system_prompt, user_message):
    """Send instructions + text to a cloud model and return its answer."""
    provider, model_name = model.split("/", 1)
    key = get_key(provider)
    if not key:
        raise ProviderError(f"Add your {PROVIDERS[provider]['name']} API key in AI providers first.")
    try:
        if provider == "anthropic":
            return _chat_claude(key, model_name, system_prompt, user_message)
        return _chat_openai(key, model_name, system_prompt, user_message)
    except ProviderError:
        raise
    except Exception as error:
        raise _friendly(provider, error) from error


def _chat_claude(key, model_name, system_prompt, user_message):
    client = anthropic.Anthropic(api_key=key, max_retries=2)
    # Streaming: recommended for long requests, and it avoids time-outs on long meetings
    with client.messages.stream(
        model=model_name,
        max_tokens=CLAUDE_MAX_TOKENS,
        system=system_prompt,
        messages=[{"role": "user", "content": user_message}],
        output_config={"effort": "medium"},  # the recommended starting point for these models
    ) as stream:
        message = stream.get_final_message()

    if message.stop_reason == "max_tokens":
        raise ProviderError("Claude ran out of room before finishing. Try again, or use a shorter format.")
    # The answer can include thinking blocks; we only want the text
    text = "".join(block.text for block in message.content if block.type == "text").strip()
    if not text:
        raise ProviderError("Claude didn't return any text. Try again.")
    return text


def _chat_openai(key, model_name, system_prompt, user_message):
    client = openai.OpenAI(api_key=key, max_retries=2)
    response = client.responses.create(
        model=model_name,
        instructions=system_prompt,
        input=user_message,
    )
    text = (response.output_text or "").strip()
    if not text:
        raise ProviderError("OpenAI didn't return any text. Try again.")
    return text


def _friendly(provider, error):
    """Turn a library error into a message you can act on."""
    name = PROVIDERS[provider]["name"]
    library = anthropic if provider == "anthropic" else openai
    if isinstance(error, library.AuthenticationError):
        return ProviderError(f"{name} rejected the API key. Check you copied all of it, or add a new one.")
    if isinstance(error, library.PermissionDeniedError):
        return ProviderError(f"Your {name} account doesn't have access to this model.")
    if isinstance(error, library.NotFoundError):
        return ProviderError(f"{name} doesn't recognise this model. Pick another one.")
    if isinstance(error, library.RateLimitError):
        return ProviderError(f"{name} says you've hit a rate or spending limit. Wait a minute or check your billing.")
    if isinstance(error, library.APIConnectionError):
        return ProviderError(f"Can't reach {name}. Are you online?")
    if isinstance(error, library.APIStatusError):
        # e.g. "Your credit balance is too low": the provider's own message is clearest
        detail = getattr(error, "message", None) or str(error)
        return ProviderError(f"{name} error: {detail}")
    return ProviderError(f"{name} error: {error}")
