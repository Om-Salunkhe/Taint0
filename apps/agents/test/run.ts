// Runs every offline test in order. No network, no model calls, no Hedera transactions.
process.env.ATTESTER_ID_SALT ??= 'agents-test-salt';
await import('./pricing.test.js');
await import('./units.test.js');
await import('./ens.test.js');
await import('./evidence.test.js');
await import('./model.test.js');
await import('./agents.test.js');
await import('./flows.test.js');
await import('./api.test.js');
await import('./plan.test.js');
await import('./gaps.test.js');
console.log('\nall agent tests passed');
