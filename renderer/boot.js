'use strict';
// First script on the page. The first frame waits for the real fonts (a few milliseconds: they are local files), or 400 ms at
// most, so text never re-flows and moves things after the page is shown.
(function () { const show = () => document.documentElement.classList.remove('fonts-wait'); setTimeout(show, 400); if (document.fonts) document.fonts.ready.then(show, show); else show(); })();
