import { useEffect, useState } from "react";
import { deleteJson, getJson, putJson } from "../api";
import { useToast } from "../toast";
import Panel from "./Panel";

// Add or remove API keys for Claude and OpenAI.
// Keys go to the backend, which checks them and keeps them in the macOS Keychain.
// The browser never stores them, and the backend only ever sends back the last 4 characters.
function ProvidersSettings({ onChange }) {
  const toast = useToast();
  const [providers, setProviders] = useState([]);

  useEffect(() => {
    getJson("/providers")
      .then((data) => setProviders(data))
      .catch((err) => toast.error(err.message));
  }, [toast]);

  function updated(status) {
    setProviders((list) => list.map((p) => (p.id === status.id ? status : p)));
    onChange(); // tell App to reload the model list
  }

  return (
    <>
      <Panel title="AI providers" accent="#e2b714">
        <p>
          Local models run on this Mac: private and free. Claude and OpenAI models usually
          write better minutes, but using one <strong>sends that meeting's transcript</strong>{" "}
          to the company, and they charge per use. You can switch at any time in the model menu.
        </p>
      </Panel>
      {providers.map((p) => (
        <ProviderCard key={p.id} provider={p} onUpdated={updated} />
      ))}
    </>
  );
}

function ProviderCard({ provider, onUpdated }) {
  const toast = useToast();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      // The backend checks the key with the provider before saving it
      const status = await putJson(`/providers/${provider.id}/key`, { key });
      setKey("");
      onUpdated(status);
      toast.success(`${provider.name} connected`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Remove your ${provider.name} API key from this Mac?`)) return;
    setBusy(true);
    try {
      onUpdated(await deleteJson(`/providers/${provider.id}/key`));
      toast.success(`${provider.name} key removed`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title={provider.name} accent={provider.configured ? "#8cbf7f" : "#646669"}>
      {provider.configured ? (
        <p>
          <span className="ok-text">● Connected</span>{" "}
          <span className="muted">
            key {provider.hint}
            {provider.source === "environment" ? " (from an environment variable)" : " (in your Keychain)"}
          </span>{" "}
          {provider.source === "keychain" && (
            <button className="danger" onClick={remove} disabled={busy}>
              Remove key
            </button>
          )}
        </p>
      ) : (
        <p className="muted">
          Not connected. Get an API key at{" "}
          <a href={provider.keys_url} target="_blank" rel="noreferrer">
            {provider.keys_url.replace("https://", "").replace(/\/$/, "")}
          </a>
        </p>
      )}
      <form onSubmit={save} className="key-form">
        <input
          type="password"
          autoComplete="off"
          placeholder={provider.configured ? "Paste a new key to replace it" : "Paste your API key"}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button type="submit" disabled={!key.trim() || busy}>
          {busy ? "Checking..." : "Save key"}
        </button>
      </form>
    </Panel>
  );
}

export default ProvidersSettings;
