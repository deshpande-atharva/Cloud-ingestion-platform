"use strict";

const logger = require("../logger/logger");

// ── Custom error ────────────────────────────────────────────────────────────
class BulkheadFullError extends Error {
  constructor(name, maxConcurrent, maxQueue) {
    super(
      `Bulkhead "${name}" is full — ${maxConcurrent} running, ${maxQueue} queued`
    );
    this.name = "BulkheadFullError";
    this.bulkheadName = name;
  }
}

// ── Bulkhead ────────────────────────────────────────────────────────────────
class Bulkhead {
  /**
   * @param {string} name
   * @param {object} [opts]
   * @param {number} [opts.maxConcurrent=10]
   * @param {number} [opts.maxQueue=100]
   */
  constructor(name, opts = {}) {
    this.name = name;
    this.maxConcurrent = opts.maxConcurrent ?? 10;
    this.maxQueue = opts.maxQueue ?? 100;

    this._running = 0;
    this._queue = [];
    this._rejectionCount = 0;
  }

  // ── Public getters ──────────────────────────────────────────────────────
  get running() {
    return this._running;
  }

  get queueLength() {
    return this._queue.length;
  }

  get rejectionCount() {
    return this._rejectionCount;
  }

  // ── Core execute wrapper ────────────────────────────────────────────────
  /**
   * Execute a function within the bulkhead concurrency limit.
   * @param {Function} fn - async or sync function
   * @returns {Promise<*>}
   */
  execute(fn) {
    return new Promise((resolve, reject) => {
      const task = { fn, resolve, reject };

      if (this._running < this.maxConcurrent) {
        this._run(task);
      } else if (this._queue.length < this.maxQueue) {
        this._queue.push(task);
      } else {
        this._rejectionCount++;
        logger.warn(
          {
            bulkhead: this.name,
            running: this._running,
            queued: this._queue.length,
            rejections: this._rejectionCount,
          },
          "Bulkhead full — rejecting request"
        );
        reject(new BulkheadFullError(this.name, this.maxConcurrent, this.maxQueue));
      }
    });
  }

  // ── Internal ────────────────────────────────────────────────────────────
  async _run(task) {
    this._running++;
    try {
      const result = await task.fn();
      task.resolve(result);
    } catch (err) {
      task.reject(err);
    } finally {
      this._running--;
      this._dequeue();
    }
  }

  _dequeue() {
    if (this._queue.length > 0 && this._running < this.maxConcurrent) {
      const next = this._queue.shift();
      this._run(next);
    }
  }
}

module.exports = { Bulkhead, BulkheadFullError };
