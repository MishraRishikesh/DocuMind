async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data?.error ||
      data?.failed?.[0]?.error ||
      `Request failed with status ${res.status}`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function fetchHealth() {
  return requestJson('/api/health');
}

export function fetchDocuments() {
  return requestJson('/api/documents');
}

export function uploadDocuments(files) {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  return requestJson('/api/documents/upload', {
    method: 'POST',
    body: formData,
  });
}

export function deleteDocument(id) {
  return requestJson(`/api/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function askQuestion({ question, documentIds }) {
  const payload = { question };
  if (Array.isArray(documentIds) && documentIds.length > 0) {
    payload.documentIds = documentIds;
  }
  return requestJson('/api/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
