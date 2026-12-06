"use strict";

const logger = require("../logger/logger");

// ── States ──────────────────────────────────────────────────────────────────
const STATE = {
  CLOSED: "CLOSED",
  OPEN: "OPEN",
  HALF_OPEN: "HALF_OPEN",
};

// ── Custom error ────────────────────────────────────────────────────────────
class CircuitOpenError extends Error {
  constructor(name) {
    super(`Circuit breaker "${name}" is OPEN — requests are being rejected`);
    this.name = "CircuitOpenError";
    this.circuitName = name;
  }
}

// ── Circuit Breaker ─────────────────────────────────────────────────────────
class CircuitBreaker {
  /**
   * @param {string} name
   * @param {object} [opts]
   * @param {number} [opts.failureThreshold=5]        - Absolute failure count to trip
   * @param {number} [opts.failureRateThreshold=0.5]  - Failure *rate* (0-1) to trip
   * @param {number} [opts.resetTimeout=30000]        - ms before OPEN -> HALF_OPEN
   * @param {number} [opts.bucketSize=10]             - Sliding-window size
   */
  constructor(name, opts = {}) {
    this.name = name;
    this.failureThreshold = opts.failureThreshold ?? 5;
    this.failureRateThreshold = opts.failureRateThreshold ?? 0.5;
    this.resetTimeout = opts.resetTimeout ?? 30000;
    this.bucketSize = opts.bucketSize ?? 10;

    this._state = STATE.CLOSED;
    this._window = [];              // sliding window of booleans (true=success, false=fail)
    this._failureCount = 0;
    this._lastFailureTime = null;
    this._openedAt = null;
    this._halfOpenInFlight = false;
  }

  // ── Public getters ──────────────────────────────────────────────────────
  get state() {
    // Lazily transition OPEN -> HALF_OPEN if reset timeout elapsed
    if (this._state === STATE.OPEN && this._openedAt) {
      if (Date.now() - this._openedAt >= this.resetTimeout) {
        this._transitionTo(STATE.HALF_OPEN);
      }
    }
    return this._state;
  }

  get failureCount() {
    return this._failureCount;
  }

  get lastFailureTime() {
    return this._lastFailureTime;
  }

  // ── Core execute wrapper ────────────────────────────────────────────────
  /**
   * Execute a function through the circuit breaker.
   * @param {Function} fn - async or sync function to execute
   * @returns {Promise<*>} result of fn
   */
  async execute(fn) {
    const currentState = this.state; // triggers lazy OPEN->HALF_OPEN check

    if (currentState === STATE.OPEN) {
      throw new CircuitOpenError(this.name);
    }

    if (currentState === STATE.HALF_OPEN) {
      if (this._halfOpenInFlight) {
        // Only allow one probe request in HALF_OPEN
        throw new CircuitOpenError(this.name);
      }
      this._halfOpenInFlight = true;
    }

    try {
      const result = await fn();
      this._onSuccess();
      return result;
    } catch (err) {
      this._onFailure();
      throw err;
    }
  }

  // ── Internal ────────────────────────────────────────────────────────────
  _onSuccess() {
    if (this._state === STATE.HALF_OPEN) {
      // Probe succeeded — close the circuit
      this._halfOpenInFlight = false;
      this._reset();
      this._transitionTo(STATE.CLOSED);
      return;
    }

    this._recordOutcome(true);
  }

  _onFailure() {
    this._lastFailureTime = Date.now();

    if (this._state === STATE.HALF_OPEN) {
      // Probe failed — re-open
      this._halfOpenInFlight = false;
      this._transitionTo(STATE.OPEN);
      return;
    }

    this._recordOutcome(false);
    this._failureCount++;

    // Check trip conditions
    if (this._shouldTrip()) {
      this._transitionTo(STATE.OPEN);
    }
  }

  _recordOutcome(success) {
    this._window.push(success);
    if (this._window.length > this.bucketSize) {
      this._window.shift();
    }
  }

  _shouldTrip() {
    if (this._failureCount >= this.failureThreshold) {
      return true;
    }

    if (this._window.length >= this.bucketSize) {
      const failures = this._window.filter((ok) => !ok).length;
      if (failures / this._window.length > this.failureRateThreshold) {
        return true;
      }
    }

    return false;
  }

  _reset() {
    this._window = [];
    this._failureCount = 0;
    this._openedAt = null;
  }

  _transitionTo(newState) {
    const prev = this._state;
    this._state = newState;

    if (newState === STATE.OPEN) {
      this._openedAt = Date.now();
    }

    logger.info(
      { breaker: this.name, from: prev, to: newState },
      "Circuit breaker state transition"
    );
  }
}

// ── Named breakers (singletons) ─────────────────────────────────────────────
const breakers = {
  s3: new CircuitBreaker("s3"),
  clamd: new CircuitBreaker("clamd"),
  database: new CircuitBreaker("database"),
};

module.exports = {
  CircuitBreaker,
  CircuitOpenError,
  STATE,
  breakers,
};
