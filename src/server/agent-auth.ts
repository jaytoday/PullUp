import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { agentHandoffs, apiKeys } from "@/lib/db/schema";

const HANDOFF_TTL_MS = 15 * 60 * 1000;

export type ApiKeyScope = "read" | "config:write";
export const DEFAULT_AGENT_SCOPES: ApiKeyScope[] = ["read", "config:write"];

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function randomSecret(prefix: string): string {
  return `${prefix}${randomBytes(24).toString("base64url")}`;
}

export interface CreatedHandoff {
  id: string;
  token: string;
  kind: "setup" | "configure";
  expiresAt: string;
}

export async function createAgentHandoff(
  userId: string,
  kind: "setup" | "configure" = "setup",
): Promise<CreatedHandoff> {
  const id = randomUUID();
  const token = randomSecret("pu_tok_");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + HANDOFF_TTL_MS);

  await db.insert(agentHandoffs).values({
    id,
    userId,
    kind,
    tokenHash: sha256(token),
    expiresAt,
    exchangedAt: null,
    connectedAgent: null,
    events: [],
    createdAt: now,
  });

  return { id, token, kind, expiresAt: expiresAt.toISOString() };
}

export interface HandoffStatus {
  id: string;
  kind: "setup" | "configure";
  connected: boolean;
  connectedAt: string | null;
  connectedAgent: string | null;
  expired: boolean;
  events: Array<{ at: string; step: string; detail: string }>;
}

export async function getAgentHandoffStatus(id: string, userId: string): Promise<HandoffStatus | null> {
  const [row] = await db
    .select()
    .from(agentHandoffs)
    .where(and(eq(agentHandoffs.id, id), eq(agentHandoffs.userId, userId)));
  if (!row) return null;
  const expired = !row.exchangedAt && row.expiresAt.getTime() < Date.now();
  return {
    id: row.id,
    kind: row.kind,
    connected: Boolean(row.exchangedAt),
    connectedAt: row.exchangedAt ? row.exchangedAt.toISOString() : null,
    connectedAgent: row.connectedAgent,
    expired,
    events: row.events,
  };
}

export class HandoffExchangeError extends Error {
  readonly status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

/**
 * Exchange a single-use 15-minute setup token (`Authorization: Bearer pu_tok_...`)
 * for a scoped PullUp API key (`pullup_...`).
 */
export async function exchangeHandoffToken(
  authHeader: string,
  opts: { agent?: string; label?: string } = {},
): Promise<{ apiKey: string; prefix: string; scopes: ApiKeyScope[]; handoffId: string }> {
  const match = authHeader.trim().match(/^Bearer\s+(pu_tok_[A-Za-z0-9_-]+)$/i);
  if (!match?.[1]) {
    throw new HandoffExchangeError("Missing or malformed setup token. Send Authorization: Bearer pu_tok_...", 401);
  }
  const token = match[1];
  const [handoff] = await db.select().from(agentHandoffs).where(eq(agentHandoffs.tokenHash, sha256(token)));
  if (!handoff) {
    throw new HandoffExchangeError("Setup token not recognized.", 401);
  }
  if (handoff.exchangedAt) {
    throw new HandoffExchangeError("This setup token has already been used.", 409);
  }
  if (handoff.expiresAt.getTime() < Date.now()) {
    throw new HandoffExchangeError("This setup token expired after 15 minutes. Generate a fresh prompt in PullUp.", 410);
  }

  const now = new Date();
  const apiKey = randomSecret("pullup_");
  const prefix = apiKey.slice(0, 14);
  const agentName = opts.agent?.trim() || "coding-agent";
  const label = opts.label?.trim() || `Coding agent (${agentName})`;

  await db.insert(apiKeys).values({
    id: randomUUID(),
    userId: handoff.userId,
    label,
    prefix,
    keyHash: sha256(apiKey),
    scopes: DEFAULT_AGENT_SCOPES,
    createdAt: now,
    lastUsedAt: null,
    revokedAt: null,
  });

  const nextEvents = [
    ...handoff.events,
    { at: now.toISOString(), step: "connected", detail: `Exchanged setup token for scoped key (${prefix}…)` },
  ];

  await db
    .update(agentHandoffs)
    .set({ exchangedAt: now, connectedAgent: agentName, events: nextEvents })
    .where(eq(agentHandoffs.id, handoff.id));

  return { apiKey, prefix, scopes: DEFAULT_AGENT_SCOPES, handoffId: handoff.id };
}

export interface AuthenticatedAgent {
  keyId: string;
  userId: string;
  scopes: ApiKeyScope[];
}

/** Verify `Authorization: Bearer pullup_...` on `/api/v1/*` requests. */
export async function authenticateApiKey(
  request: Request,
  requiredScope: ApiKeyScope = "read",
): Promise<AuthenticatedAgent | null> {
  const header = request.headers.get("authorization") ?? "";
  const match = header.trim().match(/^Bearer\s+(pullup_[A-Za-z0-9_-]+)$/i);
  if (!match?.[1]) return null;
  const [row] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, sha256(match[1])), isNull(apiKeys.revokedAt)));
  if (!row) return null;
  if (!row.scopes.includes(requiredScope)) return null;
  await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id));
  return { keyId: row.id, userId: row.userId, scopes: row.scopes };
}

export async function listApiKeysForUser(userId: string) {
  const rows = await db
    .select({
      id: apiKeys.id,
      label: apiKeys.label,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));

  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    prefix: r.prefix,
    scopes: r.scopes,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
  }));
}

export async function revokeApiKeyForUser(id: string, userId: string): Promise<boolean> {
  const [existing] = await db
    .select({ id: apiKeys.id })
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)));
  if (!existing) return false;
  await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, id));
  return true;
}
