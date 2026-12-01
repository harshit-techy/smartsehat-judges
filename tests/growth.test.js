import assert from 'node:assert/strict';
import test from 'node:test';
import '../growth-lms.js';
import '../growth-standards.js';
import '../kitchen-model.js';
import '../centrebook-data.js';

const { ageAt, classify, referenceValues, screenReading, zScore } = globalThis.CentrebookGrowth;
const { createStore } = globalThis.CentrebookData;

const wfa = 'weight-for-age';
const hfa = 'height-for-age';
const wfl = 'weight-for-length';
const wfh = 'weight-for-height';
const bfa = 'bmi-for-age';
const boys = 'male';
const girls = 'female';

// Source IDs match docs/GROWTH_STANDARDS.md. Values are published table
// entries, including the rounding applied by WHO to each display table.
const published = [
  ['1, boys 0 months, median LMS M', wfa, boys, 0, 3.3464, 0, 0.001],
  ['1, girls 48 months, median', wfa, girls, 48, 16.1, 0, 0.03],
  ['1, boys 48 months, -2', wfa, boys, 48, 12.7, -2, 0.035],
  ['1, girls 48 months, -3', wfa, girls, 48, 10.9, -3, 0.035],
  ['2, girls 48 months, -2', hfa, girls, 48, 94.1, -2, 0.02],
  ['2, boys 60 months, -3', hfa, boys, 60, 96.1, -3, 0.02],
  ['3, boys 70 cm recumbent, median', wfl, boys, 9, 8.4, 0, 0.04, 70],
  ['3, girls 100 cm standing, -2', wfh, girls, 48, 12.8, -2, 0.04, 100],
  ['3, boys 105 cm standing, -3', wfh, boys, 48, 13.2, -3, 0.04, 105],
  ['4, girls 48 months, -3', bfa, girls, 48, 11.8, -3, 0.05],
  ['5, boys 61 months, -2', wfa, boys, 61, 14.4, -2, 0.035],
  ['5, girls 120 months, -3', wfa, girls, 120, 20.3, -3, 0.035],
  ['6, boys 61 months, -3', hfa, boys, 61, 96.490, -3, 0.002],
  ['6, girls 228 months, median', hfa, girls, 228, 163.155, 0, 0.002],
  ['7, boys 61 months, -4 tail', bfa, boys, 61, 11.204, -4, 0.002],
  ['7, boys 61 months, +4 tail', bfa, boys, 61, 22.072, 4, 0.002],
  ['7, girls 228 months, -2', bfa, girls, 228, 16.497, -2, 0.002],
];

for (const [source, indicator, sex, age, value, expected, tolerance, height] of published) {
  test(`WHO table ${source} (${indicator})`, () => {
    const score = zScore(indicator, sex, age, value, height);
    assert.ok(Number.isFinite(score));
    assert.ok(Math.abs(score - expected) <= tolerance, `Expected ${expected} ± ${tolerance}, got ${score}`);
  });
}

test('classification uses strict cut-offs and reports the strongest low flag', () => {
  const [severe, moderate] = referenceValues(wfa, girls, 48);
  assert.equal(classify({ [wfa]: zScore(wfa, girls, 48, severe) }).band, 'moderate');
  assert.equal(classify({ [wfa]: zScore(wfa, girls, 48, moderate) }).band, 'normal');
  assert.equal(classify({ [wfa]: -2.000001 }).band, 'moderate');
  assert.equal(classify({ [wfa]: -3.000001 }).band, 'severe');
  assert.deepEqual(classify({ [hfa]: -2.6, [wfa]: -3.1, [bfa]: null }), {
    indicator: wfa, z: -3.1, band: 'severe', label: 'Very low weight for age', severity: 2,
  });
  assert.equal(classify({ [wfa]: null }).band, 'unavailable');
});

