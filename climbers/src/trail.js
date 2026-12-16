// What the Trail object (index.js) knows and counts, apart from the runtime, so it can be tested in Node.

export const CAMPS = 12;           // camp numbers accepted (the mountain has seven)
export const CROWD = 400;          // connections the mountain holds at once
export const SAYS = 30;            // messages a connection may send a minute, before it is let go
export const SETTLE = 800;         // ms the counts gather before they go out, so a burst of moves sends one update

// A message from the page: the camp it rests at, or null. Anything else is not a move.
export function readMove(text) {
  if (typeof text !== 'string' || text.length > 64) return undefined;
  let data;
  try { data = JSON.parse(text); } catch { return undefined; }
  if (!data || typeof data !== 'object' || Object.keys(data).length !== 1 || !('at' in data)) return undefined;
  const at = data.at;
  return at === null || (Number.isInteger(at) && at >= 0 && at < CAMPS) ? at : undefined;
}

// How many rest at each camp, from what each connection last said.
export function tally(places) {
  const here = {};
  for (const at of places) if (Number.isInteger(at)) here[at] = (here[at] || 0) + 1;
  return here;
}
