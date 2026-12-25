import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { api } from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  createdAt: string;
  /** Platform-wide role; super_admin sees the platform administration tab. */
  role?: 'super_admin' | 'org_admin' | 'member';
}

/**
 * The outcome of a sign-in form. On failure `failure` holds the answer (status 0: no answer at all) so the
 * form can say what went wrong in its own language (apiErrorText).
 */
export interface AuthResult {
  success: boolean;
  message?: string;
  failure?: { status: number; data: any };
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  loginWithGoogle: (credential: string) => Promise<boolean>;
  sendEmailCode: (email: string, purpose?: 'register' | 'reset') => Promise<AuthResult>;
  resetPassword: (email: string, code: string, password: string) => Promise<AuthResult>;
  registerWithEmail: (email: string, code: string, password: string, displayName?: string) => Promise<AuthResult>;
  loginWithEmail: (email: string, password: string) => Promise<AuthResult>;
  /** Signs out; the page stays signed in when the server could not be told. */
  logout: () => Promise<AuthResult>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = async () => {
    try {
      setLoading(true);
      const { ok, data } = await api<{ user?: AuthUser | null }>('/api/auth/me');
      setUser(ok ? data.user || null : null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  /** Posts a sign-in form; a returned user signs this page in. */
  const submit = async (path: string, body: unknown, expectsUser: boolean): Promise<AuthResult> => {
    try {
      const { ok, status, data } = await api<{ user?: AuthUser; message?: string }>(path, body);
      if (!ok) return { success: false, failure: { status, data } };
      if (!expectsUser) return { success: true, message: data.message };
      if (!data.user) return { success: false, failure: { status: 500, data: {} } };
      setUser(data.user);
      return { success: true };
    } catch {
      return { success: false, failure: { status: 0, data: {} } };
    }
  };

  const loginWithGoogle = async (credential: string): Promise<boolean> => {
    try {
      const { ok, data } = await api<{ user?: AuthUser }>('/api/auth/google', { credential });
      if (!ok || !data.user) return false;
      setUser(data.user);
      return true;
    } catch (err) {
      console.error('[AuthContext] Google Login error:', err);
      return false;
    }
  };

  const sendEmailCode = (email: string, purpose: 'register' | 'reset' = 'register') =>
    submit('/api/auth/email/send-code', { email, purpose }, false);

  const registerWithEmail = (email: string, code: string, password: string, displayName?: string) =>
    submit('/api/auth/email/register', { email, code, password, displayName }, true);

  const loginWithEmail = (email: string, password: string) =>
    submit('/api/auth/email/login', { email, password }, true);

  const resetPassword = (email: string, code: string, password: string) =>
    submit('/api/auth/email/reset-password', { email, code, password }, false);

  const logout = async (): Promise<AuthResult> => {
    try {
      const { ok, status, data } = await api('/api/auth/logout', {});
      // 401: the session had already ended on the server, so this page is signed out as well.
      if (!ok && status !== 401) return { success: false, failure: { status, data } };
      setUser(null);
      return { success: true };
    } catch {
      return { success: false, failure: { status: 0, data: {} } };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loginWithGoogle,
        sendEmailCode,
        registerWithEmail,
        loginWithEmail,
        resetPassword,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
