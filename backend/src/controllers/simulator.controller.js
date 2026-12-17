import { simulatorRequestSchema } from '../schemas/simulator.schema.js';
import { runTransactionSimulation } from '../services/simulator.service.js';
import { asyncHandler, parseWithSchema } from '../utils/httpError.js';

export function createSimulatorController(deps = {}) {
  const runSimulator = deps.runSimulator || runTransactionSimulation;

  return asyncHandler(async (req, res) => {
    const { count } = parseWithSchema(simulatorRequestSchema, req.body || {});
    const result = await runSimulator({ count });
    res.status(202).json(result);
  });
}
