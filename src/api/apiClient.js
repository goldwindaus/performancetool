// Local API client
// client.entities.X — list/get/create/update/delete/filter/bulkCreate
// client.auth — login/register/me/logout
// client.integrations.Core.InvokeLLM — Anthropic-backed field feedback

const BASE = '/api';

function getToken() {
  return localStorage.getItem('local_access_token');
}

async function apiFetch(path, options = {}) {
  const token = getToken();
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
  };
}

export const apiClient = {
  entities: {
    Employee:       makeEntityStore('Employee'),
    Project:        makeEntityStore('Project'),
    FTEAllocation:  makeEntityStore('FTEAllocation'),
    FTEActual:      makeEntityStore('FTEActual'),
    PerformancePlan: makeEntityStore('PerformancePlan'),
    Objective:      makeEntityStore('Objective'),
  },

  auth: {
    async me() {
      return apiFetch('/auth/me');
    },
    async login(email, password) {
      const { token, user } = await apiFetch('/auth/login', { method: 'POST', body: { email, password } });
      localStorage.setItem('local_access_token', token);
      return user;
    },
    async register(email, name, password) {
      const { token, user } = await apiFetch('/auth/register', { method: 'POST', body: { email, name, password } });
      localStorage.setItem('local_access_token', token);
      return user;
    },
    logout() {
      localStorage.removeItem('local_access_token');
      window.location.href = '/login';
    },
    redirectToLogin() {
      window.location.href = '/login';
    },
  },

  integrations: {
    Core: {
      InvokeLLM: ({ prompt, response_json_schema }) =>
        apiFetch('/llm/invoke', { method: 'POST', body: { prompt, response_json_schema } }),
    },
  },
};
