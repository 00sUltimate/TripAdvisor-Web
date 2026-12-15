import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// vitest globals 를 켜지 않아 RTL 의 자동 cleanup 이 등록되지 않으므로 직접 건다.
afterEach(cleanup)
