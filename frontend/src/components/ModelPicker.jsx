// Dropdown to choose which installed Ollama model writes summaries and MOMs.
// models = [{ id: "qwen3:14b", parameters: "14.8B", size_gb: 9.3 }, ...] from GET /models
function ModelPicker({ models, value, onChange }) {
  if (models.length === 0) {
    return (
      <p className="model-picker error-text">
        no AI models found. Is Ollama open? To install one: ollama pull qwen3:8b
      </p>
    );
  }

  return (
    <p className="model-picker">
      <label title="Writes summaries and MOMs. Bigger models write better minutes but take longer.">
        <span className="muted">model</span>{" "}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
              {m.parameters ? ` (${m.parameters})` : ""}
            </option>
          ))}
        </select>
      </label>
    </p>
  );
}

export default ModelPicker;
