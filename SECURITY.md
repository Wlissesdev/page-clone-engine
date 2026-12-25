# Page Clone Engine — Security baseline

## Network boundary
- The server defaults to 127.0.0.1. Keep it local unless remote access is required.
- Initial source URLs, final browser navigation and subresource destinations are checked for HTTP(S), blocked sensitive paths, and public DNS/IP destinations.
- Playwright requests reject private, loopback, link-local, reserved and non-HTTP(S) destinations. Only GET, HEAD and OPTIONS are permitted from the captured page.
- This DNS validation is defense in depth, not a hardened browser sandbox or a perfect DNS-rebinding defense. Prefer an isolated container or VM with egress rules blocking private, metadata and management ranges.
- Never mount secrets, cloud credentials, Docker sockets, SSH agents or user home folders inside the capture runtime.

## API and storage
- Localhost binding does not require an API token. If HOST is changed to a non-loopback address, PCE_API_TOKEN is mandatory and /api plus /clones require its Bearer token.
- For remote use, place a private reverse proxy in front of the app and inject the token server-side; do not put PCE_API_TOKEN in browser JavaScript.
- Treat /api and /clones as private administration endpoints; they can create/delete projects and export archives.
- Store snapshots in a dedicated directory with restricted OS permissions and disk quotas.
- Avoid capturing pages containing personal data; login/account/payment routes are rejected and password/payment fields are checked.

## Residual risks
- The Playwright browser still fetches public external resources. Isolated egress is recommended for untrusted target URLs.
- Rate limits and multi-user identity management are not implemented for local-only use.
- Captured pages are untrusted content. Do not open clones in a privileged browser profile with access to internal apps or credentials.
- Public page terms, copyright and permission still apply; do not capture pages without authorization.

## Verification
Run npm ci and npm test. The test suite checks IP range and URL classification only; it does not replace end-to-end network sandbox tests.
