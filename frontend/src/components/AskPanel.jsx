import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { postJson } from "../api";
import { useToast } from "../toast";
import Panel from "./Panel";

// Ask questions about one meeting (meetingId) or all of them (meetingId = null).
// The backend finds the parts of the meetings that answer it, and the AI answers from them.
// The chat is kept in the browser (localStorage), not in the meetings database.
//   meetings:  [{ id, title }] to turn "[Title, 12:34]" in answers into links
//   getModel(): the AI model chosen at the top
//   onSeek(meetingId, seconds): open that meeting at that moment of the transcript
//                               (seconds = null: just open it)
function AskPanel({ title, meetingId, meetings, getModel, onSeek, collapseKey }) {
  const toast = useToast();
  const storageKey = `ask:${meetingId ?? "all"}`;
  const [chat, setChat] = useState(() => loadChat(storageKey));
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(null); // the question being answered right now

  async function ask(text) {
    const q = text.trim();
    if (!q || asking) return;
    setAsking(q);
    setQuestion("");
    try {
      const history = loadChat(storageKey).map(({ question, answer }) => ({ question, answer }));
      const result = await postJson("/ask", {
        question: q,
        meeting_id: meetingId,
        history,
        model: getModel(),
      });
      // Save straight to the browser, so the answer is kept even if you opened another
      // meeting while waiting
      const updated = [...loadChat(storageKey), { question: q, ...result }];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setChat(updated);
    } catch (err) {
      toast.error(err.message);
      setQuestion(q); // give the question back, to try again
    } finally {
      setAsking(null);
    }
  }

  function clearChat() {
    localStorage.removeItem(storageKey);
    setChat([]);
  }

  // Enter asks, Shift+Enter makes a new line
  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      ask(question);
    }
  }

  const examples = meetingId
    ? ["What are all the action items?", "What was decided?", "What numbers or prices came up?"]
    : ["What is still pending across my meetings?", "Which meetings discussed pricing?", "What did we decide most recently?"];

  // Answers are Markdown; citations become links that jump to the transcript
  const markdownLinks = {
    a: ({ href, title, children }) => {
      const seek = /^#seek-(\d+)-(\d+|start)$/.exec(href ?? "");
      if (!seek) return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
      return (
        <a
          href={href}
          className="citation"
          title={`${title ?? ""}\nClick to show it in the transcript`.trim()}
          onClick={(e) => {
            e.preventDefault();
            onSeek(Number(seek[1]), seek[2] === "start" ? null : Number(seek[2]));
          }}
        >
          {children}
        </a>
      );
    },
  };

  return (
    <Panel
      title={title}
      accent="#e2b714"
      collapseKey={collapseKey}
      actions={chat.length > 0 && <button onClick={clearChat} disabled={Boolean(asking)}>Clear chat</button>}
    >
      {chat.length === 0 && !asking && (
        <div className="ask-examples">
          <span className="muted">Try:</span>
          {examples.map((example) => (
            <button key={example} onClick={() => ask(example)}>{example}</button>
          ))}
        </div>
      )}

      <div className="ask-chat">
        {chat.map((item, i) => (
          <div key={i} className="ask-turn">
            <p className="ask-question">{item.question}</p>
            <div className="markdown ask-answer">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownLinks}>
                {linkCitations(item.answer, meetingId, meetings)}
              </ReactMarkdown>
            </div>
            <p className="muted"><small>{item.how}</small></p>
          </div>
        ))}
        {asking && (
          <div className="ask-turn">
            <p className="ask-question">{asking}</p>
            <p className="muted">{meetingId ? "Reading the meeting..." : "Searching your meetings..."}</p>
          </div>
        )}
      </div>

      <div className="ask-form">
        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={meetingId ? "Ask about this meeting..." : "Ask about any of your meetings..."}
          disabled={Boolean(asking)}
        />
        <button onClick={() => ask(question)} disabled={!question.trim() || Boolean(asking)}>
          Ask
        </button>
      </div>
      <p className="muted"><small>Enter to ask, Shift+Enter for a new line. Answers come only from your meetings.</small></p>
    </Panel>
  );
}

function loadChat(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? [];
  } catch {
    return [];
  }
}

// The AI cites like [12:34] (this meeting) or [Website redesign, 12:34] (another meeting).
// Turn each into a Markdown link "#seek-<meeting id>-<seconds>" that the link component handles.
// "[Website redesign]" (a summary, no time) becomes "#seek-<id>-start": open the meeting.
function linkCitations(markdown, meetingId, meetings) {
  // [...] not followed by "(", so real Markdown links are left alone
  return markdown.replace(/\[([^[\]]+)\](?!\()/g, (whole, inside) => {
    const time = /(\d{1,3}):(\d{2})/.exec(inside); // the first time in it
    const name = inside.replace(/\d{1,3}:\d{2}/g, "").replace(/[\s,;–-]+$/, "").trim().toLowerCase();
    let id = meetingId;
    let label = inside;
    if (name) {
      const meeting =
        meetings.find((m) => m.title.toLowerCase() === name) ??
        meetings.find((m) => m.title.toLowerCase().startsWith(name) || name.startsWith(m.title.toLowerCase()));
      if (meeting) {
        id = meeting.id;
        // "Candy market expansion: game, animated series..." -> "Candy market expansion · 15:09"
        label = [shortTitle(meeting.title), time?.[0]].filter(Boolean).join(" · ");
      } else if (!meetingId) {
        return whole; // can't tell which meeting: leave it as text
      }
    }
    if (!id) return whole;
    const seconds = time ? Number(time[1]) * 60 + Number(time[2]) : "start"; // no time: just open it
    return `[${label.replace(/[[\]]/g, "")}](#seek-${id}-${seconds} "${inside.replace(/"/g, "'")}")`;
  });
}

// The part before a ":" (or the first 28 characters), so citations stay short
function shortTitle(title) {
  const head = title.split(":")[0].trim();
  return head.length <= 28 ? head : `${head.slice(0, 27).trim()}…`;
}

export default AskPanel;
