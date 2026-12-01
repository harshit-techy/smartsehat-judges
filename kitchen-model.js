(function () {
  'use strict';

  const ingredients = Object.freeze([
    { id: 'rice', label: 'Rice' },
    { id: 'millet', label: 'Millet' },
    { id: 'dal', label: 'Dal' },
    { id: 'vegetables', label: 'Vegetables' },
    { id: 'oil', label: 'Oil' },
  ].map((ingredient) => Object.freeze(ingredient)));

  // Fictional approved sample recipes. Grams are per portion.
  const riceRecipe = Object.freeze({
    id: 'rice-dal',
    label: 'Rice & dal',
    grams: Object.freeze({ rice: 60, millet: 0, dal: 30, vegetables: 45, oil: 10 }),
  });
  const milletRecipe = Object.freeze({
    id: 'millet-dal',
    label: 'Millet & dal',
    grams: Object.freeze({ rice: 0, millet: 60, dal: 25, vegetables: 45, oil: 12 }),
  });
  const recipes = Object.freeze([riceRecipe, milletRecipe]);

  const sampleStock = Object.freeze({ rice: 120, millet: 60, dal: 85, vegetables: 135, oil: 34 });

  function isWholeNumberInRange(value, maximum) {
    return Number.isInteger(value) && value >= 0 && value <= maximum;
  }

  function preferredMix(candidate, current) {
    const candidateBatches = Number(candidate.rice > 0) + Number(candidate.millet > 0);
    const currentBatches = Number(current.rice > 0) + Number(current.millet > 0);
    return candidateBatches < currentBatches
      || (candidateBatches === currentBatches && candidate.rice > current.rice);
  }

  function gramsFor(id, mix) {
    return riceRecipe.grams[id] * mix.rice + milletRecipe.grams[id] * mix.millet;
  }

  function maxMilletPortions(stock, rice, limit) {
    let portions = limit;
    for (const { id } of ingredients) {
      const available = stock[id] - riceRecipe.grams[id] * rice;
      if (available < 0) return -1;

      const gramsPerPortion = milletRecipe.grams[id];
      if (gramsPerPortion > 0) {
        portions = Math.min(portions, Math.floor(available / gramsPerPortion));
      }
    }
    return portions;
  }

  function batchRows(mix) {
    const counts = [mix.rice, mix.millet];
    return recipes.map(({ id, label }, index) => ({ id, label, portions: counts[index] }))
      .filter(({ portions }) => portions > 0);
  }

  function calculate(input) {
    const { stock, demand, menu } = input ?? {};
    if (!isWholeNumberInRange(demand, 999)) {
      return { ok: false, error: 'Demand must be a whole number from 0 to 999.' };
    }
    if (menu !== 'mixed' && menu !== riceRecipe.id && menu !== milletRecipe.id) {
      return { ok: false, error: 'Choose a kitchen menu.' };
    }
    if (!stock || typeof stock !== 'object' || Array.isArray(stock)) {
      return { ok: false, error: 'Enter stock in grams for each ingredient.' };
    }
    for (const { id, label } of ingredients) {
      if (!isWholeNumberInRange(stock[id], 999999)) {
        return { ok: false, error: `${label} stock must be a whole number from 0 to 999,999 grams.` };
      }
    }

    const maxRice = menu === milletRecipe.id ? 0 : demand;
    let plan = { rice: 0, millet: 0 };
    let planned = 0;
    let target = plan;
    let lowestDeficit = Infinity;

    for (let rice = 0; rice <= maxRice; rice += 1) {
      const milletLimit = menu === riceRecipe.id ? 0 : demand - rice;

      // Each rice count determines at most one mix that covers all demand.
      if (rice + milletLimit === demand) {
        const candidate = { rice, millet: milletLimit };
        const deficit = ingredients.reduce((total, { id }) => (
          total + Math.max(0, gramsFor(id, candidate) - stock[id])
        ), 0);
        if (deficit < lowestDeficit || (deficit === lowestDeficit && preferredMix(candidate, target))) {
          target = candidate;
          lowestDeficit = deficit;
        }
      }

      const millet = maxMilletPortions(stock, rice, milletLimit);
      if (millet < 0) continue;

      const candidate = { rice, millet };
      const portions = rice + millet;
      if (portions > planned || (portions === planned && preferredMix(candidate, plan))) {
        plan = candidate;
        planned = portions;
      }
    }

    const used = Object.fromEntries(ingredients.map(({ id }) => [id, gramsFor(id, plan)]));
    const remaining = Object.fromEntries(ingredients.map(({ id }) => [id, Math.max(0, stock[id] - used[id])]));
    const restock = ingredients.map(({ id, label }) => ({ id, label, grams: gramsFor(id, target) - stock[id] }))
      .filter(({ grams }) => grams > 0);

    return {
      ok: true,
      planned,
      shortfall: Math.max(0, demand - planned),
      batches: batchRows(plan),
      used,
      remaining,
      restock,
      restockBatches: batchRows(target),
    };
  }

  globalThis.CentrebookKitchen = { ingredients, recipes, sampleStock, calculate };
})();
