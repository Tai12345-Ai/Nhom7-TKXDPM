// Explicit operator command. SMTP/provider credentials must be configured; unit/integration tests never run this.
process.env.OUTBOX_AUTO_DELIVERY = 'false';
process.env.PAYMENT_RECONCILIATION = 'false';
const { NestFactory } = require('@nestjs/core');
const { setTimeout: delay } = require('node:timers/promises');
require('../apps/api/dist/main'); // Resolve project .env before building the application context.
const { AppModule } = require('../apps/api/dist/app.module');
const { OutboxDispatcher } = require('../apps/api/dist/notifications/outbox');
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const dispatcher = app.get(OutboxDispatcher);
    if (process.argv.includes('--watch')) while (true) { await dispatcher.runOnce(); await delay(2000); }
    else console.log(await dispatcher.runOnce() ? 'One outbox event processed; inspect its durable state.' : 'No event is due.');
  } finally { await app.close(); }
}
main().catch(() => { console.error('Outbox worker failed; events remain durable for retry.'); process.exitCode = 1; });
