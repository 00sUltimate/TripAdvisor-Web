import { Link } from 'react-router-dom'

export default function NotFoundPage() {
  return <div className="not-found-page"><section className="not-found-card"><strong>404</strong><h1>페이지를 찾을 수 없습니다.</h1><p>주소를 확인하거나 여행 탐색 화면으로 돌아가세요.</p><Link className="ui-button ui-button--primary" to="/">여행 탐색으로 돌아가기</Link></section></div>
}
