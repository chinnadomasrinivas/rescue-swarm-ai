export async function unwrap(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export async function loadInputs(db, requestId) {
  const input = await unwrap(db.rpc('response_planning_inputs', { request: requestId }));
  if (!input) throw new Error('The request no longer exists.');
  return input;
}
