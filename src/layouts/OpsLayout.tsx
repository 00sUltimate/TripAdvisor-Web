import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Select } from '../ui/controls'
import type { ExecutionMode, Member } from '../lib/api/endpoints'
import { Icon } from '../ui/Icon'

export function OpsLayout({ member, mode, onModeChange, children }: { member: Member | null; mode: ExecutionMode | null; onModeChange: (mode: ExecutionMode) => void; children: ReactNode }) {
  return <div className="ops-shell">
    <header className="ops-header">
      <div className="ops-header-inner">
        <Link to="/ops" className="ops-brand"><span className="ops-brand-mark"><Icon name="spark" width="22" height="22" /></span><span>Endless Trip <strong>Ops</strong></span></Link>
        <nav className="ops-nav" aria-label="운영 메뉴">
          {/* mode 가 null 이면 아직 서버 값을 모른다 — 추측한 값을 보이지 않는다. */}
          <Select label="실행 모드" value={mode ?? ''} aria-busy={mode === null} onChange={(event) => onModeChange(event.target.value as ExecutionMode)}>
            {mode === null && <option value="" disabled>확인 중</option>}
            <option value="OFF">OFF</option><option value="DRY_RUN">DRY_RUN</option><option value="SUPERVISED">SUPERVISED</option><option value="AUTO">AUTO</option>
          </Select>
          <NavLink to="/ops/policies">정책 설정</NavLink>
          <Link to="/">여행 화면으로</Link>
          {member && <span className="ops-user" title={member.nickname}>{member.nickname}</span>}
        </nav>
      </div>
    </header>
    <main>{children}</main>
  </div>
}
