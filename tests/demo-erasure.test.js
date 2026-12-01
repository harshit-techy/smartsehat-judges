import assert from 'node:assert/strict';
import test from 'node:test';
import '../kitchen-model.js';
import '../centrebook-data.js';

test('a worker tab opened before erasure cannot persist its old demo state', () => {
  const snapshotKey = 'centrebook-demo-v1';
  const eraseKey = 'centrebook-demo-erased-v1';
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const olderTab = globalThis.CentrebookData.createStore(storage);
  assert.equal(olderTab.setAttendance('dev', 'present').persisted, true);

  values.set(eraseKey, 'new erase marker');
  values.delete(snapshotKey);
  assert.equal(olderTab.setAttendance('asha', 'present').persisted, false);
  assert.equal(values.has(snapshotKey), false);

  const freshTab = globalThis.CentrebookData.createStore(storage);
  assert.equal(freshTab.getState().children[0].attendance, 'unmarked');
  assert.equal(freshTab.setAttendance('asha', 'present').persisted, true);
});
