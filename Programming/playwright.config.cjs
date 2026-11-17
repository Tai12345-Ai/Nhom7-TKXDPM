const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir:'./tests/browser', workers:1, timeout:45000,
  use:{ baseURL:process.env.AIMS_BROWSER_BASE_URL ?? 'http://localhost:4200', channel:'chrome', headless:true, viewport:{width:1440,height:1000}, screenshot:'only-on-failure', trace:'retain-on-failure' },
  reporter:'list',
  // Start npm run dev and npm run db:setup before running these UI smoke tests.
});
