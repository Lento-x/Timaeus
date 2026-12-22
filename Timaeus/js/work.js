/* The generator owns the calculation. A caller chooses when it must yield. */
(function (global) {
  'use strict';
  const MF = global.MF || (global.MF = {});

  function finish(steps) {
    let step;
    do step = steps.next(); while (!step.done);
    return step.value;
  }

  // Publish the first slice promptly, then do as much work as fits in
  // about one frame at 120 Hz. Let input and painting run between slices.
  async function inSlices(steps, current, progress, publish = value => value) {
    let first = true;
    while (current()) {
      const until = performance.now() + 7;
      let step;
      do {
        step = steps.next();
        // Some iterators commit on their last step. Publish that receipt even
        // though the commit has advanced the document version.
        if (step.done) return publish(step.value);
      } while (!first && performance.now() < until);
      first = false;
      progress?.(step.value);
      // Queue a new task instead of boosting the continuation ahead of input.
      if (global.scheduler?.postTask) await global.scheduler.postTask(() => {},{priority:'background'});
      else await new Promise(resolve => setTimeout(resolve,0));
    }
    return null;
  }

  MF.work = Object.freeze({finish,inSlices});
})(typeof window !== 'undefined' ? window : globalThis);
