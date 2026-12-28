// Release *announcements* need neither a signed update channel nor credentials.
// Only the native updater may download/apply automatic updates.
export const RELEASE_OWNER = 'Commit-Data-BI-Team'
export const RELEASE_REPO = 'hrs-desktop'
const site = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases`
export const PUBLIC_LATEST_API = `https://api.github.com/repos/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest`
export const PUBLIC_RELEASES = site + '/latest'
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const MAX_JSON = 256 * 1024
type Obj = Record<string,unknown>
const object = (v:unknown):Obj|null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null

export function usesPublicMacCatalog(platform:string, config:unknown):boolean {
  const c=object(config)
  return platform==='darwin' && !!c && c.provider==='github' &&
    c.owner===RELEASE_OWNER && c.repo===RELEASE_REPO && !c.private && !c.token &&
    (!c.host || c.host==='github.com') && (!c.protocol || c.protocol==='https') &&
    (!c.channel || c.channel==='latest') && (!c.releaseType || c.releaseType==='release')
}

function components(version:string) {
  const parts=stable.exec(version)?.slice(1).map(Number)
  if (!parts || !parts.every(Number.isSafeInteger)) throw Error('Unrecognized release version.')
  return parts
}

export function comparePublished(version:string, installed:string):number {
  const m=/^v?([0-9]+\.[0-9]+\.[0-9]+)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(installed)
  if (!m) throw Error('Unrecognized installed version.')
  const a=components(version), b=components(m[1])
  for(let i=0;i<3;i++) if(a[i]!==b[i]) return a[i]>b[i]?1:-1
  return m[2]?1:0 // a stable release supersedes its prerelease, but not its build metadata
}

function dmgName(version:string,arch:string) {
  return arch==='arm64' ? `HRS-Desktop-${version}-arm64.dmg`
    : arch==='x64' ? `HRS-Desktop-${version}.dmg` : null
}
export function officialMacInstaller(version:string|undefined, arch:string) {
  if (!version || !stable.test(version)) return PUBLIC_RELEASES
  const name=dmgName(version,arch)
  return name ? `${site}/download/v${version}/${name}` : `${site}/tag/v${version}`
}
export function safeMacReleaseLink(url:unknown,version:string|undefined,arch:string) {
  if (url===PUBLIC_RELEASES) return true
  if (!version || !stable.test(version) || typeof url!=='string') return false
  return url===`${site}/tag/v${version}` || url===officialMacInstaller(version,arch)
}

export type PublishedMacRelease = {
  version:string; releaseDate?:string; body:string; hasNativeChannel:boolean; link:string
}
export function parsePublishedMacRelease(input:unknown,arch:string):PublishedMacRelease {
  const r=object(input), tag=typeof r?.tag_name==='string'?r.tag_name:''
  if (!r || r.draft!==false || r.prerelease!==false || !/^v/.test(tag)) throw Error('No published stable release was returned.')
  const version=tag.slice(1)
  components(version)
  const page=site+'/tag/'+tag
  if (r.html_url!==page || !Array.isArray(r.assets)) throw Error('Invalid public release metadata.')
  const present=(name:string)=> (r.assets as unknown[]).some(v=>{
    const a=object(v)
    return a?.name===name && a.state==='uploaded' && Number.isSafeInteger(a.size) && Number(a.size)>0 &&
      a.browser_download_url===site+'/download/'+tag+'/'+name
  })
  const name=dmgName(version,arch)
  return {version,releaseDate:typeof r.published_at==='string' && Number.isFinite(Date.parse(r.published_at))?r.published_at:undefined,
    body:typeof r.body==='string'?r.body.slice(0,64000):'', hasNativeChannel:present('latest-mac.yml'),
    link:name && present(name) ? officialMacInstaller(version,arch) : page}
}

export function macReleaseNotes(body:string,normalize:(value:unknown)=>string[]) {
  // The release workflow also includes installation instructions above the changelog.
  const bullets=body.split(/\r?\n/).filter(line=>/^\s*[-*+]\s+\S/.test(line))
  return normalize(bullets.length?bullets.join('\n'):body).slice(0,12).map(s=>s.slice(0,650))
}
export function announcementFor(release:PublishedMacRelease,current:string,notes:string[]) {
  const order=comparePublished(release.version,current)
  // Only a newer version is one that can be had.
  if (order<=0) return { state:'idle' as const,
    message:order===0?'You have the latest release.':`This build is newer than the latest published release (v${release.version}).` }
  return {version:release.version, releaseDate:release.releaseDate, changelog:notes,
    state:'available' as const,manualInstallRequired:true,manualInstallUrl:release.link,
    message:release.link.endsWith('.dmg')?'This macOS release is available as a manual download.':'A newer release is published. Check its downloads for your Mac.'}
}

// Fixed public endpoint, no cookies, redirects or private-repository tokens.
// The ETag is kept in memory; a response must pass the same checks before caching.
export class MacReleaseCatalog {
  private cached?:{etag:string;data:PublishedMacRelease}
  constructor(private readonly arch:string, private readonly request:typeof fetch=fetch) {}
  async latest():Promise<PublishedMacRelease> {
    const headers:Record<string,string>={Accept:'application/vnd.github+json','User-Agent':'HRS-Desktop-release-check'}
    if(this.cached?.etag) headers['If-None-Match']=this.cached.etag
    const res=await this.request(PUBLIC_LATEST_API,{headers,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)})
    if (res.status===304 && this.cached) return this.cached.data
    if (!res.ok) {
      await res.body?.cancel()
      if (res.status===429 || (res.status===403 && res.headers.get('x-ratelimit-remaining')==='0')) throw Error('GitHub release checks are temporarily rate-limited. Try again later.')
      throw Error(`Could not read the public GitHub release (HTTP ${res.status}).`)
    }
    const reader=res.body?.getReader()
    if(!reader) throw Error('Empty public release response.')
    const chunks:Uint8Array[]=[]
    let size=0
    try {
      for (;;) {
        const {done,value}=await reader.read()
        if (done) break
        size+=value.byteLength
        if (size>MAX_JSON) { await reader.cancel(); throw Error('Public release response is too large.') }
        chunks.push(value)
      }
    } finally {reader.releaseLock()}
    const data=parsePublishedMacRelease(JSON.parse(Buffer.concat(chunks).toString('utf8')),this.arch)
    this.cached={etag:res.headers.get('etag')??'',data}
    return data
  }
}
