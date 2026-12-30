import { useEffect, useState } from 'react'
import type { LifelineConfig } from '../types'

// Plays the prepared lifeline clip. If the file is missing it shows a placeholder
// countdown of the same length, so the game still works before videos are added.
export default function VideoModal({ cfg, onDone }: { cfg: LifelineConfig; onDone: () => void }) {
  const [failed, setFailed] = useState(false)
  const [left, setLeft] = useState(Math.ceil(cfg.pause_ms / 1000))

  useEffect(() => {
    if (!failed) return
    const end = setTimeout(onDone, cfg.pause_ms)
    const tick = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000)
    return () => { clearTimeout(end); clearInterval(tick) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed])

  return (
    <div className="modal">
      <div className="modal-box">
        <h2>{cfg.label}</h2>
        {!failed ? (
          <video
            src={cfg.video_url} autoPlay playsInline controls={false}
            onEnded={onDone} onError={() => setFailed(true)}
          />
        ) : (
          <div className="placeholder">
            <p>🎬 Lifeline video coming soon</p>
            <p className="count">{left}</p>
          </div>
        )}
        <p className="muted">The clock is paused while the clip plays.</p>
      </div>
    </div>
  )
}
