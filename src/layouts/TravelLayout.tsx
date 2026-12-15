import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Member } from '../lib/api/endpoints'
import { Icon } from '../ui/Icon'

export function TravelLayout({ member, onLogout, children }: { member: Member | null; onLogout: () => void; children: ReactNode }) {
  return <div className="travel-shell">
    <header className="travel-header">
      <div className="travel-header-inner">
        <Link to="/" className="brand" aria-label="Endless Trip 홈"><span className="brand-mark"><Icon name="spark" width="22" height="22" /></span><span>Endless Trip</span></Link>
        <nav className="travel-nav" aria-label="여행 메뉴">
          <NavLink to="/plans">내 일정</NavLink>
          {member?.role === 'ADMIN' && <NavLink to="/ops">Agent 콘솔</NavLink>}
          {member ? <><span className="travel-user" title={member.nickname}>{member.nickname}</span><button type="button" onClick={onLogout}>로그아웃</button></> : <NavLink to="/login" className="travel-login">로그인</NavLink>}
        </nav>
      </div>
    </header>
    <main>{children}</main>
  </div>
}
