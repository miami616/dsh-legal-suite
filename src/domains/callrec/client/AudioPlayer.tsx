import React from 'react'
import { AlertCircle, LoaderCircle, Pause, Play, RotateCcw, RotateCw } from 'lucide-react'
import { formatDuration } from './callrec-utils.ts'

interface AudioPlayerProps {
  src: string
  duration: number
  disabled?: boolean
}

/** 单一音频元素驱动所有状态；播放失败、缓冲与系统暂停都会如实反馈。 */
export function AudioPlayer({ src, duration, disabled = false }: AudioPlayerProps): React.ReactElement {
  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [current, setCurrent] = React.useState(0)
  const [actualDuration, setActualDuration] = React.useState(duration || 0)
  const [rate, setRate] = React.useState('1')
  const [error, setError] = React.useState('')
  /** 元数据迟迟不来时给出提示；按钮始终可用，不等它 */
  const [slow, setSlow] = React.useState(false)

  React.useEffect(() => {
    setPlaying(false)
    setCurrent(0)
    setActualDuration(duration || 0)
    setError('')
    setSlow(false)
    // 换片时不要预置成「正在加载」：媒体缓存命中时 loadedmetadata 可能不再触发，
    // 一旦预置为 true 就再也没人清掉，界面会一直转圈。真正的等待由 waiting 事件表达。
    setLoading(false)
  }, [src, duration, disabled])

  // 兜底：网络卷/大文件时 metadata 可能很久才到，不能一直转圈
  React.useEffect(() => {
    if (disabled) return
    const timer = window.setTimeout(() => {
      setLoading(false)
      setSlow(true)
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [src, disabled])

  const syncDuration = (audio: HTMLAudioElement): void => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) setActualDuration(audio.duration)
  }

  const toggle = async (): Promise<void> => {
    const audio = audioRef.current
    if (audio === null || disabled) return
    setError('')
    if (!audio.paused) {
      audio.pause()
      return
    }
    try {
      await audio.play()
    } catch {
      setError('音频未能播放，请检查文件是否仍可访问。')
    }
  }

  const seekBy = (offset: number): void => {
    const audio = audioRef.current
    if (audio === null || disabled) return
    const end = Number.isFinite(audio.duration) ? audio.duration : actualDuration
    audio.currentTime = Math.min(Math.max(0, audio.currentTime + offset), Math.max(0, end))
    setCurrent(audio.currentTime)
  }

  // 只在「正在播放且等数据」时才算缓冲。暂停时 Chrome 也会派发 waiting，
  // 若据此点亮指示器，就会变成打开即转圈、而且再也不灭。
  const buffering = loading && playing
  const shownDuration = actualDuration > 0 ? actualDuration : (duration || 0)
  const progress = shownDuration > 0 ? Math.min(100, Math.max(0, current / shownDuration * 100)) : 0
  const rangeStyle = { '--cr-progress': `${progress}%` } as React.CSSProperties

  return (
    <div className={`cr-player${disabled ? ' is-disabled' : ''}`}>
      <audio
        ref={audioRef}
        className="cr-audio"
        preload="metadata"
        src={disabled ? undefined : src}
        onLoadedMetadata={(event) => { syncDuration(event.currentTarget); setLoading(false); setSlow(false) }}
        onLoadedData={() => { setLoading(false); setSlow(false) }}
        onCanPlay={() => { setLoading(false); setSlow(false) }}
        onCanPlayThrough={() => { setLoading(false); setSlow(false) }}
        onPlaying={() => { setPlaying(true); setLoading(false); setSlow(false) }}
        onSeeked={() => setLoading(false)}
        onDurationChange={(event) => syncDuration(event.currentTarget)}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onWaiting={() => setLoading(true)}
        onStalled={() => setLoading(true)}
        onEmptied={() => setLoading(false)}
        onError={() => { if (!disabled) { setLoading(false); setSlow(false); setError('音频加载失败，文件可能已移动或格式不受支持。') } }}
      />

      <div className="cr-player-controls">
        <button type="button" className="cr-icon-button cr-skip" onClick={() => seekBy(-15)} disabled={disabled} aria-label="后退 15 秒">
          <RotateCcw size={18} /><span>15</span>
        </button>
        <button type="button" className="cr-play-button" onClick={() => void toggle()} disabled={disabled} aria-label={playing ? '暂停录音' : '播放录音'} aria-busy={buffering || undefined}>
          {playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
        </button>
        <button type="button" className="cr-icon-button cr-skip" onClick={() => seekBy(15)} disabled={disabled} aria-label="前进 15 秒">
          <RotateCw size={18} /><span>15</span>
        </button>
        {buffering && <LoaderCircle className="cr-spin cr-buffering" size={14} aria-label="缓冲中" />}
        <div className="cr-player-times" aria-label={`已播放 ${formatDuration(current)}，共 ${formatDuration(shownDuration)}`}>
          <strong>{formatDuration(current)}</strong><span>/</span><span>{formatDuration(shownDuration)}</span>
        </div>
        <label className="cr-rate">
          <span className="cr-sr-only">播放速度</span>
          <select
            value={rate}
            disabled={disabled}
            onChange={(event) => {
              setRate(event.target.value)
              if (audioRef.current !== null) audioRef.current.playbackRate = Number(event.target.value)
            }}
            aria-label="播放速度"
          >
            <option value="0.75">0.75×</option>
            <option value="1">1.0×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2.0×</option>
          </select>
        </label>
      </div>

      <div className="cr-seek-row">
        <input
          className="cr-seek"
          style={rangeStyle}
          type="range"
          min={0}
          max={Math.max(0, shownDuration)}
          step={0.1}
          value={Math.min(current, Math.max(0, shownDuration))}
          disabled={disabled || shownDuration <= 0}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (audioRef.current !== null) audioRef.current.currentTime = next
            setCurrent(next)
          }}
          aria-label="播放进度"
          aria-valuetext={`${formatDuration(current)} / ${formatDuration(shownDuration)}`}
        />
      </div>
      {slow && error === '' && <div className="cr-player-hint" role="status">音频元数据还没到，可直接点播放（边下边播）</div>}
      {error !== '' && <div className="cr-player-error" role="alert"><AlertCircle size={15} />{error}</div>}
    </div>
  )
}
