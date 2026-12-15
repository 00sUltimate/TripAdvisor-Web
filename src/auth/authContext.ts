import { createContext, useContext } from 'react'
import type { Member } from '../lib/api/endpoints'

export interface AuthValue {
  member: Member | null
  status: 'loading' | 'authenticated' | 'anonymous'
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
}

export const AuthContext = createContext<AuthValue | null>(null)

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
