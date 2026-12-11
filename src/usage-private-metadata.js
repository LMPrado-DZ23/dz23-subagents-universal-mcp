import {ToolError} from './errors.js';

export function publicDailyUsage(value) {
  if (!value) return value;
  const result = {...value};
  for (const field of ['_usage_receipts', '_usage_receipt_order', '_usage_attribution', '_usage_receipt_attribution', '_budget_reservations', '_system_provider_attempt_receipts']) delete result[field];
  return result;
}

export function dailyTotalsOnly(value) {
  const result = {...(value || {})};
  for (const field of ['_usage_receipts', '_usage_receipt_order', '_usage_attribution', '_usage_receipt_attribution', '_budget_reservations', '_system_provider_attempt_receipts']) delete result[field];
  return result;
}

const ATTEMPT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ATTEMPT_RECEIPT_STATES = new Set(['succeeded', 'failed_before_effect']);

export function systemProviderAttemptReceipts(value) {
  const receipts = value?._system_provider_attempt_receipts;
  if (receipts !== undefined && (!receipts || typeof receipts !== 'object' || Array.isArray(receipts))) {
    throw new ToolError('memory_integrity', 'System provider attempt receipts have an invalid shape', {kind: 'system_provider_attempt_receipts_invalid'});
  }
  for (const [id, item] of Object.entries(receipts || {})) {
    if (!ATTEMPT_ID.test(id) || !item || Object.getPrototypeOf(item) !== Object.prototype || Object.keys(item).length !== 4 ||
        item.schema !== 1 || !ATTEMPT_ID.test(item.attempt_id || '') || !ATTEMPT_ID.test(item.provider_call_id || '') || !ATTEMPT_RECEIPT_STATES.has(item.state)) {
      throw new ToolError('memory_integrity', 'System provider attempt receipt entry has an invalid shape', {kind: 'system_provider_attempt_receipts_invalid'});
    }
  }
  return Object.assign(Object.create(null), receipts || {});
}

export function addSystemProviderAttemptReceipt(value, event) {
  if (!event || !ATTEMPT_RECEIPT_STATES.has(event.state) || !ATTEMPT_ID.test(event.reservation_id || '') ||
      !ATTEMPT_ID.test(event.attempt_id || '') || !ATTEMPT_ID.test(event.provider_call_id || '')) {
    throw new ToolError('memory_integrity', 'System provider attempt settlement metadata is invalid', {kind: 'system_provider_attempt_receipts_invalid'});
  }
  const receipts = systemProviderAttemptReceipts(value);
  const entry = {schema: 1, attempt_id: event.attempt_id, provider_call_id: event.provider_call_id, state: event.state};
  if (Object.hasOwn(receipts, event.reservation_id) && JSON.stringify(receipts[event.reservation_id]) !== JSON.stringify(entry)) {
    throw new ToolError('memory_integrity', 'System provider attempt receipt conflicts with an existing settlement', {kind: 'system_provider_attempt_receipt_conflict'});
  }
  receipts[event.reservation_id] = entry;
  return receipts;
}

export function systemProviderAttemptReceiptMetadata(value, event) {
  const receipts = event ? addSystemProviderAttemptReceipt(value, event) : systemProviderAttemptReceipts(value);
  return Object.keys(receipts).length ? {_system_provider_attempt_receipts: receipts} : {};
}

export function budgetReservations(value) {
  const reservations = value?._budget_reservations;
  if (reservations !== undefined && (!reservations || typeof reservations !== 'object' || Array.isArray(reservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  return Object.assign(Object.create(null), reservations || {});
}
