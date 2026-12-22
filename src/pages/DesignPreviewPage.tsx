import { Button, TextField } from '../ui/controls'
import { StatusBadge } from '../ui/status'
import './designPreview.css'

function ComponentGallery() {
  const colors = [
    ['Brand', '#00796C'], ['Ink', '#172F32'], ['Canvas', '#F6F8F8'],
    ['Success', '#127347'], ['Warning', '#9A5C13'], ['Critical', '#B83E37'], ['Info', '#24668E'],
  ]
  return <main className="design-system">
    <header><h1>{'Endless Trip  /  Design system'}</h1><p>여행과 운영의 공통 시각 언어</p></header>
    <section className="ds-colors" aria-labelledby="ds-colors-title"><h2 id="ds-colors-title">Color</h2>
      <div className="ds-swatches">{colors.map(([name, value]) => <div key={name}><span style={{ background: value }} /><strong>{name}</strong><small>{value}</small></div>)}</div>
    </section>
    <div className="ds-two-columns">
      <section className="ds-type" aria-labelledby="ds-type-title"><h2 id="ds-type-title">Typography · Pretendard Variable</h2>
        <p className="ds-display">Display 36 · ExtraBold</p><p className="ds-heading">Heading 24 · Bold</p><p>Body 16 · Regular</p><small>Caption 12 · Medium</small>
      </section>
      <section className="ds-controls" aria-labelledby="ds-controls-title"><h2 id="ds-controls-title">Controls</h2>
        <div className="ds-buttons"><Button>기본 버튼</Button><Button variant="secondary">보조 버튼</Button><Button variant="danger">위험 조치</Button></div>
        <TextField label="필드 레이블" defaultValue="입력 값" />
        <div className="ds-status"><StatusBadge status="SUCCEEDED" raw /><StatusBadge status="ESCALATED" raw /><StatusBadge status="MANUAL_ACTION_REQUIRED" raw /></div>
      </section>
    </div>
    <section className="ds-spacing"><h2>Spacing &amp; radius</h2><p>4 · 8 · 12 · 16 · 24 · 32 · 48 · 56</p><small>{'9px 컨트롤  /  12–20px 카드  /  본문 최대 너비 1280px'}</small></section>
  </main>
}

export default function DesignPreviewPage() {
  return (
    <div className="design-page">
      <ComponentGallery />
    </div>
  )
}
