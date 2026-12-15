import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import AuthProvider from '../auth/AuthProvider'
import { ToastProvider } from '../ui/ToastProvider'
import ApiErrorToaster from './ApiErrorToaster'

// main 과 테스트가 같은 Provider 순서를 쓰도록 모아 둔다. 라우터는 환경마다 달라 바깥에서 감싼다.
export default function AppProviders({ client, children }: { client: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthProvider>
          <ApiErrorToaster />
          {children}
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  )
}
