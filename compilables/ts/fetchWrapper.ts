interface CartAddLineItem {
  id?: number;
  product_id?: number;
  variant_id?: number;
  quantity?: number;
  title?: string;
  price?: number;
  [key: string]: unknown;
}

interface CartAddEventDetail {
  url: string;
  method: string;
  items: CartAddLineItem[];
  rawResponse: unknown;
}

type CartAddListener = (detail: CartAddEventDetail) => void;

interface FetchWrapperAPI {
  isInstalled: () => boolean;
  onCartAdd: (listener: CartAddListener) => () => void;
  offCartAdd: (listener: CartAddListener) => void;
}

interface Window {
  FetchWrapper?: FetchWrapperAPI;
}

(function () {
  const CART_ADD_PATH_REGEX = /\/cart\/add(?:\.js)?$/i;
  const CART_ADD_CUSTOM_EVENT = 'custom:cart:add';

  const listeners: CartAddListener[] = [];
  let installed = false;

  /**
   * Safely extracts the request URL string without modifying fetch input.
   */
  function extractUrlString(input: RequestInfo | URL): string {
    try {
      if (typeof input === 'string') {
        return input;
      }
      if (typeof Request !== 'undefined' && input instanceof Request) {
        return input.url;
      }
      if (typeof URL !== 'undefined' && input instanceof URL) {
        return input.href;
      }
      if (input && typeof (input as { url?: unknown }).url === 'string') {
        return (input as { url: string }).url;
      }
    } catch (_err) {
      // Ignore inspection errors.
    }
    return '';
  }

  /**
   * Safely resolves the HTTP method without modifying fetch arguments.
   */
  function extractMethod(input: RequestInfo | URL, init?: RequestInit): string {
    try {
      if (init && typeof init.method === 'string' && init.method.length > 0) {
        return init.method.toUpperCase();
      }
      if (typeof Request !== 'undefined' && input instanceof Request && typeof input.method === 'string') {
        return input.method.toUpperCase();
      }
    } catch (_err) {
      // Ignore inspection errors.
    }
    return 'GET';
  }

  /**
   * Returns true if the URL targets Shopify's /cart/add or /cart/add.js endpoint.
   */
  function isCartAddUrl(urlStr: string): boolean {
    if (!urlStr) {
      return false;
    }
    try {
      const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'https://localhost';
      const parsed = new URL(urlStr, origin);
      return CART_ADD_PATH_REGEX.test(parsed.pathname);
    } catch (_err) {
      const pathOnly = urlStr.split('?')[0].split('#')[0];
      return CART_ADD_PATH_REGEX.test(pathOnly);
    }
  }

  /**
   * Normalizes Shopify /cart/add.js JSON responses into an array of line items.
   */
  function normalizeCartAddItems(payload: unknown): CartAddLineItem[] {
    if (typeof payload !== 'object' || payload === null) {
      return [];
    }
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.items)) {
      return record.items.filter(function (item): item is CartAddLineItem {
        return typeof item === 'object' && item !== null;
      });
    }
    if (record.id !== undefined || record.variant_id !== undefined || record.product_id !== undefined) {
      return [record as CartAddLineItem];
    }
    return [];
  }

  /**
   * Forwards cart additions to ProductTracking.trackCart, notifies callbacks, and dispatches a CustomEvent safely.
   */
  function notifyCartAdd(detail: CartAddEventDetail): void {
    try {
      const tracker =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                ProductTracking?: { trackCart?: (items: CartAddLineItem[]) => unknown };
              }
            ).ProductTracking
          : undefined;
      if (tracker && typeof tracker.trackCart === 'function') {
        tracker.trackCart(detail.items);
      }
    } catch (err) {
      console.warn('[FetchWrapper] trackCart error caught:', err);
    }

    const snapshot = listeners.slice();
    for (let i = 0; i < snapshot.length; i += 1) {
      try {
        snapshot[i](detail);
      } catch (err) {
        console.warn('[FetchWrapper] Listener error caught:', err);
      }
    }

    try {
      if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
        document.dispatchEvent(new CustomEvent(CART_ADD_CUSTOM_EVENT, { detail }));
      }
    } catch (_err) {
      // Ignore event dispatch failures.
    }
  }

  /**
   * Clones and reads a /cart/add response strictly read-only without affecting the caller.
   */
  function inspectCartAddResponse(response: Response, url: string, method: string): void {
    try {
      if (!response || !response.ok || typeof response.clone !== 'function') {
        return;
      }

      const cloned = response.clone();
      cloned
        .text()
        .then(function (rawText) {
          if (!rawText) {
            return;
          }
          const parsed: unknown = JSON.parse(rawText);
          if (
            typeof parsed === 'object' &&
            parsed !== null &&
            (parsed as Record<string, unknown>).status === 422
          ) {
            return;
          }

          notifyCartAdd({
            url,
            method,
            items: normalizeCartAddItems(parsed),
            rawResponse: parsed,
          });
        })
        .catch(function (_err) {
          // Swallow read/parse errors so the original fetch is never affected.
        });
    } catch (_err) {
      // Swallow clone errors so the original fetch is never affected.
    }
  }

  /**
   * Installs the read-only window.fetch wrapper if not already installed.
   */
  function installFetchWrapper(): void {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
      return;
    }

    const currentFetch = window.fetch as typeof window.fetch & { __customFetchWrapped?: boolean };
    if (installed || currentFetch.__customFetchWrapped) {
      installed = true;
      return;
    }

    const originalFetch = window.fetch;

    const wrappedFetch = function (
      ...args: Parameters<typeof fetch>
    ): ReturnType<typeof fetch> {
      // Always execute the real fetch with the exact unmodified arguments.
      const fetchPromise = originalFetch.apply(window, args);

      try {
        const input = args[0];
        const init = args[1];
        const url = extractUrlString(input);

        if (isCartAddUrl(url)) {
          const method = extractMethod(input, init);
          if (method === 'POST') {
            fetchPromise
              .then(function (response) {
                inspectCartAddResponse(response, url, method);
              })
              .catch(function (_err) {
                // Original caller handles any fetch rejection directly.
              });
          }
        }
      } catch (_err) {
        // Never allow wrapper inspection errors to interfere with fetch.
      }

      return fetchPromise;
    } as typeof window.fetch & { __customFetchWrapped?: boolean };

    try {
      wrappedFetch.__customFetchWrapped = true;
      window.fetch = wrappedFetch;
      installed = true;
    } catch (_err) {
      // Restore/leave original fetch untouched if assignment fails.
      installed = false;
    }
  }

  function onCartAdd(listener: CartAddListener): () => void {
    if (typeof listener === 'function' && !listeners.includes(listener)) {
      listeners.push(listener);
    }
    return function () {
      offCartAdd(listener);
    };
  }

  function offCartAdd(listener: CartAddListener): void {
    const idx = listeners.indexOf(listener);
    if (idx !== -1) {
      listeners.splice(idx, 1);
    }
  }

  installFetchWrapper();

  if (typeof window !== 'undefined') {
    window.FetchWrapper = {
      isInstalled: function () {
        return installed;
      },
      onCartAdd,
      offCartAdd,
    };
  }
})();
