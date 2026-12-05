---
'@rocketh/node': patch
---

The `.d.ts` written beside a `.js` export now replaces the path's extension only: an output in a folder whose name contains `.js` (`web.js-app/out.js`) gets `web.js-app/out.d.ts` instead of failing on a `web.d.ts-app/` folder that does not exist, and a `--js` path with another extension (`out.mjs`) gets `out.d.ts` beside it instead of having its declarations written over it.
