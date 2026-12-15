import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TravelLayout } from '../layouts/TravelLayout'
import { OpsLayout } from '../layouts/OpsLayout'
import type { ExecutionMode } from '../lib/api/endpoints'
import { Button, Select, Spinner, TextField } from '../ui/controls'
import { EmptyState, ErrorBanner, Pagination, Skeleton } from '../ui/feedback'
import { Modal } from '../ui/Modal'
import { StatusBadge } from '../ui/status'
import { statusMeta } from '../ui/statusData'
import { ToastProvider } from '../ui/ToastProvider'
import { useToast } from '../ui/useToast'
import { Icon } from '../ui/Icon'
import './designPreview.css'

const admin = {
  memberId: 1,
  email: 'operator@example.test',
  nickname: '운영자',
  role: 'ADMIN' as const,
}
// ?nick=long 으로 닉네임 최대 길이(30자)에서 헤더가 넘치지 않는지 확인한다.
const useMember = () => {
  const [searchParams] = useSearchParams()
  return searchParams.get('nick') === 'long' ? { ...admin, nickname: 'W'.repeat(30) } : admin
}
const places = [
  {
    name: '해운대해수욕장',
    area: '부산 해운대구',
    rating: '4.5',
    reviews: 128,
    kind: '해변',
    marker: 'H',
  },
  {
    name: '광안리해수욕장',
    area: '부산 수영구',
    rating: '4.3',
    reviews: 97,
    kind: '해변',
    marker: 'G',
  },
  {
    name: '송정해수욕장',
    area: '부산 해운대구',
    rating: '4.1',
    reviews: 40,
    kind: '해변',
    marker: 'S',
  },
]
const decisions = [
  {
    time: '21:10',
    target: 'db:lockdown',
    diagnosis: 'DB 병목',
    action: 'LOCKDOWN L3',
    status: 'MANUAL_ACTION_REQUIRED' as const,
  },
  {
    time: '21:04',
    target: 'db:lockdown',
    diagnosis: 'DB 병목',
    action: 'LOCKDOWN L2',
    status: 'ESCALATED' as const,
  },
  {
    time: '20:31',
    target: 'ecs:was-api',
    diagnosis: 'WAS 포화',
    action: 'SCALE_OUT 2→4',
    status: 'SUCCEEDED' as const,
  },
  {
    time: '03:10',
    target: 'ecs:was-api',
    diagnosis: '낮은 사용량',
    action: 'SCALE_IN 4→2',
    status: 'SUCCEEDED' as const,
  },
]

