// Loaded only by isolated unit evidence runs. An accidental real dependency fails closed.
globalThis.fetch = async () => { throw new Error('UNIT_NETWORK_DISABLED: use a transport stub'); };
const net = require('node:net');
net.Socket.prototype.connect = function () { throw new Error('UNIT_NETWORK_DISABLED: use database/email mocks'); };
process.env.OUTBOX_AUTO_DELIVERY = 'false';
process.env.PAYMENT_RECONCILIATION = 'false';
