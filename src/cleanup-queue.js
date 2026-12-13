export function createCleanupQueue(clean, onComplete) {
  const requested = new Set();
  let active = null;
  return names => {
    names.forEach(name => requested.add(name));
    if (active) return active;
    const completed = new Set();
    active = (async () => {
      while (true) {
        const pending = [...requested].filter(name => !completed.has(name));
        if (!pending.length) break;
        await clean(pending);
        pending.forEach(name => completed.add(name));
      }
    })().finally(() => { active = null; onComplete(); });
    return active;
  };
}
