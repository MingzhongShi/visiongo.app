/**
 * Organizations and memberships.
 *
 * The website is the only place that knows who belongs to which organization.
 * Desktop access tokens carry the organization the user selected, so
 * VisionCloud and VisionWeb never look memberships up themselves.
 *
 * - Every user has a personal organization (users.tenant_id) that they administer.
 * - Enterprise organizations are created by a platform administrator.
 * - Members are invited by email. An email without an account joins when it signs up or
 *   signs in with that verified email; an existing account is asked and joins only when
 *   its owner accepts (the invitation row then already names the account in user_id).
 */

import type { Env, TenantSummary, User } from './types';
import { json, requireDatabase } from './reliability';
import { getSessionUser } from './auth';
import { AI_REPORT_RETRY_DELAYS, cloudApiUrl, handleCloudAccountApi, reportAiDataAuthorization, retryAiDataAuthorizationReport } from './cloudAccounts';

type MemberRole = 'admin' | 'member';
type MemberStatus = 'invited' | 'active' | 'removed';

export interface OrganizationRow {
  id: string;
  name: string;
  type: 'personal' | 'enterprise';
  status: 'active' | 'suspended';
  /** 1 when the organization lets VisionCloud use its data for AI (0007). */
  ai_data_authorized?: number;
  /** Members and pending invitations (platform administrator listing only). */
  member_count?: number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 256;

function now(): string {
  return new Date().toISOString();
}

function personalName(user: User): string {
  return user.displayName || user.email.split('@')[0];
}

async function recordEvent(env: Env, orgId: string, actor: string | null, action: string,
                           targetEmail?: string, detail?: string): Promise<void> {
  await requireDatabase(env).prepare(
    'INSERT INTO organization_events (id, org_id, actor_user_id, action, target_email, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(`evt_${crypto.randomUUID()}`, orgId, actor, action, targetEmail ?? null, detail ?? null, now()).run();
}

/** Creates the personal organization of a user who signed up before organizations existed. */
export async function ensurePersonalOrganization(env: Env, user: User): Promise<void> {
  const db = requireDatabase(env);
  const timestamp = now();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO organizations (id, name, type, status, created_by, created_at) VALUES (?, ?, 'personal', 'active', ?, ?)")
      .bind(user.tenantId, personalName(user), user.id, timestamp),
    db.prepare("INSERT OR IGNORE INTO organization_members (org_id, email, user_id, role, status, invited_by, created_at, joined_at, updated_at) VALUES (?, ?, ?, 'admin', 'active', NULL, ?, ?, ?)")
      .bind(user.tenantId, user.email.toLowerCase(), user.id, timestamp, timestamp, timestamp),
  ]);
}

/**
 * Activates the invitations that were sent to the user's email before it had an account
 * (user_id still empty): signing up with the invited email is the acceptance. Every sign-in
 * method accepts only provider-verified or code-verified emails, so the email proves
 * ownership of the invitation. Invitations to an existing account wait for acceptInvitation.
 */
async function acceptInvitations(env: Env, user: User): Promise<void> {
  const timestamp = now();
  const { results } = await requireDatabase(env).prepare(
    "UPDATE organization_members SET user_id = ?, status = 'active', joined_at = ?, updated_at = ? WHERE email = ? AND status = 'invited' AND user_id IS NULL RETURNING org_id"
  ).bind(user.id, timestamp, timestamp, user.email.toLowerCase()).all<{ org_id: string }>();
  const joined = results?.[0]?.org_id;
  if (joined) await preferOrganization(env, user.id, joined);
}

/**
 * Someone who joins an enterprise organization works in it from then on: it becomes
 * the default of the next desktop sign-in, unless they already chose another
 * enterprise organization (a personal organization picked by default is replaced).
 */
async function preferOrganization(env: Env, userId: string, orgId: string): Promise<void> {
  await requireDatabase(env).prepare(
    `UPDATE users SET last_tenant_id = ? WHERE id = ? AND (last_tenant_id IS NULL OR last_tenant_id = tenant_id
       OR last_tenant_id NOT IN (SELECT id FROM organizations WHERE type = 'enterprise'))`
  ).bind(orgId, userId).run();
}

export interface PendingInvitation {
  org_id: string;
  name: string;
  role: MemberRole;
  invited_at: string;
}

