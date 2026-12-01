import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = ['kitchen-model.js', 'centrebook-data.js'].map((file) => (
  readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
));
const snapshotKey = 'centrebook-demo-v1';

function workspace() {
  const values = new Map();
  let writes = 0;
  const window = {
    localStorage: {
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) { writes += 1; values.set(key, value); },
    },
  };
  const context = { window };
  for (const script of source) runInNewContext(script, context);
  return {
    storage: window.localStorage,
    writes: () => writes,
    kitchen: context.CentrebookKitchen,
    createStore: context.CentrebookData.createStore,
  };
}

function serviceCounts(store) {
  const { fullCount, missedCount, unloggedCount, recoveredCount } = store.getServiceStatus();
  return [fullCount, missedCount, unloggedCount, recoveredCount];
}

test('roll call, menu comparison and same-day meal gap closure', () => {
  const { kitchen, createStore } = workspace();
  let store = createStore();
  assert.equal(store.reset().ok, true);
  assert.equal(store.markAllPresent().ok, true);
  assert.equal(store.getActions('dev').growth, true);
  assert.equal(store.getActions('asha').growth, true);
  assert.equal(store.getActions('ira').growth, false);
  const { presentCount } = store.getMealPlan();
  assert.equal(presentCount, 3);

  assert.equal(store.recordMeal('dev', 'missed', 'stock').ok, true);
  assert.equal(store.getMealAlert('dev').level, 'urgent');
  assert.deepEqual(serviceCounts(store), [0, 1, 2, 0]);

  const { pantry: stock } = store.getState();
  const rice = kitchen.calculate({ stock, demand: presentCount, menu: 'rice-dal' });
  const mixed = kitchen.calculate({ stock, demand: presentCount, menu: 'mixed' });
  assert.equal(rice.planned, 2);
  assert.equal(rice.shortfall, 1);
  assert.deepEqual(Array.from(rice.restock, ({ id, grams }) => [id, grams]), [['rice', 60], ['dal', 5]]);
  assert.equal(mixed.planned, 3);
  assert.deepEqual(Array.from(mixed.batches, ({ id, portions }) => [id, portions]), [['rice-dal', 2], ['millet-dal', 1]]);
  assert.equal(store.commitBatch('mixed').planned, 3);
  assert.equal(store.getServiceStatus().prepared, 3);
  assert.equal(store.getState().pantry.oil, 2);
  assert.deepEqual(serviceCounts(store), [0, 1, 2, 0]);

  assert.equal(store.confirmFullServings(['dev']).recovered, 1);
  assert.deepEqual(serviceCounts(store), [1, 0, 2, 1]);
  const outstanding = store.getServiceStatus().children.filter(({ outcome }) => outcome !== 'full');
  assert.equal(store.confirmFullServings(outstanding.map(({ id }) => id)).confirmed, 2);

  store = createStore();
  assert.deepEqual(serviceCounts(store), [3, 0, 0, 1]);
  const { firstGap } = store.getServiceStatus().children.find(({ id }) => id === 'dev');
  assert.equal(firstGap.outcome, 'missed');
  assert.equal(firstGap.reason, 'stock');
  assert.equal(store.getMealAlert('dev').level, 'clear');
});

test('a legacy snapshot accepts a bulk roll call and a one-child exception', () => {
  const { storage, writes, createStore } = workspace();
  const { date, children } = createStore().getState();
  storage.setItem(snapshotKey, JSON.stringify({ date, children }));

  const store = createStore();
  assert.equal(store.getState().storageStatus.status, 'ready');
  assert.equal(store.markAllPresent().persisted, true);
  assert.equal(writes(), 2);
  assert.equal(store.setAttendance('dev', 'absent').ok, true);

  const reloaded = createStore();
  assert.equal(reloaded.getMealPlan().presentCount, 2);
  assert.equal(reloaded.getActions('dev').growth, false);
  assert.equal(reloaded.getActions('dev').growthPending, true);
  assert.equal(reloaded.getActions('asha').growth, true);
});

test('a selection beyond cooked portions leaves all meal outcomes untouched', () => {
  const { createStore } = workspace();
  const store = createStore();
  store.markAllPresent();
  store.setPreparedPortions(2);

  assert.equal(store.confirmFullServings(['dev', 'asha', 'ira']).ok, false);
  assert.deepEqual(serviceCounts(store), [0, 0, 3, 0]);
  assert.equal(store.confirmFullServings(['dev', 'ira']).ok, true);
  assert.deepEqual(serviceCounts(store), [2, 0, 1, 0]);
});
