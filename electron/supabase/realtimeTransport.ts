import WebSocket from 'ws'

// Supabase expects DOM events. ws has compatible payloads but uses its own
// Event types, with a ws-specific target. Adapt only at this boundary.
export class RealtimeTransport extends EventTarget {
  private readonly socket: WebSocket
  readonly CONNECTING = WebSocket.CONNECTING
  readonly OPEN = WebSocket.OPEN
  readonly CLOSING = WebSocket.CLOSING
  readonly CLOSED = WebSocket.CLOSED
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null

  constructor(address: string | URL, protocols?: string | string[]) {
    super()
    this.socket = new WebSocket(address.toString(), protocols)
    this.socket.onopen = () => this.emitEvent(new Event('open'), this.onopen)
    this.socket.onerror = ({ message, error }) =>
      this.emitEvent(Object.assign(new Event('error'), { message, error }), this.onerror)
    this.socket.onmessage = ({ data }) =>
      this.emitEvent(new MessageEvent('message', { data }), this.onmessage)
    // Electron main has Event but does not always expose a CloseEvent constructor.
    this.socket.onclose = ({ code, reason, wasClean }) =>
      this.emitEvent(Object.assign(new Event('close'), { code, reason, wasClean }), this.onclose)
  }

  private emitEvent<T extends Event>(event: T, handler: ((event: T) => void) | null) {
    this.dispatchEvent(event)
    handler?.call(this, event)
  }

  get readyState() { return this.socket.readyState }
  get url() { return this.socket.url }
  get protocol() { return this.socket.protocol }
  get bufferedAmount() { return this.socket.bufferedAmount }
  get extensions() { return this.socket.extensions }
  get binaryType() { return this.socket.binaryType }
  set binaryType(type: WebSocket['binaryType']) { this.socket.binaryType = type }
  close(code?: number, reason?: string) { this.socket.close(code, reason) }
  send(data: string | ArrayBufferLike | Blob | ArrayBufferView) { this.socket.send(data) }
}
