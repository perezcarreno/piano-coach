import type { Chart, Job, Library, Note } from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.detail ?? `The server answered ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  library: () => request<Library>('/api/songs'),
  chart: (id: string) => request<Chart>(`/api/songs/${id}`),
  addSong(file: File) {
    const form = new FormData();
    form.append('file', file);
    return request<Job>('/api/songs', { method: 'POST', body: form });
  },
  saveNotes: (id: string, notes: Note[]) =>
    request<Note[]>(`/api/songs/${id}/notes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(notes),
    }),
  discardNotes: (id: string) => request<Chart>(`/api/songs/${id}/notes`, { method: 'DELETE' }),
  analyzeAgain: (id: string) => request<Job>(`/api/songs/${id}/analysis`, { method: 'POST' }),
  deleteSong: (id: string) => request<unknown>(`/api/songs/${id}`, { method: 'DELETE' }),
  async audio(id: string, speed: number): Promise<ArrayBuffer> {
    const response = await fetch(`/api/songs/${id}/audio?speed=${speed}`);
    if (!response.ok) throw new Error('The audio for this song could not be loaded');
    return response.arrayBuffer();
  },
};
