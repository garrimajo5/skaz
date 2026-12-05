(() => {
  if (typeof AbortSignal.timeout !== 'function') {
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true,
      writable: true,
      value(milliseconds) {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new DOMException('The operation timed out', 'TimeoutError')), milliseconds);
        return controller.signal;
      },
    });
  }

  if (typeof AbortSignal.any !== 'function') {
    const isAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted').get;
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true,
      writable: true,
      value(signals) {
        const inputs = [...signals];
        let firstAborted;
        for (const signal of inputs) {
          if (isAborted.call(signal) && !firstAborted) firstAborted = signal;
        }

        const controller = new AbortController();
        if (firstAborted) {
          controller.abort(firstAborted.reason);
          return controller.signal;
        }

        const propagate = event => {
          const source = event.currentTarget;
          if (!isAborted.call(source)) return;
          for (const signal of inputs) signal.removeEventListener('abort', propagate);
          controller.abort(source.reason);
        };
        for (const signal of inputs) signal.addEventListener('abort', propagate);
        return controller.signal;
      },
    });
  }

  if (typeof globalThis.structuredClone !== 'function') {
    // Character and campaign state contain plain records and arrays from JSON.
    function cloneState(value, seen = new WeakMap()) {
      if (typeof value === 'function' || typeof value === 'symbol') {
        throw new DOMException('Unsupported state value', 'DataCloneError');
      }
      if (value === null || typeof value !== 'object') return value;
      if (seen.has(value)) return seen.get(value);
      const array = Array.isArray(value);
      const prototype = Object.getPrototypeOf(value);
      if (!array && prototype !== Object.prototype && prototype !== null) {
        throw new DOMException('Unsupported state record', 'DataCloneError');
      }
      const copy = array ? new Array(value.length) : {};
      seen.set(value, copy);
      for (const key of Object.keys(value)) {
        Object.defineProperty(copy, key, {
          value: cloneState(value[key], seen), writable: true, enumerable: true, configurable: true,
        });
      }
      return copy;
    }

    Object.defineProperty(globalThis, 'structuredClone', {
      configurable: true, writable: true, value: data => cloneState(data),
    });
  }
})();
