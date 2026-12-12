# Security

Report a vulnerability privately to the repository owner instead of opening a
public issue. Include the affected route, the account role involved and a
minimal reproduction without real club or player data.

Security posture of the product:

- Passwords hashed with scrypt; session cookie HttpOnly, token stored hashed.
- Password recovery only by real SMTP email; the token is single-use, expires
  in one hour and is never returned to the browser.
- Rate limit on login, registration and recovery routes.
- Payment webhooks (Mercado Pago, Stripe, Pix PSP) are signature-verified
  before any payment is settled.
- Uploaded photos are validated by magic bytes and size on the server.
- Role and ownership checks on every club-scoped route.
