# Inferint 0.31.0

Adds component diagnostics across speech, vision, Co-work, media decoding, model
residency, memory, web, tasks and desktop services. Correlation IDs connect desktop
operations to runtime work and host callbacks. Native workers report lifecycle and
output byte counts; renderer failures and startup failures are retained safely.

High-rate streams and their nested helpers use five-second summaries. Private
content and raw worker output are excluded from the new records. Dashboard exposes
logging coverage and a paginated diagnostic event reader. See [LOGGING.md](LOGGING.md)
for event meanings, storage limits and the scope of coverage.
