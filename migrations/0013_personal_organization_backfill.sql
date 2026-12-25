-- Reading organizations no longer creates the personal organization on the fly; it is made when the
-- user signs in or signs up. Accounts that never had one made yet get it here, the same rows the
-- sign-in would write (personal organization = users.tenant_id, administered by the user).
INSERT OR IGNORE INTO organizations (id, name, type, status, created_by, created_at)
SELECT tenant_id, COALESCE(NULLIF(display_name, ''), NULLIF(substr(email, 1, instr(email, '@') - 1), ''), email), 'personal', 'active', id, created_at
FROM users WHERE tenant_id IS NOT NULL AND tenant_id <> '';

INSERT OR IGNORE INTO organization_members
  (org_id, email, user_id, role, status, invited_by, created_at, joined_at, updated_at)
SELECT tenant_id, LOWER(email), id, 'admin', 'active', NULL, created_at, created_at, created_at
FROM users WHERE tenant_id IS NOT NULL AND tenant_id <> '';
