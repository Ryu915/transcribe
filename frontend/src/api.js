// Everything that talks to the backend lives here, so the components stay simple.

export const API_URL = "http://127.0.0.1:8000";

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, options);
  } catch {
    // fetch itself fails (instead of returning an error code) when the server isn't running
    throw new Error(
      "Can't reach the backend. Is it running? (in the backend folder: uvicorn main:app --reload)"
    );
  }
  if (!response.ok) {
    // FastAPI puts its error message in "detail"
    const body = await response.json().catch(() => ({}));
    const message = typeof body.detail === "string" ? body.detail : null;
    throw new Error(message || `Server error: ${response.status}`);
  }
  return response.json();
}

export function getJson(path) {
  return request(path);
}

export function postJson(path, data = {}) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

// PATCH = change part of something that exists (here: a meeting's title)
export function patchJson(path, data) {
  return request(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

// Sends a file, plus any extra form fields, e.g. { two_channel: true, my_name: "Ishaan" }
export function postFile(path, file, fields = {}) {
  const formData = new FormData();
  formData.append("file", file);
  for (const [key, value] of Object.entries(fields)) {
    formData.append(key, value);
  }
  return request(path, { method: "POST", body: formData });
}

export function deleteJson(path) {
  return request(path, { method: "DELETE" });
}
