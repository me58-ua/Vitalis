import { translate } from '../i18n/language';
import { createContext, useContext } from 'react';
import type { User } from '../types/api';

export interface AuthState {
  user: User | null;
  busy: boolean;
  logoutError: string;
  accountErased: boolean;
  completeAccountErasure: () => void;
  signIn: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}
export const AuthContext = createContext<AuthState | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error(translate("AuthProvider no está disponible."));
  return value;
}
