import type {ReactNode} from 'react'
import {failureMessage} from '../lib/failures'
import type {Section} from '../lib/model'
import {text,time,timeParts} from '../lib/format'
export function Badge({children}:{children:ReactNode}){return <span className="badge">{children}</span>}
export function Card({title,children}:{title:string;children:ReactNode}){return <section className="card"><h2>{title}</h2>{children}</section>}
export function Details({title,value}:{title:string;value:unknown}){return <details><summary>{title}</summary><pre>{JSON.stringify(value,null,2)}</pre></details>}
export function Fields({values}:{values:Record<string,unknown>}){return <dl>{Object.entries(values).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{text(value)}</dd></div>)}</dl>}
export function EvidenceSection<T>({section,children}:{section?:Section<T>;children:(data:T)=>ReactNode}){if(!section||section.status!=='AVAILABLE'||section.data==null)return <p className="notice">{section?.status??'PENDING'} ? {section?.reason??'Evidence has not been recorded yet.'}</p>;return <>{children(section.data)}</>}

export function Timestamp({value}:{value:unknown}){
 const parts=timeParts(value)
 return parts?<time className="timestamp" dateTime={parts.iso}><span className="timestamp-date">{parts.dateTime}</span><small className="timestamp-zone">{parts.timeZone}</small></time>:<span>{time(value)}</span>
}

export function FailureNotice({code}:{code:unknown}){return typeof code==='string'&&code?<p role="alert" className="alert">{failureMessage(code)}</p>:null}