test('age, length and height limits choose the appropriate WHO table', () => {
  assert.equal(ageAt('2021-10-26', '2026-11-26').toFixed(2), '61.01');
  assert.equal(ageAt('2026-02-31', '2026-04-01'), null);
  assert.equal(ageAt('2026-12-01', '2026-11-26'), null);
  assert.equal(zScore(hfa, boys, -0.001, 100), null);
  assert.equal(zScore(hfa, 'unspecified', 61, 100), null);
  assert.equal(zScore(wfa, girls, 48, 0), null);
  assert.ok(Number.isFinite(zScore(wfh, girls, 60, 15, 100)));
  assert.equal(zScore(wfh, girls, 60.01, 15, 100), null);
  assert.equal(zScore(wfl, girls, 24.1, 10, 80), null);
  assert.equal(zScore(wfh, girls, 40, 8, 64.99), null);
  assert.equal(zScore(wfh, girls, 40, 22, 120.01), null);
  assert.ok(Number.isFinite(zScore(wfh, girls, 40, 13, 100.05)));
  assert.ok(Number.isFinite(zScore(wfa, girls, 120.99, 30)));
  assert.equal(zScore(wfa, girls, 121, 30), null);
  assert.ok(Number.isFinite(zScore(bfa, girls, 228.99, 15)));
  assert.equal(zScore(bfa, girls, 229, 15), null);
});

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, data) => values.set(key, data) };
}

function dev(store) {
  return store.getState().children.find(({ id }) => id === 'dev');
}

test('legacy snapshots load with missing details and can still store a check', () => {
  const store = createStore(memoryStorage());
  const snapshot = store.getState();
  const child = snapshot.children[0];
  for (const key of ['sex', 'dateOfBirth']) {
    const incomplete = { ...child };
    delete incomplete[key];
    assert.equal(screenReading(incomplete, child.measurements[0]).label, 'Needs details');
  }
  delete child.sex;
  delete child.dateOfBirth;
  assert.equal(store.restore(snapshot), true);
  assert.equal(store.setAttendance('dev', 'present').ok, true);
  assert.equal(store.recordMeasurement('dev', 108.4, 17.4).ok, true);
  assert.equal(screenReading(dev(store), dev(store).measurements.at(-1)).band, 'details');
});

test('snapshot validation rejects invalid optional growth details', () => {
  const store = createStore(memoryStorage());
  for (const changes of [
    { sex: 'unknown' }, { dateOfBirth: '2026-12-01' },
    { dateOfBirth: '2021-02-29' }, { dateOfBirth: '2026-10-01' },
  ]) {
    const snapshot = store.getState();
    Object.assign(snapshot.children[0], changes);
    assert.equal(store.restore(snapshot), false);
  }
});

test('Dev’s scripted check gives the same screening after local and snapshot reload', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  assert.equal(store.setAttendance('dev', 'present').ok, true);
  const before = dev(store);
  for (const [height, weight] of [[108.4, 999], [24, 12], [105, 10], ['1e999', 14]]) {
    assert.match(store.recordMeasurement('dev', height, weight).error, /units|cm/);
  }
  assert.deepEqual(dev(store), before);
  assert.equal(store.recordMeasurement('dev', '108.4', '17.4').persisted, true);
  const recorded = dev(store);
  assert.deepEqual(recorded.measurements.at(-1), { date: '2026-11-26', height: 108.4, weight: 17.4 });
  assert.equal(recorded.dueDate, '2026-12-24');
  const screen = screenReading(recorded, recorded.measurements.at(-1));
  assert.equal(screen.band, 'normal');
  assert.deepEqual(Object.keys(screen.zScores), [hfa, wfa, bfa]);
  assert.ok(Math.abs(screen.zScores[hfa] + 0.407) < 0.005);

  const local = dev(createStore(storage));
  assert.deepEqual(screenReading(local, local.measurements.at(-1)), screen);
  const anotherBrowser = createStore(memoryStorage());
  assert.equal(anotherBrowser.restore(JSON.parse(JSON.stringify(store.getState()))), true);
  const restored = dev(anotherBrowser);
  assert.deepEqual(screenReading(restored, restored.measurements.at(-1)), screen);
});

test('moderate and severe screens give referral wording and retain all low flags', () => {
  const child = dev(createStore(memoryStorage()));
  const date = '2026-11-26';
  const moderate = screenReading(child, { date, height: 98, weight: 14.5 });
  assert.equal(moderate.band, 'moderate');
  assert.match(moderate.message, /Low height for age.*Refer for assessment/);
  const severe = screenReading(child, { date, height: 98, weight: 12 });
  assert.equal(severe.band, 'severe');
  assert.deepEqual(severe.flags.map(({ indicator }) => indicator), [hfa, wfa, bfa]);
  assert.match(severe.message, /Very low weight for age.*Refer for assessment/);
});
