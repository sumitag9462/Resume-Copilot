// One active process owns each execution. Cross-process deployments need a
// shared lease and a persistence fence before scaling generation horizontally.
class ActiveRuns {
  constructor({ limit = 64, timeoutMs = 90000 } = {}) {
    this.entries = new Map();
    this.limit = limit;
    this.timeoutMs = timeoutMs;
  }
  run(key, execute) {
    const existing = this.entries.get(key);
    if (existing) return { promise: existing, joined: true };
    if (this.entries.size >= this.limit) throw Object.assign(new Error('Generation capacity reached.'), {statusCode:503});
    const controller = new AbortController();
    let timer;
    const expiry = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = Object.assign(new Error('Generation deadline exceeded.'), { statusCode:504 });
        controller.abort(error);
        reject(error);
      }, this.timeoutMs);
      timer.unref?.();
    });
    const work = Promise.resolve().then(() => execute(controller.signal));
    // Prevent late post-timeout rejections from surfacing as unhandledRejection.
    work.catch(() => {});
    const promise = Promise.race([work, expiry]).finally(() => {
      clearTimeout(timer);
      if (this.entries.get(key) === promise) this.entries.delete(key);
    });
    this.entries.set(key,promise);
    return { promise, joined:false };
  }
}
module.exports = ActiveRuns;
