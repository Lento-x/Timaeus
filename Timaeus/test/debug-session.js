'use strict';

// A background run can keep focus emulation active across all checks.
// Other callers still own a short-lived connection for their own check.
module.exports = function attach(debug) {
  if (debug.isAttached()) return () => {};
  debug.attach('1.3');
  return () => { if (debug.isAttached()) debug.detach(); };
};
