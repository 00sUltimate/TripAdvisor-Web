import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { Member } from '../lib/api/endpoints'
import { Icon } from '../ui/Icon'

export function OpsLayout({ member, children, connection, modeControl }: { member: Member | null; children: ReactNode; connection: ReactNode; modeControl: ReactNode }) {
  const { pathname } = useLocation()
  return <div className="ops-shell">
    <aside className="ops-sidebar">
      <Link to="/ops" className="ops-brand"><img src="/endless-trip.svg" alt="" width="38" height="32" /><span>Endless Trip <small>OPS CONSOLE</small></span></Link>
      <nav className="ops-nav" aria-label="운영 페이지">
        <span className="ops-nav-caption">운영</span>
        <NavLink to="/ops" end className={({ isActive }) => isActive || pathname.startsWith('/ops/decisions/') ? 'active' : ''}><Icon name="activity" />운영 현황</NavLink>
        <NavLink to="/ops/policies"><Icon name="settings" />정책 설정</NavLink>
        <Link to="/" className="ops-travel-link"><Icon name="arrowLeft" />여행 화면으로</Link>
      </nav>
      {member && <span className="ops-user" title={member.nickname}><strong>{member.nickname}</strong><small>{member.role}</small></span>}
    </aside>
    <div className="ops-workspace">
      <header className="ops-header"><div className="ops-header-inner">
        <strong className="ops-console-title">Agent Console</strong>
        <nav className="ops-header-controls" aria-label="운영 메뉴">{connection}
          {modeControl}
        </nav>
      </div></header>
      <main>{children}</main>
    </div>
  </div>
}
