const { createRetriever } = require('./retrieve.cjs');

// Keep transport overrides private to the test harness.
module.exports = createRetriever();
