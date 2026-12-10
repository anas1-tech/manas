import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normAllergens, normCalories, mergeInfo, caloriesText, allergenLabel } from './allergens.js';

test('normAllergens: يرتب ويشيل المكرر والغريب، وnull يبقى null', () => {
  assert.deepEqual(normAllergens(['milk', 'gluten', 'milk', 'xyz']), ['gluten', 'milk']);
  assert.deepEqual(normAllergens([]), []);
  assert.equal(normAllergens(null), null);
  assert.equal(normAllergens(undefined), null);
});

test('normCalories: رقم صحيح أو null', () => {
  assert.equal(normCalories(''), null);
  assert.equal(normCalories(null), null);
  assert.equal(normCalories('abc'), null);
  assert.equal(normCalories(-5), null);
  assert.equal(normCalories('187.6'), 188);
  assert.equal(normCalories(0), 0);
});

test('mergeInfo: مدى السعرات واتحاد المسببات', () => {
  const m = mergeInfo([
    { calories: 75, allergens: ['milk'] },
    { calories: 560, allergens: ['milk', 'gluten'] },
    { calories: null, allergens: null },
  ]);
  assert.deepEqual(m, { min: 75, max: 560, allergens: ['gluten', 'milk'] });
  assert.deepEqual(mergeInfo([{ calories: null, allergens: null }]), { min: null, max: null, allergens: [] });
});

test('caloriesText', () => {
  assert.equal(caloriesText({ min: 120, max: 120 }), '120 سعرة');
  assert.equal(caloriesText({ min: 70, max: 270 }), '70–270 سعرة');
  assert.equal(caloriesText({ min: 70, max: 270 }, 'en'), '70–270 kcal');
  assert.equal(caloriesText({ min: null, max: null }), '');
});

test('allergenLabel', () => {
  assert.equal(allergenLabel('milk'), 'حليب ومشتقاته');
  assert.equal(allergenLabel('milk', 'en'), 'Milk');
  assert.equal(allergenLabel('unknown'), 'unknown');
});