/** Invitations of active organizations waiting for this user's answer. */
async function pendingInvitations(env: Env, user: User): Promise<PendingInvitation[]> {
  const { results } = await requireDatabase(env).prepare(
    `SELECT o.id AS org_id, o.name, m.role, m.created_at AS invited_at FROM organization_members m
     JOIN organizations o ON o.id = m.org_id
     WHERE m.email = ? AND m.status = 'invited' AND (m.user_id IS NULL OR m.user_id = ?) AND o.status = 'active'
     ORDER BY m.created_at`
  ).bind(user.email.toLowerCase(), user.id).all<PendingInvitation>();
  return results || [];
}

/**
 * POST /api/orgs/invitations/accept|decline {org_id}: the invited user answers. Accepting makes the
 * organization the default of the next desktop sign-in (as joining by sign-up does).
 */
async function answerInvitation(env: Env, user: User, accept: boolean, orgId: string): Promise<Response> {
  if (!orgId) return json({ error: 'org_id is required' }, 400);
  const timestamp = now();
  const answered = await requireDatabase(env).prepare(
    `UPDATE organization_members SET user_id = ?, status = ?, joined_at = ?, updated_at = ?
     WHERE org_id = ? AND email = ? AND status = 'invited' AND (user_id IS NULL OR user_id = ?)
       AND org_id IN (SELECT id FROM organizations WHERE status = 'active') RETURNING role`
  ).bind(user.id, accept ? 'active' : 'removed', accept ? timestamp : null, timestamp, orgId, user.email.toLowerCase(), user.id)
    .first<{ role: MemberRole }>();
  if (!answered) return json({ error: 'Invitation not found' }, 404);
  if (accept) {
    await prepareMemberships(env, user);
    await preferOrganization(env, user.id, orgId);
  }
  await recordEvent(env, orgId, user.id, accept ? 'member.joined' : 'member.declined', user.email.toLowerCase(), answered.role);
  return json({ member: { org_id: orgId, email: user.email.toLowerCase(), role: answered.role, status: accept ? 'active' : 'removed' } });
}

/**
 * Run when the user signs in (website sign-in, sign-up, authorizing a desktop) and when they accept an
 * invitation: their personal organization exists and invitations sent before the account existed are
 * accepted. Reads (listTenants, GET /api/orgs, token refresh) never write.
 */
export async function prepareMemberships(env: Env, user: User): Promise<void> {
  await ensurePersonalOrganization(env, user);
  await acceptInvitations(env, user);
}

/** Active organizations the user may act in; the personal organization comes first. Read only. */
export async function listTenants(env: Env, user: User): Promise<TenantSummary[]> {
  const { results } = await requireDatabase(env).prepare(
    `SELECT o.id, o.name, o.type, m.role FROM organization_members m
     JOIN organizations o ON o.id = m.org_id
     WHERE m.user_id = ? AND m.status = 'active' AND o.status = 'active'
     ORDER BY CASE o.type WHEN 'personal' THEN 0 ELSE 1 END, o.name`
  ).bind(user.id).all<{ id: string; name: string; type: 'personal' | 'enterprise'; role: MemberRole }>();
  return (results || []).map(row => ({
    tenant_id: row.id,
    name: row.name,
    type: row.type,
    role: row.role === 'admin' ? 'org_admin' : 'member',
  }));
}

export interface ResolvedTenant {
  tenant: TenantSummary;
  tenants: TenantSummary[];
  /** The selected organization's data authorization for VisionCloud AI (token claim ai_data_authorized). */
  aiDataAuthorized: boolean;
}

/** Whether the organization lets VisionCloud use its data for AI; off unless an administrator turned it on. */
export async function aiDataAuthorized(env: Env, orgId: string): Promise<boolean> {
  const row = await requireDatabase(env).prepare('SELECT ai_data_authorized FROM organizations WHERE id = ?')
    .bind(orgId).first<{ ai_data_authorized: number | null }>();
  return row?.ai_data_authorized === 1;
}

/**
 * Picks the organization for a desktop token. An explicit request must name an
 * organization the user is an active member of; otherwise the last used one,
 * else the personal organization. Returns null when the request is not allowed.
 */
export async function resolveTenant(env: Env, user: User, requested?: string | null,
                                    listed?: TenantSummary[]): Promise<ResolvedTenant | null> {
  const tenants = listed ?? await listTenants(env, user);
  const find = (id?: string | null) => (id ? tenants.find(item => item.tenant_id === id) : undefined);
  if (requested) {
    const tenant = find(requested);
    return tenant ? { tenant, tenants, aiDataAuthorized: await aiDataAuthorized(env, tenant.tenant_id) } : null;
  }
  const row = await requireDatabase(env).prepare('SELECT last_tenant_id FROM users WHERE id = ?')
    .bind(user.id).first<{ last_tenant_id: string | null }>();
  // Without a remembered choice an enterprise organization comes before the personal one:
  // that is where invited engineers' work and AI data authorization live.
  const tenant = find(row?.last_tenant_id) || tenants.find(item => item.type === 'enterprise') || find(user.tenantId) || tenants[0];
  return tenant ? { tenant, tenants, aiDataAuthorized: await aiDataAuthorized(env, tenant.tenant_id) } : null;
}

