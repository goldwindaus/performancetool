// Local API client
// client.entities.X — list/get/create/update/delete/filter/bulkCreate/history
// client.referenceValues — the maintained lists the forms offer (guide §10.5)
// client.auth.me — the signed-in Microsoft 365 user, as the API sees them
// client.integrations.Core.InvokeLLM — Bedrock-backed field feedback

const BASE = '/api';

let tokenProvider = null;

export function setTokenProvider(fn) {
  tokenProvider = fn;
}

async function apiFetch(path, options = {}) {
  const token = tokenProvider ? await tokenProvider() : null;
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    const e = new Error(err.error || res.statusText);
    e.status = res.status;
    e.data = err;
    e.details = err.details;
    throw e;
  }

  return res.json();
}

function makeEntityStore(name) {
  return {
    list:        ()        => apiFetch(`/entities/${name}`),
    get:         (id)      => apiFetch(`/entities/${name}/${id}`),
    create:      (data)    => apiFetch(`/entities/${name}`,         { method: 'POST', body: data }),
    update:      (id, data) => apiFetch(`/entities/${name}/${id}`,  { method: 'PUT',  body: data }),
    delete:      (id)      => apiFetch(`/entities/${name}/${id}`,   { method: 'DELETE' }),
    filter:      (query)   => apiFetch(`/entities/${name}/filter?${new URLSearchParams(query)}`),
    bulkCreate:  (items)   => apiFetch(`/entities/${name}/bulk`,    { method: 'POST', body: items }),
    history:     (id)      => apiFetch(`/entities/${name}/${id}/history`),
  };
}

export const apiClient = {
  entities: {
    Employee:       makeEntityStore('Employee'),
    Project:        makeEntityStore('Project'),
    Department:     makeEntityStore('Department'),
    FTEAllocation:  makeEntityStore('FTEAllocation'),
    FTEActual:      makeEntityStore('FTEActual'),
    PerformancePlan: makeEntityStore('PerformancePlan'),
    Objective:      makeEntityStore('Objective'),
  },

  referenceValues: {
    list:   ()                       => apiFetch('/entities/ReferenceValue'),
    create: (data)                   => apiFetch('/entities/ReferenceValue', { method: 'POST', body: data }),
    update: (category, code, data)   => apiFetch(`/entities/ReferenceValue/${encodeURIComponent(category)}/${encodeURIComponent(code)}`, { method: 'PUT', body: data }),
  },

  // §14, NFR-08: the administrator's audit log report
  audit: (query) => apiFetch(`/fte/audit?${new URLSearchParams(query)}`),

  // Stage 7 plan submission (guide §12.1): the server runs the alignment and criteria gate
  plans: {
    alignment: (id) => apiFetch(`/plans/${id}/alignment`),
    submit:    (id) => apiFetch(`/plans/${id}/submit`, { method: 'POST' }),
  },

  // Stage 6 FTE workflow (guide §11)
  fte: {
    periods:      ()                      => apiFetch('/fte/periods'),
    openPeriod:   (year, month, data = {}) => apiFetch(`/fte/periods/${year}/${month}`, { method: 'PUT', body: data }),
    monthActuals: (year, month)           => apiFetch(`/fte/periods/${year}/${month}/actuals`),
    split:        (employeeId, year)      => apiFetch(`/fte/split?employee_id=${employeeId}&year=${year}`),
    submitMonth:  (employeeId, year, month, rows) => apiFetch('/fte/actuals/submit-month', { method: 'POST', body: { employee_id: employeeId, year, month, rows } }),
    uploadForecast: (year, rows)          => apiFetch('/fte/forecast-upload', { method: 'POST', body: { year, rows } }),
    grant:        (employeeId, capability) => apiFetch(`/fte/capabilities/${employeeId}/${capability}`, { method: 'PUT' }),
    revoke:       (employeeId, capability) => apiFetch(`/fte/capabilities/${employeeId}/${capability}`, { method: 'DELETE' }),
  },

  objectives: {
    addFeedback: (id, role, text)  => apiFetch(`/entities/Objective/${id}/feedback`, { method: 'POST', body: { role, text } }),
    removeFeedback: (id, feedbackId) => apiFetch(`/entities/Objective/${id}/feedback/${feedbackId}`, { method: 'DELETE' }),
    setGrade: (id, role, grade)    => apiFetch(`/entities/Objective/${id}/grade`, { method: 'PUT', body: { role, grade } }),
  },

  auth: {
    me: () => apiFetch('/auth/me'),
  },

  integrations: {
    Core: {
      InvokeLLM: ({ prompt, response_json_schema }) =>
        apiFetch('/llm/invoke', { method: 'POST', body: { prompt, response_json_schema } }),
    },
  },
};
