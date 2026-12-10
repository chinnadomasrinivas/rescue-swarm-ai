import { coordinationAgent, fleetAgent, inventoryAgent, priorityAgent, routeAgent, weatherAgent } from './agents.mjs';

export async function orchestrate(input, model) {
  const logs = [];
  if (!input.zone?.active || input.request.status !== 'Pending' || !input.pending.some(({ id }) => id === input.request.id)) {
    return { outcome: 'unfulfilled', execution_mode: null, plan: null, summary: 'The request is inactive or already assigned.', executions: logs };
  }
  const weather = weatherAgent(input, model, logs);
  const [weatherResult, inventory, fleet, priority, route] = await Promise.all([
    weather, inventoryAgent(input, model, logs), fleetAgent(input, model, logs), priorityAgent(input, model, logs),
    weather.then((result) => routeAgent(input, result, model, logs)),
  ]);
  const { candidate, explanation } = await coordinationAgent(input, inventory, fleet, priority, route, model, logs);
  const modes = new Set(logs.map(({ mode }) => mode));
  return {
    outcome: candidate ? 'proposed' : 'unfulfilled',
    execution_mode: modes.size === 2 ? 'mixed' : logs[0].mode,
    plan: candidate ? { ...candidate, priority_rank: priority.rankPosition, weather_risk: weatherResult.risk } : null,
    summary: explanation,
    executions: logs,
  };
}