/** Most active members a token answer lists; a larger organization gets no list (identity 5). */
export const ACTIVE_MEMBER_IDS_LIMIT = 2000;

/**
 * User ids of every active member of the organization (identity 5 active_member_ids): a station
 * ends the offline engineer PINs of people who left. Undefined when the list would be too long.
 */
export async function activeMemberIds(env: Env, orgId: string): Promise<string[] | undefined> {
  const { results } = await requireDatabase(env).prepare(
    `SELECT user_id FROM organization_members WHERE org_id = ? AND status = 'active' AND user_id IS NOT NULL
     ORDER BY user_id LIMIT ?`
  ).bind(orgId, ACTIVE_MEMBER_IDS_LIMIT + 1).all<{ user_id: string }>();
  const ids = (results || []).map(row => row.user_id);
  return ids.length > ACTIVE_MEMBER_IDS_LIMIT ? undefined : ids;
}

export async function rememberTenant(env: Env, userId: string, tenantId: string): Promise<void> {
  await requireDatabase(env).prepare('UPDATE users SET last_tenant_id = ? WHERE id = ?').bind(tenantId, userId).run();
}

/** Role claim of the desktop token: platform administrators keep super_admin everywhere. */
export function effectiveRole(user: User, tenant: TenantSummary): 'member' | 'org_admin' | 'super_admin' {
  return user.role === 'super_admin' ? 'super_admin' : tenant.role;
}

// ===========================================================================
// Browser API for the account page (session cookie). Not used by desktop clients.
// ===========================================================================

export async function loadOrganization(env: Env, orgId: string): Promise<OrganizationRow | null> {
  return requireDatabase(env).prepare('SELECT id, name, type, status, ai_data_authorized FROM organizations WHERE id = ?')
    .bind(orgId).first<OrganizationRow>();
}

export async function isActiveAdmin(env: Env, orgId: string, userId: string): Promise<boolean> {
  const row = await requireDatabase(env).prepare(
    "SELECT 1 AS ok FROM organization_members WHERE org_id = ? AND user_id = ? AND status = 'active' AND role = 'admin'"
  ).bind(orgId, userId).first<{ ok: number }>();
  return !!row;
}

/**
 * SQL condition that keeps at least one active administrator: the row is not an active administrator,
 * or another one remains. Part of the same UPDATE, so two concurrent demotions cannot both pass.
 */
const KEEPS_AN_ADMIN = `(role <> 'admin' OR status <> 'active'
  OR (SELECT count(*) FROM organization_members a WHERE a.org_id = organization_members.org_id AND a.status = 'active' AND a.role = 'admin') > 1)`;

async function accountIdByEmail(env: Env, email: string): Promise<string | null> {
  const row = await requireDatabase(env).prepare('SELECT id FROM users WHERE LOWER(email) = ? ORDER BY created_at, id LIMIT 1')
    .bind(email.toLowerCase()).first<{ id: string }>();
  return row?.id ?? null;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' ? body as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseRole(value: unknown): MemberRole | null {
  return value === 'admin' || value === 'member' ? value : null;
}

