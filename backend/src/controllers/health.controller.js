import { checkDbHealth } from '../config/db.js';

export function createHealthController({ dbHealthCheck = checkDbHealth, getKafkaStatus = () => 'not_started' } = {}) {
  return async function getHealth(_req, res) {
    const dbResult = await dbHealthCheck();
    const statusCode = dbResult.ok ? 200 : 503;

    res.status(statusCode).json({
      status: dbResult.ok ? 'ok' : 'degraded',
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbResult.status,
      kafkaConsumer: getKafkaStatus(),
      timestamp: new Date().toISOString(),
    });
  };
}
