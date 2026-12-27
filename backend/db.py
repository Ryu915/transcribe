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
    # The MOM formats you paste in, saved for reuse
    conn.execute("""
        CREATE TABLE IF NOT EXISTS mom_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # Each generated MOM, linked to its meeting and the format it used
    conn.execute("""
        CREATE TABLE IF NOT EXISTS moms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meeting_id INTEGER NOT NULL REFERENCES meetings(id),
            template_id INTEGER REFERENCES mom_templates(id),
            model TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Added later: 1 once you rename a meeting yourself, so the AI stops renaming it.
    # "CREATE TABLE IF NOT EXISTS" doesn't change a table that already exists,
    # so for existing databases we add the column here.
    columns = [row["name"] for row in conn.execute("PRAGMA table_info(meetings)")]
    if "title_edited" not in columns:
        conn.execute("ALTER TABLE meetings ADD COLUMN title_edited INTEGER NOT NULL DEFAULT 0")

    # Added later: 1 on a summary / MOM version you edited yourself
    for table in ("summaries", "moms"):
        columns = [row["name"] for row in conn.execute(f"PRAGMA table_info({table})")]
        if "edited" not in columns:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN edited INTEGER NOT NULL DEFAULT 0")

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

def save_summary(meeting_id, model, content, edited=False):
    """Every save is a new row, so older versions (e.g. the AI's original) are kept."""
    conn = get_connection()
    conn.execute(
        "INSERT INTO summaries (meeting_id, model, content, edited) VALUES (?, ?, ?, ?)",
        (meeting_id, model, content, int(edited)),
    )
    conn.commit()
    conn.close()


def get_latest_summary(meeting_id):
    """Return the newest summary for a meeting, or None."""
    conn = get_connection()
    row = conn.execute(
        "SELECT model, content, created_at, edited FROM summaries "
        "WHERE meeting_id = ? ORDER BY id DESC LIMIT 1",
        (meeting_id,),
    ).fetchone()
    conn.close()
    return dict(row) if row else None


# ---------- MOM formats (templates) ----------

def save_template(name, content):
    conn = get_connection()
    cursor = conn.execute(
        "INSERT INTO mom_templates (name, content) VALUES (?, ?)",
        (name, content),
    )
    conn.commit()
    template_id = cursor.lastrowid
    conn.close()
    return template_id


def list_templates():
    conn = get_connection()
    rows = conn.execute(
        "SELECT id, name, content, created_at FROM mom_templates ORDER BY name"
    ).fetchall()
    conn.close()
    return [dict(row) for row in rows]


def get_template(template_id):
    conn = get_connection()
    row = conn.execute(
        "SELECT id, name, content, created_at FROM mom_templates WHERE id = ?",
        (template_id,),
    ).fetchone()
    conn.close()
    return dict(row) if row else None


def update_template(template_id, name, content):
    """Change a format's name and content. Returns True if it exists."""
    conn = get_connection()
    cursor = conn.execute(
        "UPDATE mom_templates SET name = ?, content = ? WHERE id = ?",
        (name, content, template_id),
    )
    conn.commit()
    conn.close()
    return cursor.rowcount > 0


def delete_template(template_id):
    """Delete a format. Returns True if it existed."""
    conn = get_connection()
    cursor = conn.execute("DELETE FROM mom_templates WHERE id = ?", (template_id,))
    conn.commit()
    conn.close()
    return cursor.rowcount > 0


# ---------- Generated MOMs ----------

def save_mom(meeting_id, template_id, model, content, edited=False):
    conn = get_connection()
    conn.execute(
        "INSERT INTO moms (meeting_id, template_id, model, content, edited) VALUES (?, ?, ?, ?, ?)",
        (meeting_id, template_id, model, content, int(edited)),
    )
    conn.commit()
    conn.close()


def get_latest_mom(meeting_id):
    """Return the newest MOM for a meeting (with its format's name), or None."""
    conn = get_connection()
    row = conn.execute(
        """
        SELECT moms.model, moms.content, moms.created_at, moms.edited, moms.template_id,
               mom_templates.name AS template_name
        FROM moms
        LEFT JOIN mom_templates ON mom_templates.id = moms.template_id
        WHERE moms.meeting_id = ?
        ORDER BY moms.id DESC
        LIMIT 1
        """,
        (meeting_id,),
    ).fetchone()
    conn.close()
    return dict(row) if row else None


# ---------- Rename and delete meetings ----------

def rename_meeting(meeting_id, title):
    """Change a meeting's title. Returns True if the meeting exists."""
    conn = get_connection()
    cursor = conn.execute(
        "UPDATE meetings SET title = ?, title_edited = 1 WHERE id = ?", (title, meeting_id)
    )
    conn.commit()
    conn.close()
    return cursor.rowcount > 0


def set_auto_title(meeting_id, title, force=False):
    """
    Save a title the AI suggested. Unless force is True, it only replaces a title you
    haven't changed yourself. The check is inside the UPDATE, so a rename you make while
    the AI is thinking still wins. Returns True if the title was changed.
    """
    conn = get_connection()
    sql = "UPDATE meetings SET title = ?, title_edited = 0 WHERE id = ?"
    if not force:
        sql += " AND title_edited = 0"
    cursor = conn.execute(sql, (title, meeting_id))
    conn.commit()
    conn.close()
    return cursor.rowcount > 0


def delete_meeting(meeting_id):
    """Delete a meeting and everything generated from it. Returns True if it existed."""
    conn = get_connection()
    # Delete the "children" first (summaries and MOMs point at the meeting), then the meeting
    conn.execute("DELETE FROM summaries WHERE meeting_id = ?", (meeting_id,))
    conn.execute("DELETE FROM moms WHERE meeting_id = ?", (meeting_id,))
    cursor = conn.execute("DELETE FROM meetings WHERE id = ?", (meeting_id,))
    conn.commit()  # all three deletes are saved together, or none are
    conn.close()
    return cursor.rowcount > 0