/** Handles /api/orgs and /api/orgs/{id}/...; returns null for other paths. */
export async function handleOrganizationApi(request: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response | null> {
  if (url.pathname !== '/api/orgs' && !url.pathname.startsWith('/api/orgs/')) return null;
  const user = await getSessionUser(env, request.headers.get('Cookie'));
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const platformAdmin = user.role === 'super_admin';
  const credits = await handleCloudAccountApi(request, env, url, user);
  if (credits) return credits;

  if (url.pathname === '/api/orgs/invitations/accept' || url.pathname === '/api/orgs/invitations/decline') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    return answerInvitation(env, user, url.pathname.endsWith('/accept'), text((await readBody(request)).org_id));
  }

  if (url.pathname === '/api/orgs' && request.method === 'GET') {
    const tenants = await listTenants(env, user);
    const resolved = await resolveTenant(env, user, null, tenants);
    const invitations = await pendingInvitations(env, user);
    let organizations: OrganizationRow[] | undefined;
    if (platformAdmin) {
      const { results } = await requireDatabase(env).prepare(
        `SELECT o.id, o.name, o.type, o.status,
                (SELECT count(*) FROM organization_members m WHERE m.org_id = o.id AND m.status <> 'removed') AS member_count
         FROM organizations o WHERE o.type = 'enterprise' ORDER BY o.name`
      ).all<OrganizationRow>();
      organizations = results || [];
    }
    return json({ tenants, current_tenant_id: resolved?.tenant.tenant_id ?? null, invitations,
                  is_platform_admin: platformAdmin, organizations, credits_available: cloudApiUrl(env) !== null,
                  // Where platform administrators open VisionCloud accounts and add credits.
                  cloud_admin_url: platformAdmin && cloudApiUrl(env) ? `${cloudApiUrl(env)}/v1/admin` : null });
  }

  if (url.pathname === '/api/orgs' && request.method === 'POST') {
    if (!platformAdmin) return json({ error: 'Only platform administrators can create organizations' }, 403);
    const body = await readBody(request);
    const name = text(body.name);
    const adminEmail = text(body.admin_email).toLowerCase();
    if (!name || name.length > MAX_NAME || !EMAIL.test(adminEmail)) {
      return json({ error: 'name and a valid admin_email are required' }, 400);
    }
    const db = requireDatabase(env);
    const id = `org_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const timestamp = now();
    // The platform administrator naming themselves joins at once; anyone else is invited and accepts.
    const account = await accountIdByEmail(env, adminEmail);
    const self = account === user.id;
    await db.batch([
      db.prepare("INSERT INTO organizations (id, name, type, status, created_by, created_at) VALUES (?, ?, 'enterprise', 'active', ?, ?)")
        .bind(id, name, user.id, timestamp),
      db.prepare("INSERT INTO organization_members (org_id, email, user_id, role, status, invited_by, created_at, joined_at, updated_at) VALUES (?, ?, ?, 'admin', ?, ?, ?, ?, ?)")
        .bind(id, adminEmail, account, self ? 'active' : 'invited', user.id, timestamp, self ? timestamp : null, timestamp),
    ]);
    if (self) await preferOrganization(env, user.id, id);
    await recordEvent(env, id, user.id, 'organization.created', adminEmail, name);
    return json({ organization: { id, name, type: 'enterprise', status: 'active' } }, 201);
  }

  const match = url.pathname.match(/^\/api\/orgs\/([A-Za-z0-9_-]{1,128})\/(members|members\/role|members\/remove|status|ai-data-authorization)$/);
  if (!match) return json({ error: 'Not found' }, 404);
  const [, orgId, action] = match;
  const organization = await loadOrganization(env, orgId);
  if (!organization) return json({ error: 'Organization not found' }, 404);
  const admin = platformAdmin || await isActiveAdmin(env, orgId, user.id);
  if (!admin) return json({ error: 'Organization administrator required' }, 403);
  // A suspended organization is read-only for its own administrators; platform administrators still manage it.
  if (organization.status === 'suspended' && !platformAdmin && request.method !== 'GET') {
    return json({ error: 'The organization is suspended' }, 403);
  }
  const db = requireDatabase(env);

  if (action === 'members' && request.method === 'GET') {
    const { results } = await db.prepare(
      `SELECT m.email, m.user_id, m.role, m.status, m.joined_at, u.display_name
       FROM organization_members m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.org_id = ? AND m.status <> 'removed'
       ORDER BY CASE m.role WHEN 'admin' THEN 0 ELSE 1 END, m.email`
    ).bind(orgId).all();
    const sync = await db.prepare('SELECT ai_data_authorized_at, ai_data_authorization_synced_at FROM organizations WHERE id = ?')
      .bind(orgId).first<{ ai_data_authorized_at: string | null; ai_data_authorization_synced_at: string | null }>();
    const cloudSynced = sync ? await retryAiDataAuthorizationReport(env, ctx, user, orgId, sync) : null;
    return json({ organization: { ...organization, cloud_synced: cloudSynced }, members: results || [] });
  }

  // The organization's administrators decide whether VisionCloud may use its data
  // for AI; desktop tokens issued from now on carry the choice (ai_data_authorized),
  // and VisionCloud is told at once (SDK credits 3).
  if (action === 'ai-data-authorization' && request.method === 'POST') {
    const authorized = (await readBody(request)).authorized;
    if (typeof authorized !== 'boolean') return json({ error: 'authorized must be true or false' }, 400);
    const timestamp = now();
    await db.prepare('UPDATE organizations SET ai_data_authorized = ?, ai_data_authorized_at = ?, ai_data_authorized_by = ? WHERE id = ?')
      .bind(authorized ? 1 : 0, timestamp, user.id, orgId).run();
    await recordEvent(env, orgId, user.id, 'organization.ai_data_authorization', undefined, authorized ? 'on' : 'off');
    // One attempt while the page waits; if VisionCloud did not confirm, the retries run after the answer.
    const cloudSynced = await reportAiDataAuthorization(env, user, orgId, [0]);
    if (cloudSynced === false) {
      ctx.waitUntil((async () => {
        if (await reportAiDataAuthorization(env, user, orgId, AI_REPORT_RETRY_DELAYS) === false) {
          await recordEvent(env, orgId, user.id, 'organization.ai_data_authorization_unconfirmed');
        }
      })().catch(() => console.error('[Organizations] AI data authorization retry failed')));
    }
    return json({ organization: { ...organization, ai_data_authorized: authorized ? 1 : 0, cloud_synced: cloudSynced } });
  }

  if (action === 'status' && request.method === 'POST') {
    const status = (await readBody(request)).status;
    if (!platformAdmin) return json({ error: 'Only platform administrators can change organization status' }, 403);
    if (organization.type !== 'enterprise' || (status !== 'active' && status !== 'suspended')) {
      return json({ error: 'status must be active or suspended for an enterprise organization' }, 400);
    }
    await db.prepare('UPDATE organizations SET status = ? WHERE id = ?').bind(status, orgId).run();
    await recordEvent(env, orgId, user.id, `organization.${status}`);
    return json({ organization: { ...organization, status } });
  }

  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (organization.type !== 'enterprise') {
    return json({ error: 'A personal organization has no other members' }, 400);
  }
  const body = await readBody(request);
  const email = text(body.email).toLowerCase();
  if (!EMAIL.test(email)) return json({ error: 'A valid email is required' }, 400);
  const existing = await db.prepare('SELECT role, status FROM organization_members WHERE org_id = ? AND email = ?')
    .bind(orgId, email).first<{ role: MemberRole; status: MemberStatus }>();
  const timestamp = now();

  if (action === 'members') {
    const role = parseRole(body.role ?? 'member');
    if (!role) return json({ error: 'role must be admin or member' }, 400);
    if (existing && existing.status !== 'removed') return json({ error: '该邮箱已经是成员或已被邀请' }, 409);
    // Always an invitation. For an existing account it names the account (user_id) and waits for the
    // owner to accept on the account page; nobody else changes which organization they work in.
    const account = await accountIdByEmail(env, email);
    const status: MemberStatus = 'invited';
    await db.prepare(
      `INSERT INTO organization_members (org_id, email, user_id, role, status, invited_by, created_at, joined_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT(org_id, email) DO UPDATE SET user_id = excluded.user_id, role = excluded.role, status = excluded.status,
         invited_by = excluded.invited_by, created_at = excluded.created_at, joined_at = NULL, updated_at = excluded.updated_at`
    ).bind(orgId, email, account, role, status, user.id, timestamp, timestamp).run();
    await recordEvent(env, orgId, user.id, 'member.invited', email, role);
    return json({ member: { email, role, status, has_account: !!account } }, 201);
  }

  if (!existing || existing.status === 'removed') return json({ error: 'Member not found' }, 404);
  const lastAdmin = () => json({ error: 'An organization needs at least one active administrator' }, 409);

  if (action === 'members/role') {
    const role = parseRole(body.role);
    if (!role) return json({ error: 'role must be admin or member' }, 400);
    const changed = await db.prepare(
      `UPDATE organization_members SET role = ?, updated_at = ? WHERE org_id = ? AND email = ? AND status <> 'removed'
         AND (? = 'admin' OR ${KEEPS_AN_ADMIN})`
    ).bind(role, timestamp, orgId, email, role).run();
    if (!changed.meta.changes) return lastAdmin();
    await recordEvent(env, orgId, user.id, 'member.role_changed', email, `${existing.role}->${role}`);
    return json({ member: { email, role, status: existing.status } });
  }

  // members/remove
  const removed = await db.prepare(
    `UPDATE organization_members SET status = 'removed', updated_at = ? WHERE org_id = ? AND email = ? AND status <> 'removed'
       AND ${KEEPS_AN_ADMIN}`
  ).bind(timestamp, orgId, email).run();
  if (!removed.meta.changes) return lastAdmin();
  await recordEvent(env, orgId, user.id, 'member.removed', email);
  return json({ member: { email, status: 'removed' } });
}
