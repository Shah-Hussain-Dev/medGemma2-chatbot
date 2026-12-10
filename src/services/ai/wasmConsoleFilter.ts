let installed = false;

const LITERT_INFO_PREFIX = /^(INFO:\s*\[[^\]]+\]|I\d{4}\s+\d{2}:\d{2}:\d{2})/;
const LITERT_WARNING_PREFIX = /^(WARNING:\s*\[[^\]]+\]|W\d{4}\s+\d{2}:\d{2}:\d{2})/;

/**
 * Emscripten binds `console.error` for C++ stderr when loading `@litert-lm/core` WASM,
 * causing normal LiteRT startup `INFO: [...]` messages to appear as console errors.
 * Installing this filter before WASM initialization routes informational C++ logs
 * to `console.info` / `console.warn` while keeping all genuine errors on `console.error`.
 */
export function installLiteRtConsoleFilter(): void {
  if (installed || typeof window === 'undefined' || typeof console === 'undefined') {
    return;
  }
  installed = true;

  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);
  const originalInfo = console.info.bind(console);

  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === 'string') {
      const trimmed = first.trimStart();
      if (LITERT_INFO_PREFIX.test(trimmed)) {
        originalInfo(...args);
        return;
      }
      if (LITERT_WARNING_PREFIX.test(trimmed)) {
        originalWarn(...args);
        return;
      }
    }
    originalError(...args);
  };
}
