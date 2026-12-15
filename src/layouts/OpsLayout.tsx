import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Select } from '../ui/controls'
import type { ExecutionMode, Member } from '../lib/api/endpoints'
import { Icon } from '../ui/Icon'

// 실행 모드 칸은 고정 값 선택 상자 (미리보기) 이거나, 서버와 연결된 컨트롤 (modeControl, 콘솔) 이다.
type ModeProps = { modeControl: ReactNode } | { mode: ExecutionMode; onModeChange: (mode: ExecutionMode) => void }

export function OpsLayout({ member, children, ...modeProps }: { member: Member | null; children: ReactNode } & ModeProps) {
  return <div className="ops-shell">
    <header className="ops-header">
      <div className="ops-header-inner">
        <Link to="/ops" className="ops-brand"><span className="ops-brand-mark"><Icon name="spark" width="22" height="22" /></span><span>Endless Trip <strong>Ops</strong></span></Link>
        <nav className="ops-nav" aria-label="운영 메뉴">
          {'modeControl' in modeProps ? modeProps.modeControl : (
            <Select label="실행 모드" value={modeProps.mode} onChange={(event) => modeProps.onModeChange(event.target.value as ExecutionMode)}>
              <option value="OFF">OFF</option><option value="DRY_RUN">DRY_RUN</option><option value="SUPERVISED">SUPERVISED</option><option value="AUTO">AUTO</option>
            </Select>
          )}
          <NavLink to="/ops/policies">정책 설정</NavLink>
          <Link to="/">여행 화면으로</Link>
          {member && <span className="ops-user" title={member.nickname}>{member.nickname}</span>}
        </nav>
      </div>
    </header>
    <main>{children}</main>
  </div>
}
