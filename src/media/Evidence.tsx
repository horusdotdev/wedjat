import { memo, useEffect, useRef, useState } from 'react'
import { CircleAlert, Clock3, RefreshCw } from 'lucide-react'
import type { Asset, Variant } from '../contracts'
import { InteractivePreview } from '../isolation'
import type { Size } from './layout'

export function label(variant: Variant) {
  const role = variant.role === 'after' ? 'After' : variant.role === 'before' ? 'Before' : ''
  return role && role.toLowerCase() !== variant.title.toLowerCase() ? role + ' · ' + variant.title : variant.title
}

export function ready(variant: Variant) {
  return (!variant.status || variant.status === 'ready') && variant.artifacts.length > 0
}

export function Placeholder({variant}: {variant: Variant}) {
  const failed = variant.status === 'failed'
  return <div className="media-message" role="status">
    {failed ? <CircleAlert /> : <Clock3 />}
    <strong>{failed ? 'Preview failed' : 'Preview pending'}</strong>
    {variant.producer && <span>{variant.producer}</span>}
  </div>
}

type PreviewProps = Size & { url: string; title: string }

// HTML and SVG are served as attachments, never as same-origin documents.
// Keep SVG in image context and send HTML only to the isolation boundary.
const Prototype = memo(InteractivePreview)

function LoadError({onRetry}: {onRetry:()=>void}) {
  return <div className="media-message" role="alert">
    <CircleAlert />
    <strong>Couldn’t load preview</strong>
    <button type="button" onClick={onRetry}><RefreshCw/>Retry</button>
  </div>
}

interface EvidenceProps extends PreviewProps {
  asset: Asset
  visible: boolean
  expanded: boolean
  open: () => void
  onSize: (size: Size) => void
}

export function Evidence({asset,url,width,height,title,visible,expanded,open,onSize}: EvidenceProps) {
  const [failed,setFailed] = useState(false)
  const [attempt,retry] = useState(0)
  const [source,setSource] = useState<string>()
  const html = asset.mime === 'text/html'
  const svg = asset.mime === 'image/svg+xml'
  useEffect(()=>{
    if (!html && !svg) return
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch(url,{signal:controller.signal})
        if (!response.ok) throw new Error('Preview unavailable')
        const text = await response.text()
        if (!controller.signal.aborted) setSource(svg ? 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(text) : text)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void read()
    return ()=>controller.abort()
  },[url,html,svg,attempt])
  const video = useRef<HTMLVideoElement>(null)
  useEffect(()=>{
    if (!visible) video.current?.pause()
  },[visible])
  if (failed) return <LoadError onRetry={()=>{setFailed(false);setSource(undefined);retry(n=>n+1)}}/>
  if ((html || svg) && source===undefined) return <div className="media-message" role="status">Loading preview…</div>
  if (html) return <Prototype html={source!} width={width} height={height} title={title}/>
  if (asset.mime.startsWith('video/')) {
    return <video ref={video} aria-label={title} src={url} playsInline controls preload="metadata"
      onError={()=>setFailed(true)}
      onLoadedMetadata={({currentTarget})=>onSize({width:currentTarget.videoWidth,height:currentTarget.videoHeight})}/>
  }
  if (!asset.mime.startsWith('image/')) return <div className="media-message">Unsupported preview</div>
  return <img alt={title} src={source ?? url} draggable={false}
    onError={()=>setFailed(true)}
    onLoad={({currentTarget})=>onSize({width:currentTarget.naturalWidth,height:currentTarget.naturalHeight})}
    {...(!expanded && {
      role:'button', 'aria-label':'Open image · '+title, tabIndex:0, onClick:open,
      onKeyDown:(event)=>{
        if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); open()}
      }
    })}/>
}
