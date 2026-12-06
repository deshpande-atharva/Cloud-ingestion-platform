# ADR-05: RFC 9457 Problem+JSON Errors

## Status

Accepted

## Context

The API currently returns errors in ad-hoc JSON formats that vary across endpoints. Clients must handle different error shapes depending on which endpoint they call, complicating error handling logic and increasing integration time. Automated tooling (API gateways, client generators) cannot reliably parse error responses. There is no standard way to include machine-readable error codes alongside human-readable messages.

We evaluated custom error envelope formats, Google API error format, and RFC 9457 (formerly RFC 7807) Problem Details for HTTP APIs. Custom formats perpetuate the inconsistency problem. The Google format is not an IETF standard. RFC 9457 is a mature, widely-adopted standard with broad tooling support.

## Decision

All API error responses use the `application/problem+json` media type as defined in RFC 9457. Every error response body includes these members:

- **type**: A URI reference identifying the error type, namespaced under our API domain (e.g., `https://api.example.com/problems/validation-error`). Defaults to `about:blank` for standard HTTP semantics.
- **title**: A short human-readable summary of the problem type (does not change between occurrences).
- **status**: The HTTP status code.
- **detail**: A human-readable explanation specific to this occurrence.
- **instance**: A URI reference identifying this specific occurrence (request trace ID).

Extension members are permitted for domain-specific data (e.g., `errors` array for validation failures with per-field detail, `retryAfter` for rate-limited responses).

The OpenAPI specification documents all error responses with `application/problem+json` schemas. A shared middleware module formats all unhandled exceptions into Problem+JSON.

## Consequences

- **Positive**: Consistent, standards-compliant error format across all endpoints simplifies client integration.
- **Positive**: Machine-readable `type` URIs enable automated error routing and monitoring dashboards.
- **Positive**: Extension members provide flexibility without breaking the standard envelope.
- **Negative**: Existing clients consuming the old error format must be migrated. We will support the legacy format behind a versioned content-type negotiation during the transition period.
- **Negative**: Developers must learn the RFC 9457 structure, though it is straightforward.
