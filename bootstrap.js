import { inject } from '@vercel/analytics';
import { showPortfolioFallback } from './fallback.js';

inject();

// If WebGL or the 3D bundle fails, offer the portfolio itself as a plain page.
const status = document.querySelector('#scene-status');
const showFallback = () => showPortfolioFallback('The arcade is unavailable.');
document.querySelector('#c').addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  showFallback();
});
document.querySelector('#c').addEventListener('webglcontextrestored', () => {
  status.hidden = true;
});
async function startArcade() {
  // Check before importing main.js, which starts the cabinet's asset request.
  if (!document.querySelector('#c').getContext('webgl2', { powerPreference: 'low-power' })) {
    throw new Error('WebGL 2 is unavailable');
  }
  await import('./main.js');
}
startArcade().catch((error) => {
  showFallback();
  console.error('Could not start the arcade:', error);
});
