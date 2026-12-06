#!/usr/bin/env node
/**
 * Marker Writer — RPO Measurement Harness
 *
 * Uploads one file and creates a job every second with a sequence number.
 * Records timestamps for RPO measurement during DR failover testing.
 *
 * Usage:
 *   node marker-writer.js
 *
 * Environment:
 *   BASE_URL       — API base URL (default: http://localhost:8081)
 *   API_KEY        — Authentication bearer token
 *   TENANT_ID      — Tenant ID for requests
 *   DURATION_S     — How long to run in seconds (default: 300)
 *   OUTPUT_FILE    — CSV output file (default: marker-results.csv)
 */

"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const BASE_URL = process.env.BASE_URL || "http://localhost:8081";
const API_KEY = process.env.API_KEY || "";
const TENANT_ID = process.env.TENANT_ID || "default";
const DURATION_S = parseInt(process.env.DURATION_S, 10) || 300;
const OUTPUT_FILE = process.env.OUTPUT_FILE || "marker-results.csv";

const results = [];
let sequence = 0;
let running = true;

function request(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE_URL);
    const lib = url.protocol === "https:" ? https : http;

    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
        "X-Tenant-Id": TENANT_ID,
      },
      timeout: 10000,
    };

    if (body) {
      const data = JSON.stringify(body);
      options.headers["Content-Length"] = Buffer.byteLength(data);
    }

    const req = lib.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: data,
        });
      });
    });

    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Request timeout"));
    });

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function writeMarker(seq) {
  const sendTime = Date.now();
  const sendIso = new Date(sendTime).toISOString();

  try {
    // Create a job (which triggers an upload + processing pipeline)
    const response = await request("POST", "/v2/uploads", {
      filename: `marker-${seq}.txt`,
      content_type: "text/plain",
      metadata: {
        marker_sequence: seq,
        marker_timestamp: sendIso,
        purpose: "rpo_measurement",
      },
    });

    const ackTime = Date.now();
    const latencyMs = ackTime - sendTime;

    const record = {
      sequence: seq,
      send_time: sendIso,
      ack_time: new Date(ackTime).toISOString(),
      latency_ms: latencyMs,
      http_status: response.status,
      region: response.headers["x-region"] || "unknown",
      success: response.status >= 200 && response.status < 300,
    };

    results.push(record);

    const statusIcon = record.success ? "OK" : "FAIL";
    console.log(
      `[${statusIcon}] seq=${seq} status=${response.status} latency=${latencyMs}ms region=${record.region}`
    );

    return record;
  } catch (err) {
    const record = {
      sequence: seq,
      send_time: sendIso,
      ack_time: new Date().toISOString(),
      latency_ms: Date.now() - sendTime,
      http_status: 0,
      region: "error",
      success: false,
      error: err.message,
    };

    results.push(record);
    console.log(`[ERR] seq=${seq} error=${err.message}`);
    return record;
  }
}

function writeResults() {
  const header = "sequence,send_time,ack_time,latency_ms,http_status,region,success,error\n";
  const rows = results
    .map(
      (r) =>
        `${r.sequence},${r.send_time},${r.ack_time},${r.latency_ms},${r.http_status},${r.region},${r.success},${r.error || ""}`
    )
    .join("\n");

  fs.writeFileSync(OUTPUT_FILE, header + rows + "\n");
  console.log(`\nResults written to ${OUTPUT_FILE}`);

  // Summary
  const successful = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;
  const latencies = results.filter((r) => r.success).map((r) => r.latency_ms);
  const avgLatency = latencies.length
    ? (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1)
    : 0;
  const p99Latency = latencies.length
    ? latencies.sort((a, b) => a - b)[Math.floor(latencies.length * 0.99)]
    : 0;

  console.log("\n=== MARKER WRITER SUMMARY ===");
  console.log(`Total markers:  ${results.length}`);
  console.log(`Successful:     ${successful}`);
  console.log(`Failed:         ${failed}`);
  console.log(`Avg latency:    ${avgLatency}ms`);
  console.log(`P99 latency:    ${p99Latency}ms`);

  // Find the last successful marker (RPO indicator)
  const lastSuccess = results
    .filter((r) => r.success)
    .sort((a, b) => b.sequence - a.sequence)[0];

  if (lastSuccess) {
    console.log(
      `Last success:   seq=${lastSuccess.sequence} at ${lastSuccess.send_time}`
    );
  }
}

async function main() {
  console.log("=== MARKER WRITER STARTED ===");
  console.log(`Target:    ${BASE_URL}`);
  console.log(`Duration:  ${DURATION_S}s`);
  console.log(`Output:    ${OUTPUT_FILE}`);
  console.log("");

  const endTime = Date.now() + DURATION_S * 1000;

  while (running && Date.now() < endTime) {
    sequence++;
    await writeMarker(sequence);

    // Wait until next second boundary
    const elapsed = Date.now() % 1000;
    if (elapsed < 1000 && running) {
      await new Promise((r) => setTimeout(r, 1000 - elapsed));
    }
  }

  writeResults();
}

process.on("SIGINT", () => {
  console.log("\nInterrupted — writing results...");
  running = false;
});

process.on("SIGTERM", () => {
  running = false;
});

main().catch((err) => {
  console.error("Fatal error:", err);
  writeResults();
  process.exit(1);
});
