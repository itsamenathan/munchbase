// Lets a screen handle Back before Next.js does. Chrome runs popstate listeners on
// `window` strictly in the order they were added, ignoring `capture`, so a listener
// added by a component always runs after the router has already changed the page.
// One listener is therefore installed before hydration (src/instrumentation-client.ts)
// and hands the event to whichever interceptor is current. It is kept on `window`
// because the two callers may be bundled separately.

type Interceptor = (event: PopStateEvent) => void;

declare global {
  interface Window {
    __munchbasePopstateInterceptor?: Interceptor | null;
  }
}

export function installPopstateInterceptor() {
  window.addEventListener("popstate", (event) => window.__munchbasePopstateInterceptor?.(event));
}

/** The interceptor may call `event.stopImmediatePropagation()` to keep the current page. Returns the cleanup. */
export function interceptPopstate(interceptor: Interceptor) {
  window.__munchbasePopstateInterceptor = interceptor;
  return () => {
    if (window.__munchbasePopstateInterceptor === interceptor) window.__munchbasePopstateInterceptor = null;
  };
}
