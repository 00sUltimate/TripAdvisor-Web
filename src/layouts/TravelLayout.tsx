import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { Member } from '../lib/api/endpoints'
import { Icon } from '../ui/Icon'

export function TravelLayout({ member, onLogout, children }: { member: Member | null; onLogout: () => void; children: ReactNode }) {
  const { pathname, search } = useLocation()
  // 로그인 뒤 원래 화면으로 돌아오게 한다. / 와 /login 은 기본 이동과 같아 붙이지 않는다.
  const loginTo = pathname === '/' || pathname === '/login' ? '/login' : `/login?redirect=${encodeURIComponent(pathname + search)}`
  return <div className="travel-shell">
    <header className="travel-header">
      <div className="travel-header-inner">
        <Link to="/" className="brand" aria-label="Endless Trip 홈"><span className="brand-mark"><Icon name="spark" width="22" height="22" /></span><span>Endless Trip</span></Link>
        <nav className="travel-nav" aria-label="여행 메뉴">
          <NavLink to="/plans">내 일정</NavLink>
          {member?.role === 'ADMIN' && <NavLink to="/ops">Agent 콘솔</NavLink>}
          {member ? <><span className="travel-user" title={member.nickname}>{member.nickname}</span><button type="button" onClick={onLogout}>로그아웃</button></> : <NavLink to={loginTo} className="travel-login">로그인</NavLink>}
        </nav>
      </div>
    </header>
    <main>{children}</main>
  </div>
}
