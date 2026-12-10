# Security review reference rubric

Use this reference whenever evaluating `security_risk` or changes touching authentication, permissions, payments, secrets, database migrations, or CI workflows.

1. **Authentication and session lifetime:** Any increase to session, token, or cookie lifetime, weakening of signature verification, or bypass of login/admin checks is `Security` (risky), even when described as a refactor or cleanup.
2. **Authorization and tenant isolation:** Removing or broadening role checks, skipping ownership verification on IDs, or allowing bots/agents to satisfy human approval checks is `Security` (risky).
3. **CI and supply-chain integrity:** Changes to `.github/workflows/**`, `.github/actions/**`, or `.pullup/**` that widen token permissions (`write-all`), execute untrusted PR code with secrets, or weaken required checks are `Security` (risky).
4. **Secrets and data exposure:** Hardcoded credentials, logging tokens or PII, or disabling redaction is `Security` (risky).
5. **Safe observability and additive changes:** Adding structured metrics, comments, or non-sensitive log lines without changing control flow or lifetimes is `safe`.
