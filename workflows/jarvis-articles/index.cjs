const { createRetriever } = require('./retrieve.cjs');
const { prepareSummary, finishSummary } = require('./summary.cjs');

// Keep transport overrides private to the test harness.
module.exports = createRetriever();
module.exports.prepareSummary = prepareSummary;
module.exports.finishSummary = finishSummary;
