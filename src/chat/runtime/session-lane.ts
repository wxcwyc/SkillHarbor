export type ChatSessionLane = {
  run: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>;
};

export function createChatSessionLane(): ChatSessionLane {
  const lanes = new Map<string, Promise<unknown>>();

  return {
    async run<T>(sessionId: string, task: () => Promise<T>) {
      const previous = lanes.get(sessionId) ?? Promise.resolve();
      const current = previous.catch(() => undefined).then(task);
      const tracked = current.finally(() => {
        if (lanes.get(sessionId) === tracked) {
          lanes.delete(sessionId);
        }
      });

      lanes.set(sessionId, tracked);
      return current;
    }
  };
}
