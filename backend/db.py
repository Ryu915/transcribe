import json
import os
import sqlite3

DB_PATH = os.path.join(os.path.dirname(__file__), "meetings.db")

def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row # to read columns by name (row["title"])
    return conn

def init_db():
    """ Create meetings table if it doesn't exist yet."""
    conn = get_connection()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS meetings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            transcript TEXT NOT NULL,
            segments TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS summaries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meeting_id INTEGER NOT NULL REFERENCES meetings(id),
            model TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    conn.close()

def save_meeting(title, transcript, segments):
    """Save a new meeting and return its id."""
    conn = get_connection()
    cursor = conn.execute(
        "INSERT INTO meetings (title, transcript, segments) VALUES (?, ?, ?)",
        (title, transcript, json.dumps(segments)),
    )
    conn.commit()
    meeting_id = cursor.lastrowid
    conn.close()
    return meeting_id

def list_meetings():
    conn = get_connection()
    rows = conn.execute(
        "SELECT id, title, created_at FROM meetings ORDER BY id DESC"
    ).fetchall()
    conn.close()
    return [dict(row) for row in rows]

def get_meeting(meeting_id):
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM meetings WHERE id = ?", (meeting_id,)
    ).fetchone()
    conn.close()
    if row is None:
        return None
    meeting = dict(row)
    meeting["segments"] = json.loads(meeting["segments"])
    return meeting

def save_summary(meeting_id, model, content):
    conn = get_connection()
    conn.execute(
        "INSERT INTO summaries (meeting_id, model, content) VALUES (?, ?, ?)",
        (meeting_id, model, content),
    )
    conn.commit()
    conn.close()


def get_latest_summary(meeting_id):
    """Return the newest summary for a meeting, or None."""
    conn = get_connection()
    row = conn.execute(
        "SELECT model, content, created_at FROM summaries "
        "WHERE meeting_id = ? ORDER BY id DESC LIMIT 1",
        (meeting_id,),
    ).fetchone()
    conn.close()
    return dict(row) if row else None
