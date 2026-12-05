// pm2 process list for a single server running the three backend services.
// Each service reads its own apps/<service>/.env through its `start` script.
// Caddy (deploy/setup.sh) serves them over HTTPS; the ports below stay on 127.0.0.1 or behind the firewall.
const path = require('node:path');
const root = path.resolve(__dirname, '..');

const service = (name, dir) => ({
  name,
  cwd: path.join(root, 'apps', dir),
  script: 'bun',
  args: 'run start',
  interpreter: 'none',
  autorestart: true,
  max_restarts: 20,
  restart_delay: 3000,
  time: true,
});

module.exports = {
  apps: [
    service('evidence', 'evidence'), // :4000
    service('demo-bank', 'demo-bank'), // :4100
    service('agents', 'agents'), // :4200 API, :4300 fraud check (local only)
  ],
};
