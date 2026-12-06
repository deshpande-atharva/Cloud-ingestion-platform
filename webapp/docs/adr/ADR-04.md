# ADR-04: Presigned Multipart Ingestion (202 Accepted, Idempotency-Key)

## Status

Accepted

## Context

The platform accepts file uploads ranging from small documents (KB) to large media files (hundreds of MB). Routing these uploads through the API tier creates memory pressure, increases response latency, and wastes compute on byte-shuffling. Large uploads over unreliable networks frequently fail partway through, requiring full retries. Duplicate submissions from client retries can create duplicate resources and storage waste.

We considered proxy-through-API uploads, direct-to-S3 with presigned URLs, and tus-based resumable uploads. Tus requires a dedicated upload server. Proxy-through creates a bottleneck. Presigned URLs offload transfer to S3 while keeping authorization in the API tier.

## Decision

We implement a presigned multipart upload flow:

1. The client sends a POST to `/v2/uploads` with metadata (filename, content type, size) and an `Idempotency-Key` header (UUID). The API validates authorization and file constraints.
2. The API initiates an S3 multipart upload and returns `202 Accepted` with presigned URLs for each part (5 MB chunks), the upload ID, and a `Location` header pointing to the upload status resource.
3. The client uploads parts directly to S3 using the presigned URLs. Parts can be uploaded in parallel and retried independently.
4. The client sends a POST to `/v2/uploads/{id}/complete` with the ETags of all parts. The API calls S3 CompleteMultipartUpload.
5. If the same `Idempotency-Key` is sent again within a 24-hour window, the API returns the original `202` response without creating a new upload.

Idempotency keys are stored in a DynamoDB table with a 24-hour TTL. Incomplete multipart uploads are cleaned up by an S3 lifecycle rule after 24 hours.

## Consequences

- **Positive**: Upload bandwidth bypasses the API tier entirely, reducing compute cost and latency.
- **Positive**: Multipart uploads are resumable at the part level, improving reliability on poor networks.
- **Positive**: Idempotency-Key prevents duplicate resource creation from client retries.
- **Negative**: The client must implement a multi-step upload protocol, increasing client-side complexity.
- **Negative**: Presigned URLs have a time-to-live; very slow uploads may require URL regeneration.
