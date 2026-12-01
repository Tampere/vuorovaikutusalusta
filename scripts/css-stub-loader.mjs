// Node module loader hook: replaces any imported .css file with an empty module.
// @tampere/treds imports its theme CSS at module load, which Node cannot handle.
export async function load(url, context, nextLoad) {
  if (url.endsWith('.css')) {
    return { format: 'module', source: '', shortCircuit: true };
  }
  return nextLoad(url, context);
}
