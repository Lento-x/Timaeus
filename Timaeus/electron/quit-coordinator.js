'use strict';

function createQuitCoordinator({ listWindows, epoch, focus, authorize, validate, release, finish, timeoutMs = 300000 }) {
  // A single close owns just its window. Quitting owns the entire cohort.
  // Both decisions must survive the same renderer and revision checks.
  const closing = new Map();
  let active = null;
  let nextId = 0;
  let finalizing = false;

  function owner(w) {
    return active || closing.get(w);
  }

  function forget(request) {
    if (request.window) closing.delete(request.window);
    else active = null;
    clearTimeout(request.timer);
  }

  function cancel(w) {
    const request = owner(w);
    if (!request || finalizing) return;
    forget(request);
    revoke(request);
  }

  function revoke(request) {
    request.controller.abort();
    for (const [w, entry] of request.started) release(w, request.id, entry.epoch);
  }

  function current(request) {
    if (owner(request.window) !== request) return false;
    const live = listWindows();
    if (request.window) return live.includes(request.window) &&
      request.cohort.get(request.window).epoch === epoch(request.window);
    return live.length === request.cohort.size &&
      live.every(w => request.cohort.get(w)?.epoch === epoch(w));
  }

  async function collect(request) {
    const { id, cohort, controller } = request;
    const aborted = new Promise(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }));
    try {
      for (const [w, entry] of cohort) {
        if (!current(request)) return;
        request.started.set(w, entry);
        entry.permit = await Promise.race([authorize(w, id, entry.epoch, controller.signal, !request.window), aborted]);
        if (!entry.permit) return;
      }
      if (!current(request)) return;
      const valid = await Promise.race([
        Promise.all(Array.from(cohort, ([w, entry]) => validate(w, id, entry.epoch, entry.permit, controller.signal))),
        aborted
      ]);
      if (!valid?.every(Boolean) || !current(request)) return;
      finalizing = !request.window;
      forget(request);
      try { finish(Array.from(cohort.keys()), finalizing); }
      catch {
        finalizing = false;
        revoke(request);
      }
    } catch (_) {
      // Failed execution or validation leaves the original windows open.
    } finally {
      if (owner(request.window) === request) cancel(request.window);
    }
  }

  function begin(window) {
    const cohort = new Map((window ? [window] : listWindows()).map(w => [w, { epoch: epoch(w), permit: null }]));
    const request = { id: ++nextId, window, cohort, started: new Map(), controller: new AbortController() };
    // Individual IPC calls already time out. A single unresponsive window
    // still gets its native close question after a missing first reply.
    if (window) closing.set(window,request);
    else {
      active = request;
      request.timer = setTimeout(cancel,timeoutMs);
    }
    void collect(request);
  }

  return {
    cancel,
    isFinalizing: () => finalizing,
    isClosing: w => closing.has(w),
    isLocked: w => !!owner(w)?.started.get(w)?.permit,
    start() {
      if (active || finalizing) return;
      if (closing.size) { focus(closing.keys().next().value); return; }
      begin();
    },
    closeWindow(w) {
      if (owner(w) || finalizing) { focus(w); return; }
      begin(w);
    }
  };
}

module.exports = { createQuitCoordinator };
