"""Finds the parts of your meetings that answer a question (the "R" in RAG).

RAG = Retrieval-Augmented Generation:
  1. Retrieval:  search the meetings for the passages that match the question
  2. Generation: give only those passages to the AI and ask it to answer from them
The AI can't read every meeting at once, so step 1 picks what it reads.

Two kinds of search, combined:
  - Keyword search (BM25): finds passages that use the question's words. Always works.
  - Meaning search (embeddings): an embedding model turns text into a list of numbers
    (a "vector"); passages that mean similar things get similar vectors, even with
    different words ("launch date" ~ "when do we go live"). Needs an embedding model in
    Ollama, e.g. `ollama pull qwen3-embedding:0.6b`. Without one, keyword search alone.

Vectors are slow to make, so they're kept in search_index.db, a separate file from
meetings.db. This file only READS meetings.db, never writes to it. search_index.db can be
deleted at any time: it's rebuilt automatically.
"""

import hashlib
import math
import os
import re
import sqlite3
import threading
from collections import Counter

import numpy as np
import ollama

import db

INDEX_PATH = os.path.join(os.path.dirname(__file__), "search_index.db")

PASSAGE_CHARS = 1200  # roughly 1-2 minutes of talk per passage
OVERLAP_SEGMENTS = 2  # repeat the last lines of a passage at the start of the next one,
                      # so an answer that falls on the boundary isn't cut in half

# Embedding models we know, best first, with the text each expects before a question.
EMBEDDING_MODELS = {
    "qwen3-embedding": "Instruct: Given a question, find meeting transcript passages that answer it\nQuery: ",
    "embeddinggemma": "task: search result | query: ",
    "nomic-embed-text": "search_query: ",
    "mxbai-embed-large": "Represent this sentence for searching relevant passages: ",
    "bge-m3": "",
}
DOCUMENT_PREFIX = {"nomic-embed-text": "search_document: ", "embeddinggemma": "title: none | text: "}

_lock = threading.Lock()  # one indexing job at a time


# ---------- Cutting meetings into passages ----------

def format_time(seconds):
    """754.2 -> "12:34" """
    seconds = int(seconds)
    return f"{seconds // 60}:{seconds % 60:02d}"


def segment_line(segment):
    speaker = segment.get("speaker")
    return f"{speaker}: {segment['text']}" if speaker else segment["text"]


def meeting_passages(meeting):
    """Cut a meeting into overlapping passages of a few lines each.
    Each passage: {meeting_id, title, date, kind, start (seconds), first + count (which lines), text}."""
    passages = []
    base = {"meeting_id": meeting["id"], "title": meeting["title"], "date": meeting["created_at"]}

    segments = meeting["segments"]
    i = 0
    while i < len(segments):
        lines, size, j = [], 0, i
        while j < len(segments) and (size < PASSAGE_CHARS or not lines):
            line = segment_line(segments[j])
            lines.append(line)
            size += len(line)
            j += 1
        passages.append({**base, "kind": "transcript", "start": segments[i]["start"],
                         "first": i, "count": j - i, "text": "\n".join(lines)})
        if j >= len(segments):
            break
        i = max(i + 1, j - OVERLAP_SEGMENTS)

    # The summary is searchable too: good for "what did we decide about X?"
    summary = db.get_latest_summary(meeting["id"])
    if summary:
        for k in range(0, len(summary["content"]), PASSAGE_CHARS * 2):
            passages.append({**base, "kind": "summary", "start": None,
                             "text": summary["content"][k:k + PASSAGE_CHARS * 2]})
    return passages


# ---------- Keyword search (BM25) ----------

STOPWORDS = set("""a an and are as at be but by did do does for from had has have he her his how i if in
into is it its me my of on or our she so that the their them they this to up us was we were what when
where which who why will with would you your about there then than just like um uh yeah okay ok
""".split())


def words(text):
    # \u0900-\u097F is Devanagari, so Hindi words in a Hinglish transcript count as words
    return [w for w in re.findall(r"[\w\u0900-\u097F]+", text.lower()) if w not in STOPWORDS]


