// Off the page's own thread: fetch a year, work out its ground, hand the arrays back.
import { readYear, buffersOf } from './year.js';
import { setSun } from './build.js';

self.onmessage = async (message) => {
  const { id, base, year, block, sun } = message.data;
  try {
    if (sun) setSun(sun);
    const ready = await readYear(base, year, block);
    self.postMessage({ id, ready }, buffersOf(ready));
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error) });
  }
};
