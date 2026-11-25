// When the 3D arcade cannot run, offer the portfolio itself as a plain page.
export function showPortfolioFallback(message) {
  const status = document.querySelector('#scene-status');
  const link = document.createElement('a');
  link.href = '/arcadescreen.html';
  link.textContent = 'Open the portfolio';
  status.replaceChildren(`${message} `, link, ' to explore my work.');
  status.hidden = false;
}
