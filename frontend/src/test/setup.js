// Node 25+ defines its own global `localStorage` (undefined unless started
// with --localstorage-file), which hides jsdom's. Point tests at jsdom's.
if (globalThis.jsdom?.window?.localStorage) {
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: globalThis.jsdom.window[name]
    })
  }
}
