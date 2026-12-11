import test from 'node:test';
import assert from 'node:assert/strict';
import {addUsage, addUsageAttribution, eraseUsageAttribution, emptyUsage} from '../src/usage.js';

const record = (input_tokens, estimated_cost_usd) => ({status: 'success', input_tokens, output_tokens: 2,
  total_tokens: input_tokens + 2, estimated_cost_usd});

function dailyWithRecords() {
  let daily = {...emptyUsage(), day: '2026-12-10', schema: 3};
  const receipts = Object.create(null), order = [];
  for (const [id, project, mission, usage] of [
    ['owned-a', 'alpha', 'one', record(10, 0.25)],
    ['owned-b', 'alpha', 'two', record(20, 0.5)],
    ['owned-c', 'beta', 'one', record(30, 0.75)],
    ['legacy', null, null, record(40, 1)]
  ]) {
    daily = {...addUsage(daily, usage), day: daily.day, schema: daily.schema};
    receipts[id] = id.padEnd(64, '0'); order.push(id);
    if (project) Object.assign(daily, addUsageAttribution({...daily, _usage_receipts: receipts,
      _usage_receipt_order: order}, id, project, mission, usage));
  }
  daily._usage_receipts = receipts;
  daily._usage_receipt_order = order;
  daily._usage_receipt_attribution = {...daily._usage_receipt_attribution};
  daily._usage_receipts.legacy = 'f'.repeat(64);
  return daily;
}

test('usage erasure subtracts only the selected mission and preserves other and legacy totals', () => {
  const before = dailyWithRecords();
  const result = eraseUsageAttribution(before, {projectId: 'alpha', missionId: 'one'});
  assert.equal(result.daily.calls, 3);
  assert.equal(result.daily.input_tokens, 90);
  assert.equal(result.daily.cost_usd, 2.25);
  assert.deepEqual(Object.keys(result.daily._usage_attribution.alpha), ['two']);
  assert.equal(result.daily._usage_attribution.beta.one.calls, 1);
  assert.equal(Object.hasOwn(result.daily._usage_receipts, 'owned-a'), false);
  assert.equal(Object.hasOwn(result.daily._usage_receipts, 'owned-b'), true);
  assert.equal(Object.hasOwn(result.daily._usage_receipts, 'legacy'), true);
  assert.equal(result.receipts_removed, 1);
  assert.equal(result.unattributed.calls, 1);
  assert.equal(before.calls, 4, 'input projection is not mutated');
});

test('project usage erasure aggregates its missions and refuses inconsistent daily totals', () => {
  const result = eraseUsageAttribution(dailyWithRecords(), {projectId: 'alpha'});
  assert.equal(result.daily.calls, 2);
  assert.equal(result.daily.input_tokens, 70);
  assert.equal(Object.hasOwn(result.daily._usage_attribution, 'alpha'), false);
  assert.equal(result.receipts_removed, 2);
  assert.throws(() => eraseUsageAttribution({...dailyWithRecords(), calls: 0}, {projectId: 'alpha'}),
    error => error.code === 'memory_integrity' && error.details.kind === 'usage_erasure_aggregate_mismatch');
});

test('usage erasure blocks while a mission has an active budget reservation', () => {
  const daily = {...dailyWithRecords(), _budget_reservations: {
    pending: {id: 'pending', day: '2026-12-10', scope: 'mission', project_id: 'alpha', mission_id: 'one', calls: 1, tokens: 12, cost: 0.4}
  }};
  assert.throws(() => eraseUsageAttribution(daily, {projectId: 'alpha'}),
    error => error.code === 'memory_erasure_active_work');
  assert.throws(() => eraseUsageAttribution(daily, {projectId: 'alpha', missionId: 'one'}),
    error => error.code === 'memory_erasure_active_work');
  assert.doesNotThrow(() => eraseUsageAttribution(daily, {projectId: 'beta'}));
});
