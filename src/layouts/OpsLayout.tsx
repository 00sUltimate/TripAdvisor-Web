import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Select } from '../ui/controls'
import type { ExecutionMode, Member } from '../lib/api/endpoints'

// 실행 모드 칸은 고정 값 선택 상자 (미리보기) 이거나, 서버와 연결된 컨트롤 (modeControl, 콘솔) 이다.
type ModeProps = { modeControl: ReactNode } | { mode: ExecutionMode; onModeChange: (mode: ExecutionMode) => void }

export function OpsLayout({ member, children, ...modeProps }: { member: Member | null; children: ReactNode } & ModeProps) {
  const { pathname } = useLocation()
  return <div className="ops-shell">
    <aside className="ops-sidebar">
      <Link to="/ops" className="ops-brand"><span className="ops-brand-mark">E</span><span>Endless Trip <small>OPS CONSOLE</small></span></Link>
      <nav className="ops-nav" aria-label="운영 페이지">
        <span className="ops-nav-caption">운영</span>
        <NavLink to="/ops" end className={({ isActive }) => isActive || pathname.startsWith('/ops/decisions/') ? 'active' : ''}><span aria-hidden="true">◉</span> 운영 현황</NavLink>
        <NavLink to="/ops/policies"><span aria-hidden="true">▤</span> 정책 설정</NavLink>
        <Link to="/" className="ops-travel-link">← 여행 화면으로</Link>
      </nav>
      {member && <span className="ops-user" title={member.nickname}><strong>{member.nickname}</strong><small>{member.role}</small></span>}
    </aside>
    <div className="ops-workspace">
      <header className="ops-header"><div className="ops-header-inner">
        <strong className="ops-console-title">Agent Console</strong>
        <nav className="ops-header-controls" aria-label="운영 메뉴"><span className="ops-connection">●&nbsp; 시스템 연결</span>
          {'modeControl' in modeProps ? modeProps.modeControl : (
            <Select label="실행 모드" value={modeProps.mode} onChange={(event) => modeProps.onModeChange(event.target.value as ExecutionMode)}>
              <option value="OFF">OFF</option><option value="DRY_RUN">DRY_RUN</option><option value="SUPERVISED">SUPERVISED</option><option value="AUTO">AUTO</option>
            </Select>
          )}
        </nav>
      </div></header>
      <main>{children}</main>
    </div>
  </div>
}
