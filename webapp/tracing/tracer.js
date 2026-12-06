"use strict";

const { NodeSDK } = require("@opentelemetry/sdk-node");
const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-grpc");
const { Resource } = require("@opentelemetry/resources");
const {
  SEMRESATTRS_SERVICE_NAME,
} = require("@opentelemetry/semantic-conventions");
const {
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  AlwaysOnSampler,
} = require("@opentelemetry/sdk-trace-base");
const { getNodeAutoInstrumentations } = require("@opentelemetry/auto-instrumentations-node");
const api = require("@opentelemetry/api");

// ---------------------------------------------------------------------------
// Custom sampler: 100 % for errors (decided after the fact via parent-based
// logic), 10 % ratio for everything else.  The parent-based wrapper honours
// remote parents automatically.
// ---------------------------------------------------------------------------
class ErrorAwareSampler {
  constructor() {
    this._ratioSampler = new TraceIdRatioBasedSampler(0.1);
    this._alwaysOn = new AlwaysOnSampler();
  }

  shouldSample(context, traceId, spanName, spanKind, attributes, links) {
    // If the span already carries an error indicator, always sample
    const errorAttr =
      attributes && (attributes["error"] || attributes["otel.status_code"]);
    if (errorAttr === true || errorAttr === "ERROR") {
      return this._alwaysOn.shouldSample(
        context,
        traceId,
        spanName,
        spanKind,
        attributes,
        links
      );
    }
    return this._ratioSampler.shouldSample(
      context,
      traceId,
      spanName,
      spanKind,
      attributes,
      links
    );
  }

  toString() {
    return "ErrorAwareSampler{ratio=0.1,errors=1.0}";
  }
}

// ---------------------------------------------------------------------------
// OTLP exporter — grpc endpoint from env, default localhost:4317
// ---------------------------------------------------------------------------
const collectorEndpoint =
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://localhost:4317";

const traceExporter = new OTLPTraceExporter({
  url: collectorEndpoint,
});

// ---------------------------------------------------------------------------
// SDK initialisation
// ---------------------------------------------------------------------------
const sdk = new NodeSDK({
  resource: new Resource({
    [SEMRESATTRS_SERVICE_NAME]: process.env.SERVICE_NAME || "webapp",
  }),
  traceExporter,
  sampler: new ParentBasedSampler({
    root: new ErrorAwareSampler(),
  }),
  instrumentations: [
    getNodeAutoInstrumentations({
      // Only enable the instrumentations we care about
      "@opentelemetry/instrumentation-http": { enabled: true },
      "@opentelemetry/instrumentation-express": { enabled: true },
      "@opentelemetry/instrumentation-mysql2": { enabled: true },
      // Disable noisy / unused auto-instrumentations
      "@opentelemetry/instrumentation-fs": { enabled: false },
      "@opentelemetry/instrumentation-dns": { enabled: false },
      "@opentelemetry/instrumentation-net": { enabled: false },
    }),
  ],
});

sdk.start();

// Graceful shutdown
const shutdown = async () => {
  try {
    await sdk.shutdown();
  } catch (err) {
    console.error("OpenTelemetry SDK shutdown error", err);
  }
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

// Export a tracer instance that application code can use directly
const tracer = api.trace.getTracer(
  process.env.SERVICE_NAME || "webapp",
  "1.0.0"
);

module.exports = { tracer, sdk };
