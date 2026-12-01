import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const catalogue = (language) => JSON.parse(readFileSync(new URL(`../i18n/${language}.json`, import.meta.url), 'utf8'));
const placeholders = (message) => [...new Set(message.match(/\{\d+\}/g) ?? [])].sort();

for (const [language, script] of [['hi', /\p{Script=Devanagari}/u], ['or', /\p{Script=Oriya}/u]]) {
  test(`${language} translations have the same keys and interpolation slots as English`, () => {
    const english = catalogue('en');
    const translated = catalogue(language);
    assert.deepEqual(Object.keys(translated).sort(), Object.keys(english).sort());
    for (const [key, message] of Object.entries(translated)) {
      assert.ok(message.trim(), key);
      assert.deepEqual(placeholders(message), placeholders(english[key]), key);
    }
    for (const label of ['Mark all present', 'Log gap', 'Confirm full portions', 'Session date']) {
      assert.match(translated[label], script);
    }
  });
}
