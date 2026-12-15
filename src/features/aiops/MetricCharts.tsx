import { useId, useState } from 'react'
import type { MetricSeries } from '../../lib/api/aiops'
import { localTime } from '../../lib/localDate'
import { Button } from '../../ui/controls'
import { percent } from './aiopsModel'

// 지표 이름은 Agent 가 정한다 (aiInput.series 와 같은 이름). 모르는 이름은 그대로 보인다.
const METRICS: Record<string, { label: string; format: (v: number) => string }> = {
  p95: { label: 'WAS 응답 p95', format: (v) => `${Math.round(v * 1000)}ms` },
  cpuAvg: { label: 'WAS CPU', format: (v) => percent(v, 0) },
  pgCpu: { label: 'PG CPU', format: (v) => percent(v, 0) },
  pgLockWaiting: { label: 'PG 락 대기 세션', format: (v) => String(Math.round(v)) },
  pgbWaiting: { label: 'PgBouncer 대기 클라이언트', format: (v) => String(Math.round(v)) },
}
const metaOf = (name: string) => METRICS[name] ?? { label: name, format: (v: number) => String(Number(v.toFixed(3))) }

// 단위가 다른 지표를 한 축에 겹치지 않고 지표마다 작은 차트를 하나씩 그린다.
const W = 320
const H = 150
const PAD = { left: 52, right: 10, top: 10, bottom: 24 }

const nearest = (points: [number, number][], sec: number) =>
  points.reduce((best, p) => (Math.abs(p[0] - sec) < Math.abs(best[0] - sec) ? p : best), points[0])

export function MetricCharts({ series, markerSec }: { series: MetricSeries[]; markerSec: number | null }) {
  const [showTable, setShowTable] = useState(false)
  const tablesId = useId()
  const drawable = series.filter((s) => s.points.length > 0)
  if (drawable.length === 0) return <p className="aiops-muted">이 결정 구간의 지표가 없어요.</p>
  return (
    <>
      <div className="aiops-chart-legend" aria-hidden="true">
        <span><i className="aiops-legend-line" />지표 값</span>
        <span><i className="aiops-legend-marker" />결정 시점</span>
      </div>
      <div className="aiops-charts">
        {drawable.map((s) => (
          <MetricChart key={s.name} series={s} markerSec={markerSec} />
        ))}
      </div>
      <Button variant="ghost" aria-expanded={showTable} aria-controls={tablesId} onClick={() => setShowTable((v) => !v)}>
        {showTable ? '표 숨기기' : '표로 보기'}
      </Button>
      <div id={tablesId} hidden={!showTable} className="aiops-chart-tables">
        {drawable.map((s) => {
          const meta = metaOf(s.name)
          return (
            <table key={s.name}>
              <caption>{meta.label}</caption>
              <thead>
                <tr>
                  <th scope="col">시각</th>
                  <th scope="col">값</th>
                </tr>
              </thead>
              <tbody>
                {s.points.map(([sec, v]) => (
                  <tr key={sec}>
                    <td>{localTime(new Date(sec * 1000))}</td>
                    <td>{meta.format(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        })}
      </div>
    </>
  )
}

function MetricChart({ series, markerSec }: { series: MetricSeries; markerSec: number | null }) {
  const captionId = useId()
  const meta = metaOf(series.name)
  const { points } = series
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const yMax = Math.max(...ys) * 1.1 || 1
  const yMin = Math.min(0, ...ys)
  const sx = (sec: number) => PAD.left + ((sec - x0) / (x1 - x0 || 1)) * (W - PAD.left - PAD.right)
  const sy = (v: number) => H - PAD.bottom - ((v - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom)
  const path = points.map(([sec, v], i) => `${i ? 'L' : 'M'}${sx(sec).toFixed(1)},${sy(v).toFixed(1)}`).join(' ')
  const marker = markerSec !== null && markerSec >= x0 && markerSec <= x1 ? markerSec : null
  const atMarker = marker !== null ? nearest(points, marker)[1] : null
  const yTicks = [yMin, (yMin + yMax) / 2, yMax]
  const summary = [
    `시작 ${meta.format(ys[0])}`,
    atMarker !== null ? `결정 시점 ${meta.format(atMarker)}` : null,
    `끝 ${meta.format(ys.at(-1)!)}`,
    `최대 ${meta.format(Math.max(...ys))}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <figure className="aiops-chart">
      <figcaption id={captionId}>
        <strong>{meta.label}</strong> <span>{summary}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={captionId}>
        {yTicks.map((v) => (
          <g key={v} className="aiops-chart-grid">
            <line x1={PAD.left} x2={W - PAD.right} y1={sy(v)} y2={sy(v)} />
            <text x={PAD.left - 6} y={sy(v)} textAnchor="end" dominantBaseline="middle">
              {meta.format(v)}
            </text>
          </g>
        ))}
        <g className="aiops-chart-axis">
          <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} />
          <text x={PAD.left} y={H - 6} textAnchor="start">
            {localTime(new Date(x0 * 1000)).slice(0, 5)}
          </text>
          <text x={W - PAD.right} y={H - 6} textAnchor="end">
            {localTime(new Date(x1 * 1000)).slice(0, 5)}
          </text>
        </g>
        {marker !== null && <line className="aiops-chart-marker" x1={sx(marker)} x2={sx(marker)} y1={PAD.top} y2={H - PAD.bottom} />}
        <path className="aiops-chart-line" d={path} />
      </svg>
    </figure>
  )
}
