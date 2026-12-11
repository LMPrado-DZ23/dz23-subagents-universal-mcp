import {ToolError} from './errors.js';

export function publicDailyUsage(value) {
  if (!value) return value;
  const result = {...value};
  for (const field of ['_usage_receipts', '_usage_receipt_order', '_usage_attribution', '_usage_receipt_attribution', '_budget_reservations']) delete result[field];
  return result;
}

export function dailyTotalsOnly(value) {
  const result = {...(value || {})};
  for (const field of ['_usage_receipts', '_usage_receipt_order', '_usage_attribution', '_usage_receipt_attribution', '_budget_reservations']) delete result[field];
  return result;
}

export function budgetReservations(value) {
  const reservations = value?._budget_reservations;
  if (reservations !== undefined && (!reservations || typeof reservations !== 'object' || Array.isArray(reservations))) {
    throw new ToolError('memory_integrity', 'Budget reservations have an invalid shape', {kind: 'budget_reservations_invalid'});
  }
  return Object.assign(Object.create(null), reservations || {});
}
