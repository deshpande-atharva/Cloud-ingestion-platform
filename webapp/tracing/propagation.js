"use strict";

const api = require("@opentelemetry/api");
const {
  W3CTraceContextPropagator,
} = require("@opentelemetry/core");

const propagator = new W3CTraceContextPropagator();

// ---------------------------------------------------------------------------
// Extract W3C traceparent from incoming SQS / SNS messages
// ---------------------------------------------------------------------------

/**
 * Extracts a context from a carrier object that may contain a `traceparent`
 * field.  Works with:
 *   - SQS message attributes  (MessageAttributes.traceparent.StringValue)
 *   - SNS message attributes  (MessageAttributes.traceparent.Value)
 *   - Plain objects            ({ traceparent: "00-..." })
 *
 * Returns the extracted OTel context (or ROOT_CONTEXT if nothing found).
 */
function extractTraceContext(message) {
  let carrier = {};

  if (!message) {
    return api.ROOT_CONTEXT;
  }

  // SQS MessageAttributes format
  if (
    message.MessageAttributes &&
    message.MessageAttributes.traceparent
  ) {
    const attr = message.MessageAttributes.traceparent;
    carrier.traceparent = attr.StringValue || attr.Value || attr.stringValue;
  }
  // SNS nested inside SQS (the Body is a JSON-encoded SNS notification)
  else if (typeof message.Body === "string") {
    try {
      const body = JSON.parse(message.Body);
      if (
        body.MessageAttributes &&
        body.MessageAttributes.traceparent
      ) {
        const attr = body.MessageAttributes.traceparent;
        carrier.traceparent = attr.Value || attr.StringValue;
      }
    } catch (_ignored) {
      // Not JSON — skip
    }
  }
  // Plain object (e.g. deserialized outbox record)
  else if (message.traceparent) {
    carrier.traceparent = message.traceparent;
  }

  return propagator.extract(api.ROOT_CONTEXT, carrier, api.defaultTextMapGetter);
}

/**
 * Start a child span under a context extracted from a message.
 *
 * Usage:
 *   const { span, ctx } = startSpanFromMessage(tracer, 'process-job', sqsMsg);
 *   api.context.with(ctx, async () => { ... span.end(); });
 */
function startSpanFromMessage(tracer, spanName, message, attributes = {}) {
  const parentCtx = extractTraceContext(message);
  const span = tracer.startSpan(
    spanName,
    { attributes },
    parentCtx
  );
  const ctx = api.trace.setSpan(parentCtx, span);
  return { span, ctx };
}

// ---------------------------------------------------------------------------
// Inject W3C traceparent into outgoing records
// ---------------------------------------------------------------------------

/**
 * Injects the current active traceparent into an outbox record (plain object).
 * Mutates the object by adding a `traceparent` field.
 *
 * @param {object} record - The outbox row / message payload to enrich.
 * @param {import("@opentelemetry/api").Context} [context] - Optional context;
 *   defaults to the current active context.
 * @returns {object} The same record, with `traceparent` set.
 */
function injectTraceContext(record, context) {
  const ctx = context || api.context.active();
  const carrier = {};
  propagator.inject(ctx, carrier, api.defaultTextMapSetter);
  if (carrier.traceparent) {
    record.traceparent = carrier.traceparent;
  }
  return record;
}

/**
 * Returns SNS MessageAttributes containing the W3C traceparent for the
 * currently active span (or the supplied context).
 *
 * Usage:
 *   const attrs = snsTraceAttributes();
 *   await sns.publish({ ..., MessageAttributes: { ...attrs } }).promise();
 */
function snsTraceAttributes(context) {
  const ctx = context || api.context.active();
  const carrier = {};
  propagator.inject(ctx, carrier, api.defaultTextMapSetter);
  if (!carrier.traceparent) {
    return {};
  }
  return {
    traceparent: {
      DataType: "String",
      StringValue: carrier.traceparent,
    },
  };
}

module.exports = {
  extractTraceContext,
  startSpanFromMessage,
  injectTraceContext,
  snsTraceAttributes,
};
