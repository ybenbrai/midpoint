/** Phones are played sideways. `narrow` is a slim browser window on a computer. */
export const SIZES = { phone: [844, 390], small: [640, 360], narrow: [390, 844], desktop: [1366, 800] };

/** Pieces of the table that lie on top of each other on a phone. */
export const clashes = (page) => page.evaluate(() => {
  if (innerHeight > 520 || !document.querySelector('[data-track]') || document.querySelector('[role=dialog]')) return [];
  const pieces = ['.area-them .portrait', '.area-open', '.area-you .portrait', '.area-hand > div', '.trade-card', '.trade-all', '.pop-open', '.notice', '.track']
    .flatMap((q) => [...document.querySelectorAll(q)].map((e) => [q, e.getBoundingClientRect()]));
  const found = [];
  for (const [i, [a, x]] of pieces.entries()) for (const [b, y] of pieces.slice(i + 1)) {
    // The markers end in thin points, and the trade box is tilted.
    const slack = a === '.track' || b === '.track' ? 14 : 5;
    if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > slack && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > slack) found.push(`${a} covers ${b}`);
  }
  return found;
});
