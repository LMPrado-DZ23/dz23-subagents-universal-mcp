import crypto from 'node:crypto';

const hashTaskPart = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 24);

export function logicalTaskId(requestId, taskId) {
  const run = typeof requestId === 'string' || typeof requestId === 'number' ? hashTaskPart(requestId) : crypto.randomUUID();
  return `run-${run}-${hashTaskPart(taskId ?? 'delegate')}`;
}