function TravelExample() {
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const toast = useToast()
  const member = useMember()
  return (
    <TravelLayout
      member={member}
      onLogout={() => toast({ tone: 'success', message: '미리보기에서 로그아웃을 눌렀습니다.' })}
    >
      <div className="travel-content">
        <div className="travel-intro">
          <div>
            <p className="eyebrow">EXPLORE KOREA · 부산</p>
            <h1>다음 여행지를 발견해 보세요</h1>
            <p>지도에서 위치를 보고, 마음에 드는 장소를 일정에 담아 보세요.</p>
          </div>
          <span className="travel-count">
            부산의 장소 <strong>03</strong>
          </span>
        </div>
        <form
          className="travel-filters"
          onSubmit={(event) => {
            event.preventDefault()
            toast({ tone: 'success', message: '미리보기 검색 결과입니다.' })
          }}
        >
          <Select label="지역" defaultValue="부산">
            <option>부산</option>
            <option>서울</option>
          </Select>
          <Select label="시군구" defaultValue="전체">
            <option>전체</option>
            <option>해운대구</option>
          </Select>
          <Select label="유형" defaultValue="관광지">
            <option>관광지</option>
            <option>문화시설</option>
          </Select>
          <TextField label="검색어" placeholder="어디로 떠나고 싶나요?" defaultValue="해변" />
          <Button type="submit">
            장소 검색 <Icon name="arrow" width="15" height="15" />
          </Button>
        </form>
        <div className="travel-results">
          <section className="map-panel" aria-label="관광지 지도 미리보기">
            <div className="map-canvas">
              <div className="map-sea">바다</div>
              <div className="map-land" />
              <div className="map-road map-road-one" />
              <div className="map-road map-road-two" />
              <span className="map-district district-one">해운대</span>
              <span className="map-district district-two">광안리</span>
              <span className="map-district district-three">송정</span>
              <button
                className="map-pin pin-one"
                type="button"
                aria-label="해운대해수욕장 지도 마커"
                onClick={() => setModalOpen(true)}
              >
                <Icon name="pin" width="21" height="21" />
              </button>
              <button
                className="map-pin pin-two"
                type="button"
                aria-label="광안리해수욕장 지도 마커"
                onClick={() => setModalOpen(true)}
              >
                <Icon name="pin" width="21" height="21" />
              </button>
              <button
                className="map-pin pin-three"
                type="button"
                aria-label="송정해수욕장 지도 마커"
                onClick={() => setModalOpen(true)}
              >
                <Icon name="pin" width="21" height="21" />
              </button>
            </div>
            <div className="map-caption">
              <span className="map-caption-dot" />
              지도 미리보기 <span>부산 동쪽 해안</span>
            </div>
          </section>
          <section className="place-panel" aria-label="관광지 목록">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">PLACES TO GO</span>
                <h2>바다를 따라 만나는 부산</h2>
              </div>
              <span>3개 장소</span>
            </div>
            <div className="place-list">
              {places.map((place, index) => (
                <article className="place-card" key={place.name}>
                  <div className={`place-thumb place-thumb-${index + 1}`} aria-hidden="true">
                    <span>{place.marker}</span>
                  </div>
                  <div className="place-card-body">
                    <div className="place-card-top">
                      <span className="place-kind">{place.kind}</span>
                      <span className="place-rating">
                        <Icon name="star" width="13" height="13" /> {place.rating}{' '}
                        <small>({place.reviews})</small>
                      </span>
                    </div>
                    <h3>{place.name}</h3>
                    <p>{place.area}</p>
                    <button type="button" onClick={() => setModalOpen(true)}>
                      장소 살펴보기 <Icon name="arrow" width="15" height="15" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <Pagination page={page} totalPages={3} onPageChange={setPage} />
          </section>
        </div>
      </div>
      <Modal
        open={modalOpen}
        title="일정에 추가"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              취소
            </Button>
            <Button
              onClick={() => {
                setModalOpen(false)
                toast({
                  tone: 'success',
                  message: '일정에 추가했습니다.',
                  actionLabel: '일정 열기',
                  onAction: () => toast({ tone: 'success', message: '일정 화면 미리보기입니다.' }),
                })
              }}
            >
              추가하기
            </Button>
          </>
        }
      >
        <p>선택한 장소를 여행 일정에 추가합니다.</p>
        <Select label="일정" defaultValue="부산 2박 3일">
          <option>부산 2박 3일</option>
        </Select>
      </Modal>
    </TravelLayout>
  )
}

function OpsExample() {
  const [mode, setMode] = useState<ExecutionMode>('DRY_RUN')
  const toast = useToast()
  const member = useMember()
  return (
    <OpsLayout member={member} mode={mode} onModeChange={setMode}>
      <div className="ops-content">
        <div className="ops-page-head">
          <div>
            <p className="eyebrow">OPERATIONS / LIVE OVERVIEW</p>
            <h1>Agent 운영 현황</h1>
            <p>감지부터 조치 결과까지, 지금 필요한 판단을 한곳에서 확인합니다.</p>
          </div>
          <span className="ops-live">
            <span />
            시스템 관찰 중
          </span>
        </div>
        <section className="ops-metrics" aria-label="현재 상태 요약">
          <div>
            <span>WAS 태스크</span>
            <strong>
              4 <small>/ 6</small>
            </strong>
            <em>정상 용량</em>
          </div>
          <div>
            <span>응답 p95</span>
            <strong>
              420<small>ms</small>
            </strong>
            <em>관찰 중</em>
          </div>
          <div>
            <span>5xx 비율</span>
            <strong>
              0.1<small>%</small>
            </strong>
            <em>안정적</em>
          </div>
          <div>
            <span>PG 커넥션</span>
            <strong>
              62<small>%</small>
            </strong>
            <em>정상 범위</em>
          </div>
          <div>
            <span>DB 락다운</span>
            <strong className="ops-metric-text">없음</strong>
            <em>현재 조치 없음</em>
          </div>
        </section>
        <div className="ops-alert">
          <span className="ops-alert-icon">
            <Icon name="warning" width="30" height="30" />
          </span>
          <div>
            <span>운영자 확인 필요</span>
            <strong>DB 락다운 L3 수동 조치 권고</strong>
            <p>db:lockdown · 가드레일이 자동 실행을 막았습니다. 런북을 확인해 주세요.</p>
          </div>
          <div className="ops-alert-actions">
            <Button
              variant="secondary"
              onClick={() => toast({ tone: 'success', message: '런북 미리보기입니다.' })}
            >
              런북 보기
            </Button>
            <Button
              onClick={() => toast({ tone: 'success', message: '결정 상세 미리보기입니다.' })}
            >
              결정 상세
            </Button>
          </div>
        </div>
        <section className="ops-decisions" aria-label="최근 Agent 결정">
          <div className="ops-section-head">
            <div>
              <span className="eyebrow">DECISION LOG</span>
              <h2>최근 Agent 결정</h2>
            </div>
            <span>최근 24시간 · 4건</span>
          </div>
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>시각</th>
                  <th>대상</th>
                  <th>진단</th>
                  <th>조치</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {decisions.map((decision) => (
                  <tr key={decision.time}>
                    <td data-label="시각">{decision.time}</td>
                    <td data-label="대상">{decision.target}</td>
                    <td data-label="진단">{decision.diagnosis}</td>
                    <td data-label="조치">{decision.action}</td>
                    <td data-label="상태">
                      <StatusBadge status={decision.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </OpsLayout>
  )
}

function ComponentGallery() {
  const [modalOpen, setModalOpen] = useState(false)
  const [page, setPage] = useState(2)
  const toast = useToast()
  return (
    <div className="design-gallery">
      <header className="gallery-header">
        <p className="eyebrow">ENDLESS TRIP / UI KIT</p>
        <h1>두 경험, 하나의 언어</h1>
        <p>
          여행을 발견하는 순간부터 서비스를 지키는 Agent의 판단까지. 같은 시스템으로 연결합니다.
        </p>
        <div className="gallery-links">
          <a href="#travel-preview">
            여행 화면 보기 <Icon name="arrow" width="14" height="14" />
          </a>
          <a href="#ops-preview">
            Agent 콘솔 보기 <Icon name="arrow" width="14" height="14" />
          </a>
        </div>
      </header>
      <section className="gallery-section">
        <div className="gallery-heading">
          <span>01 / FOUNDATION</span>
          <h2>색과 형태</h2>
        </div>
        <div className="token-grid">
          <div className="token-brand">
            <span>BRAND</span>
            <strong>길을 찾는 청록</strong>
            <small>#0C6E68</small>
          </div>
          <div className="token-neutral">
            <span>NEUTRAL</span>
            <strong>읽기 편한 잉크</strong>
            <small>#1D302F</small>
          </div>
          <div className="token-success">
            <span>SUCCESS</span>
            <strong>조치 성공</strong>
            <small>#127347</small>
          </div>
          <div className="token-warning">
            <span>WARNING</span>
            <strong>확인 필요</strong>
            <small>#9A5C13</small>
          </div>
          <div className="token-danger">
            <span>DANGER</span>
            <strong>즉시 대응</strong>
            <small>#B83E37</small>
          </div>
          <div className="token-info">
            <span>INFO</span>
            <strong>진행 정보</strong>
            <small>#24668E</small>
          </div>
        </div>
        <p className="token-type">여행의 여유와 운영의 명료함을 같은 글자와 간격으로.</p>
      </section>
      <section className="gallery-section">
        <div className="gallery-heading">
          <span>02 / COMPONENTS</span>
          <h2>상태를 전달하는 도구</h2>
        </div>
        <div className="component-grid">
          <div className="component-card">
            <h3>버튼</h3>
            <div className="component-row">
              <Button onClick={() => toast({ tone: 'success', message: '작업이 완료됐습니다.' })}>
                기본 버튼
              </Button>
              <Button variant="secondary">보조 버튼</Button>
              <Button variant="ghost">텍스트 버튼</Button>
              <Button variant="danger">위험 버튼</Button>
              <Button loading>처리 중</Button>
              <Button disabled>비활성</Button>
            </div>
          </div>
          <div className="component-card">
            <h3>입력</h3>
            <div className="component-fields">
              <TextField
                label="검색어"
                placeholder="관광지를 검색하세요"
                hint="장소 이름으로 검색할 수 있어요."
              />
              <TextField
                label="이메일"
                defaultValue="wrong-address"
                error="올바른 이메일 형식을 입력해 주세요."
              />
              <Select label="지역" defaultValue="부산">
                <option>부산</option>
                <option>서울</option>
              </Select>
            </div>
          </div>
          <div className="component-card">
            <h3>피드백</h3>
            <div className="component-stack">
              <Button
                variant="secondary"
                onClick={() =>
                  toast({
                    tone: 'error',
                    message: '장소를 불러오지 못했습니다.',
                    actionLabel: '다시 시도',
                    onAction: () => toast({ tone: 'success', message: '다시 시도했습니다.' }),
                  })
                }
              >
                오류 토스트 보기
              </Button>
              <Button variant="secondary" onClick={() => setModalOpen(true)}>
                모달 열기
              </Button>
              <ErrorBanner
                title="목록을 불러오지 못했습니다."
                description="연결을 확인한 뒤 다시 시도해 주세요."
                onRetry={() => toast({ tone: 'success', message: '다시 시도했습니다.' })}
              />
            </div>
          </div>
          <div className="component-card">
            <h3>대기와 빈 상태</h3>
            <div className="component-stack">
              <Skeleton width="100%" height="18px" />
              <Skeleton width="72%" height="18px" />
              <Spinner />
              <EmptyState
                title="조건에 맞는 관광지가 없어요."
                description="다른 지역이나 유형으로 다시 찾아보세요."
              />
            </div>
          </div>
          <div className="component-card component-card-wide">
            <h3>결정 상태 · 전체 16종</h3>
            <div className="status-grid">
              {(Object.keys(statusMeta) as Array<keyof typeof statusMeta>).map((status) => (
                <div key={status}>
                  <code>{status}</code>
                  <StatusBadge status={status} />
                </div>
              ))}
            </div>
          </div>
          <div className="component-card">
            <h3>페이지 탐색</h3>
            <Pagination page={page} totalPages={5} onPageChange={setPage} />
          </div>
        </div>
      </section>
      <Modal
        open={modalOpen}
        title="여행 일정 만들기"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              취소
            </Button>
            <Button onClick={() => setModalOpen(false)}>일정 만들기</Button>
          </>
        }
      >
        <TextField label="일정 이름" placeholder="예: 부산 2박 3일" />
      </Modal>
    </div>
  )
}

export default function DesignPreviewPage() {
  const [searchParams] = useSearchParams()
  const view = searchParams.get('view')
  return (
    <ToastProvider>
      {view === 'travel' ? (
        <TravelExample />
      ) : view === 'ops' ? (
        <OpsExample />
      ) : (
        <div className="design-page">
          <ComponentGallery />
          <section id="travel-preview" className="shell-preview">
            <div className="preview-label">
              <span>03 / TRAVEL EXPERIENCE</span>
              <h2>지도로 여행을 시작하다</h2>
              <p>지역과 장소를 함께 보며 다음 일정을 계획합니다.</p>
              <Link to="/_design?view=travel">
                여행 화면만 보기 <Icon name="arrow" width="14" height="14" />
              </Link>
            </div>
            <TravelExample />
          </section>
          <section id="ops-preview" className="shell-preview">
            <div className="preview-label">
              <span>04 / AGENT OPERATIONS</span>
              <h2>Agent의 판단을 읽다</h2>
              <p>감지·가드레일·결과를 같은 자리에서 확인합니다.</p>
              <Link to="/_design?view=ops">
                콘솔만 보기 <Icon name="arrow" width="14" height="14" />
              </Link>
            </div>
            <OpsExample />
          </section>
        </div>
      )}
    </ToastProvider>
  )
}
