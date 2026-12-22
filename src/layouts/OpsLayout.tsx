import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { Member } from '../lib/api/endpoints'

export function OpsLayout({ member, children, modeControl }: { member: Member | null; children: ReactNode; modeControl: ReactNode }) {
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
          {modeControl}
        </nav>
      </div></header>
      <main>{children}</main>
    </div>
  </div>
}
