import {AsyncLocalStorage} from 'node:async_hooks';
import {ToolError} from './errors.js';

const MAX_DELEGATION_DEPTH = 3;
const context = new AsyncLocalStorage();

/** Establish trusted root context at the MCP ingress; preserve an existing internal ancestry. */
export function withDelegationRoot(operation) {
  if (context.getStore()) return operation();
  return context.run({depth: 0}, operation);
}

/** Increment only in server code. Caller arguments and model metadata never set this value. */
export function withDelegationChild(operation) {
  const parent = context.getStore();
  const depth = (parent?.depth ?? 0) + 1;
  if (depth > MAX_DELEGATION_DEPTH) {
    throw new ToolError('delegation_depth_exceeded', 'Maximum internal delegation depth exceeded', {
      max_depth: MAX_DELEGATION_DEPTH,
      attempted_depth: depth
    });
  }
  return context.run({depth}, operation);
}

export function currentDelegationDepth() {
  return context.getStore()?.depth ?? 0;
}
