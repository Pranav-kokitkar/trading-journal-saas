const test = require("node:test");
const assert = require("node:assert/strict");
const { GLOBAL_PRO_PRICING } = require("../config/pricing");
const { getMaxCompareDimensions } = require("../config/planLimits");

test("uses one fixed USD price for every country", () => {
  assert.deepEqual(
    {
      amount: GLOBAL_PRO_PRICING.amount,
      amountInSubunits: GLOBAL_PRO_PRICING.amountInSubunits,
      currency: GLOBAL_PRO_PRICING.currency,
      formattedAmount: GLOBAL_PRO_PRICING.formattedAmount,
      durationDays: GLOBAL_PRO_PRICING.durationDays,
    },
    {
      amount: 3.99,
      amountInSubunits: 399,
      currency: "USD",
      formattedAmount: "$3.99",
      durationDays: 30,
    },
  );
});

test("keeps comparison dimensions at one for Free and all eight for PRO", () => {
  assert.equal(getMaxCompareDimensions(false), 1);
  assert.equal(getMaxCompareDimensions(true), 8);
});