def keyword_scores(question, passages):
    """BM25: a passage scores higher for each question word it contains, more for rare words
    (a word in every passage tells you nothing), with diminishing returns for repeats."""
    docs = [words(p["text"]) for p in passages]
    if not docs:
        return []
    avg_len = sum(len(d) for d in docs) / len(docs) or 1
    containing = Counter(w for d in docs for w in set(d))
    k1, b = 1.5, 0.75
    scores = []
    for d in docs:
        counts = Counter(d)
        score = 0.0
        for w in set(words(question)):
            if w not in counts:
                continue
            idf = math.log(1 + (len(docs) - containing[w] + 0.5) / (containing[w] + 0.5))
            tf = counts[w]
            score += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len(d) / avg_len))
        scores.append(score)
    return scores


# ---------- Meaning search (embeddings) ----------

def embedding_model():
    """The installed Ollama embedding model to use, or None."""
    try:
        installed = [m.model for m in ollama.list().models]
    except ConnectionError:
        return None
    for family in EMBEDDING_MODELS:
        for name in installed:
            if name.split(":")[0] == family:
                return name
    return None


def _family(model):
    return model.split(":")[0]


def _index():
    conn = sqlite3.connect(INDEX_PATH)
    conn.execute("""CREATE TABLE IF NOT EXISTS vectors (
        model TEXT NOT NULL, text_hash TEXT NOT NULL, vector BLOB NOT NULL,
        PRIMARY KEY (model, text_hash))""")
    return conn


def _hash(text):
    return hashlib.sha256(text.encode()).hexdigest()


def _embed(model, texts):
    vectors = []
    for k in range(0, len(texts), 32):  # 32 at a time
        vectors.extend(ollama.embed(model=model, input=texts[k:k + 32]).embeddings)
    vectors = np.array(vectors, dtype=np.float32)
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)  # length 1, for cosine


def passage_vectors(model, passages):
    """A vector per passage. Reuses saved ones; only new or changed passages are embedded."""
    prefix = DOCUMENT_PREFIX.get(_family(model), "")
    hashes = [_hash(prefix + p["text"]) for p in passages]
    with _lock:
        conn = _index()
        saved = {}
        for k in range(0, len(hashes), 500):
            chunk = hashes[k:k + 500]
            rows = conn.execute(
                f"SELECT text_hash, vector FROM vectors WHERE model = ? AND text_hash IN ({','.join('?' * len(chunk))})",
                [model, *chunk],
            ).fetchall()
            saved.update({h: np.frombuffer(v, dtype=np.float32) for h, v in rows})
        missing = [i for i, h in enumerate(hashes) if h not in saved]
        if missing:
            new = _embed(model, [prefix + passages[i]["text"] for i in missing])
            for i, vector in zip(missing, new):
                saved[hashes[i]] = vector
                conn.execute("INSERT OR REPLACE INTO vectors VALUES (?, ?, ?)", (model, hashes[i], vector.tobytes()))
            conn.commit()
        conn.close()
    return np.stack([saved[h] for h in hashes])


def meaning_scores(question, passages, model):
    query = _embed(model, [EMBEDDING_MODELS[_family(model)] + question])[0]
    return passage_vectors(model, passages) @ query  # cosine similarity per passage


# ---------- Putting it together ----------

def search(question, meeting_id=None, limit=8):
    """The passages that best match the question, from one meeting or from all of them.
    Returns (passages, how) where how is "keywords + meaning" or "keywords"."""
    ids = [meeting_id] if meeting_id else [m["id"] for m in db.list_meetings()]
    passages = []
    for i in ids:
        meeting = db.get_meeting(i)
        if meeting:
            passages.extend(meeting_passages(meeting))
    if not passages:
        return [], "keywords"

    # Combine the rankings with "reciprocal rank fusion": a passage gets 1/(60 + rank) from
    # each search. Ranks, not raw scores, because the two kinds of score aren't comparable.
    rankings = [keyword_scores(question, passages)]
    how = "keywords"
    model = embedding_model()
    if model:
        try:
            rankings.append(list(meaning_scores(question, passages, model)))
            how = "keywords + meaning"
        except Exception:  # e.g. the model was just removed: keyword search still works
            pass

    fused = [0.0] * len(passages)
    for number, scores in enumerate(rankings):
        order = sorted(range(len(passages)), key=lambda i: scores[i], reverse=True)
        for rank, i in enumerate(order):
            if number == 0 and scores[i] <= 0:
                break  # keyword search: a passage without any of the words isn't a match
            fused[i] += 1 / (60 + rank)

    best = sorted(range(len(passages)), key=lambda i: fused[i], reverse=True)
    return [passages[i] for i in best[:limit] if fused[i] > 0], how
