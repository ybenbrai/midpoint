// Right after an update, a browser can hold a page whose files are already replaced. Loads the page again instead of staying black.
addEventListener('error', function (e) {
  var tag = e.target && e.target.tagName;
  if (tag !== 'SCRIPT' && !(tag === 'LINK' && e.target.rel === 'stylesheet')) return;
  var tries = 0;
  try { tries = Number(sessionStorage.getItem('reloads') || 0); sessionStorage.setItem('reloads', tries + 1); } catch (_) { return; }
  if (tries < 4) setTimeout(function () { location.reload(); }, 1500 * (tries + 1));
}, true);
addEventListener('load', function () {
  setTimeout(function () { if (document.getElementById('root').childElementCount) try { sessionStorage.removeItem('reloads'); } catch (_) {} }, 3000);
});
