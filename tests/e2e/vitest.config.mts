import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['*.e2e.test.ts'],
    environment: 'node',
    // Starting the API and worker takes a few seconds; sends take a moment each.
    hookTimeout: 60_000,
    testTimeout: 30_000,
    // One system per run: the test files share the processes' database and queue.
    fileParallelism: false,
  },
});
