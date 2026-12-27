// Dropdown to choose which model writes summaries and MOMs.
// models = [{ id, label, provider: "local" | "anthropic" | "openai" }, ...] from GET /models
// Local models come first and are marked private; cloud ones send the transcript out.
const GROUPS = [
  { provider: "local", label: "On this Mac (private, free)" },
  { provider: "anthropic", label: "Claude (cloud, sends the transcript)" },
  { provider: "openai", label: "OpenAI (cloud, sends the transcript)" },
];

function ModelPicker({ models, value, onChange }) {
  if (models.length === 0) {
    return (
      <p className="model-picker error-text">
        No AI models. Open Ollama, or add a Claude / OpenAI key in AI providers.
      </p>
    );
  }

  const chosen = models.find((m) => m.id === value);
  const isCloud = chosen && chosen.provider !== "local";

  return (
    <p className="model-picker">
      <label title="Writes summaries and MOMs. Bigger models write better minutes but take longer.">
        <span className={isCloud ? "cloud-badge" : "muted"}>{isCloud ? "☁ cloud" : "model"}</span>{" "}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {GROUPS.map((group) => {
            const inGroup = models.filter((m) => m.provider === group.provider);
            if (inGroup.length === 0) return null;
            return (
              <optgroup key={group.provider} label={group.label}>
                {inGroup.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </label>
    </p>
  );
}

export default ModelPicker;
