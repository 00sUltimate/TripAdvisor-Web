import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { Member } from '../lib/api/endpoints'

export function TravelLayout({ member, onLogout, children }: { member: Member | null; onLogout: () => void; children: ReactNode }) {
  const { pathname, search } = useLocation()
  // 로그인 뒤 원래 화면으로 돌아오게 한다. / 와 /login 은 기본 이동과 같아 붙이지 않는다.
  const loginTo = pathname === '/' || pathname === '/login' ? '/login' : `/login?redirect=${encodeURIComponent(pathname + search)}`
  return <div className="travel-shell">
    <header className="travel-header">
      <div className="travel-header-inner">
        <Link to="/" className="brand" aria-label="Endless Trip 홈"><span className="brand-mark" aria-hidden="true">E</span><span className="brand-text"><strong>Endless Trip</strong><small>TRAVEL</small></span></Link>
        <nav className="travel-nav" aria-label="여행 메뉴">
          <NavLink to="/" end className={pathname.startsWith('/places/') ? 'is-active' : undefined}>여행 탐색</NavLink>
          <NavLink to="/plans">내 일정</NavLink>
          {member?.role === 'ADMIN' && <NavLink to="/ops">Agent 콘솔</NavLink>}
        </nav>
        <div className="travel-account">
          {member ? <><span className="travel-user" title={member.nickname}>{member.nickname}</span><button type="button" onClick={onLogout}>로그아웃</button></> : <NavLink to={loginTo} className="travel-login">로그인</NavLink>}
        </div>
      </div>
    </header>
    <main>{children}</main>
    <footer className="travel-footer">
      <div className="travel-footer-inner">
        <p className="travel-footer-brand"><strong>Endless Trip</strong><span>다음 여행지를 발견하고 일정으로 이어 보세요.</span></p>
        <p className="travel-footer-meta"><span>관광 정보 제공 한국관광공사 TourAPI</span><span>지도 Kakao</span><span>© 2026 00sUltimate</span></p>
      </div>
    </footer>
  </div>
}
