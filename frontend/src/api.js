// Everything that talks to the backend lives here, so the components stay simple.

export const API_URL = "http://127.0.0.1:8000";

// Does the fetch and turns failures into readable errors. Returns the raw response.
async function send(path, options = {}) {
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
  return response;
}

async function request(path, options = {}) {
  const response = await send(path, options);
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

// PUT = replace something that exists (here: a MOM format's name and content)
export function putJson(path, data) {
  return request(path, {
    method: "PUT",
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

// Download a file the backend makes (e.g. a Word document) and save it as "filename"
export async function downloadFromServer(path, filename) {
  const response = await send(path);
  saveBlob(await response.blob(), filename);
}

// Save something made in the browser (e.g. Markdown text) as a file in Downloads
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // give the download a moment to start
}
