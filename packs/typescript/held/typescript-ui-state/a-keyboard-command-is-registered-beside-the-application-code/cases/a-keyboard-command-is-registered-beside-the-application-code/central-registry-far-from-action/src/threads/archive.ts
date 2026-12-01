let selectedThreadId: string | undefined;

export function selectThread(id: string) {
  selectedThreadId = id;
}

export function archiveSelectedThread() {
  if (selectedThreadId !== undefined) {
    void fetch(`/api/threads/${selectedThreadId}/archive`, { method: 'POST' });
  }
}
