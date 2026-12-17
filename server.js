require('dotenv').config({ path: './config.env' });

const fs = require('fs');
const http = require('http');
const https = require('https');
const app = require('./app');
const db = require('./models');
const { runMigrations } = require('./utils/migrate');

const host = process.env.HOST || '0.0.0.0';
const httpPort = Number(process.env.PORT || 8080);
const httpsPort = Number(process.env.HTTPS_PORT || 8443);
const activeServers = [];
let shuttingDown = false;

const listen = (server, port, protocol) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, () => {
    console.log(`${protocol} API listening on ${host}:${port}`);
    activeServers.push(server);
    resolve();
  });
});

const startServers = async () => {
  await db.sequelize.authenticate();
  await runMigrations();

  if (process.env.ENABLE_HTTP !== 'false') {
    await listen(http.createServer(app), httpPort, 'HTTP');
  }

  if (process.env.ENABLE_HTTPS === 'true') {
    if (!process.env.TLS_KEY_PATH || !process.env.TLS_CERT_PATH) {
      throw new Error('TLS_KEY_PATH and TLS_CERT_PATH are required when ENABLE_HTTPS=true.');
    }
    const credentials = {
      key: fs.readFileSync(process.env.TLS_KEY_PATH, 'utf8'),
      cert: fs.readFileSync(process.env.TLS_CERT_PATH, 'utf8'),
    };
    await listen(https.createServer(credentials, app), httpsPort, 'HTTPS');
  }

  if (!activeServers.length) throw new Error('At least one of ENABLE_HTTP or ENABLE_HTTPS must be enabled.');
};

const shutdown = async (reason, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Shutting down: ${reason}`);
  await Promise.all(activeServers.map((server) => new Promise((resolve) => server.close(resolve))));
  await db.sequelize.close();
  process.exit(exitCode);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
  shutdown('unhandled rejection', 1);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  shutdown('uncaught exception', 1);
});

startServers().catch((err) => {
  console.error('Startup failed:', err.message);
  shutdown('startup failure', 1);
});
