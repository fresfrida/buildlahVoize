// Bundled to dist/extraction/inject.js and injected into the clicked tab (isolated world).
// It only defines a function; the service worker calls it once and deletes it, so nothing keeps running.
import { extractPageAsync } from "./extract";

(globalThis as { __voizeExtract?: () => Promise<unknown> }).__voizeExtract = () => extractPageAsync(document);
