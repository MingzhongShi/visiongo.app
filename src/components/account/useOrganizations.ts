import { useCallback, useEffect, useState } from 'react';
import { api } from './ui';
import { useOrganizationsText } from '../../i18n/text/useOrganizations';
import { apiErrorText, settle } from '../../i18n/text/apiErrors';

export interface Tenant {
  tenant_id: string;
  name: string;
  type: 'personal' | 'enterprise';
  role: 'member' | 'org_admin';
}

export interface Organization {
  id: string;
  name: string;
  type: 'personal' | 'enterprise';
  status: 'active' | 'suspended';
  ai_data_authorized?: number;
  /** Whether VisionCloud confirmed the current setting (null: this edition has no VisionCloud). */
  cloud_synced?: boolean | null;
  member_count?: number;
}

/** An organization that invited this account; it joins only after accepting. */
export interface Invitation {
  org_id: string;
  name: string;
  role: 'admin' | 'member';
  invited_at?: string;
}

/** One organization the account page can show: the user's own, or any enterprise one for platform admins. */
export interface OrgChoice {
  id: string;
  name: string;
  type: 'personal' | 'enterprise';
  /** The user's role in it; null when only platform administration gives access. */
  role: 'member' | 'org_admin' | null;
  /** Can manage members, data authorization and see the credit account. */
  admin: boolean;
  status?: 'active' | 'suspended';
}

export interface OrganizationsState {
  loaded: boolean;
  error: string;
  tenants: Tenant[];
  /** Pending invitations to accept or decline. */
  invitations: Invitation[];
  platformAdmin: boolean;
  creditsAvailable: boolean;
  cloudAdminUrl: string | null;
  /** Enterprise organizations of the whole platform (platform admins only). */
  allOrganizations: Organization[];
  /** The user's organizations first, then the rest of the platform for platform admins. */
  choices: OrgChoice[];
  reload: () => Promise<void>;
}

/** GET /api/orgs, shared by the overview, the organization and the credits sections. */
export function useOrganizations(zh: boolean): OrganizationsState {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [creditsAvailable, setCreditsAvailable] = useState(false);
  const [cloudAdminUrl, setCloudAdminUrl] = useState<string | null>(null);
  const [allOrganizations, setAllOrganizations] = useState<Organization[]>([]);

  const reload = useCallback(async () => {
    const result = await settle(api('/api/orgs'));
    const { ok, data } = result;
    setLoaded(true);
    if (!ok) { setError(apiErrorText(zh, result, useOrganizationsText(zh).couldNotLoad)); return; }
    setError('');
    setTenants(data.tenants || []);
    setInvitations(Array.isArray(data.invitations) ? data.invitations : []);
    setPlatformAdmin(!!data.is_platform_admin);
    setCreditsAvailable(!!data.credits_available);
    setCloudAdminUrl(data.cloud_admin_url || null);
    setAllOrganizations(data.organizations || []);
  }, [zh]);

  useEffect(() => { void reload(); }, [reload]);

  const choices: OrgChoice[] = tenants.map(tenant => ({
    id: tenant.tenant_id, name: tenant.name, type: tenant.type, role: tenant.role,
    admin: platformAdmin || tenant.role === 'org_admin',
    status: allOrganizations.find(org => org.id === tenant.tenant_id)?.status,
  }));
  if (platformAdmin) {
    for (const org of allOrganizations) {
      if (!choices.some(choice => choice.id === org.id)) {
        choices.push({ id: org.id, name: org.name, type: org.type, role: null, admin: true, status: org.status });
      }
    }
  }

  return { loaded, error, tenants, invitations, platformAdmin, creditsAvailable, cloudAdminUrl, allOrganizations, choices, reload };
}

export const roleLabel = (role: string | null, zh: boolean) => (
  role === 'admin' || role === 'org_admin' ? (useOrganizationsText(zh).admin)
    : role === 'member' ? (useOrganizationsText(zh).member)
    : (useOrganizationsText(zh).platformAdmin));
