export const AGENT_EVENT_VERSION = 1 as const
export const AGENT_ACCESS_KEY_STORAGE_KEY = 'ai-chat.agent-access-key'
import { apiFetch } from './api'

export const AGENT_PROVIDER_IDS = ['ollama', 'openai', 'anthropic'] as const
export type AgentProviderId = typeof AGENT_PROVIDER_IDS[number]

export const AGENT_PROFILE_IDS = [
  'agent-v1',
  'excel-agent-v1',
  'troubleshoot-v1',
  'calculator-v0',
  'tools-v0',
  'excel-viewer-v0',
  'excel-editor-v0',
] as const
export type AgentProfileId = typeof AGENT_PROFILE_IDS[number] | string

export function isAgentProviderId(value: unknown): value is AgentProviderId {
    return typeof value === 'string' && (AGENT_PROVIDER_IDS as readonly string[]).includes(value)
}

export function isAgentProfileId(value: unknown): value is AgentProfileId {
    return typeof value === 'string' && value.length > 0
}
export type AgentRequestRole = 'user' | 'assistant'
export type AgentTerminalEventType =
    | 'agent_completed'
    | 'agent_failed'
    | 'agent_cancelled'
    | 'run_completed'
    | 'run_failed'
    | 'run_cancelled'

export type AgentEventType =
    | 'agent_started'
    | 'agent_queued'
    | 'model_started'
    | 'model_completed'
    | 'tool_started'
    | 'tool_completed'
    | 'approval_required'
    | 'approval_resolved'
    | 'text_delta'
    | 'assistant_message'
    | 'heartbeat'
    | AgentTerminalEventType

export interface AgentRequestMessage {
    role: AgentRequestRole
    content: string
}

export interface AgentRunRequest {
    agentProfile: AgentProfileId
    provider: AgentProviderId
    model: string
    agentSessionId?: string
    agentTurnId?: string
    messages: AgentRequestMessage[]
    dryRun?: boolean
    workbookId?: string
    baseRevision?: number
    auxiliaryWorkbooks?: Array<{ workbookId: string; revision: number }>
    idempotencyKey?: string
}

export interface AgentAuxiliaryWorkbookBinding {
    workbookId: string
    fileName: string
    revision: number
}

export type WorkbookStatus =
    | 'no_change'
    | 'error'
    | 'dry_run_discarded'
    | 'committed'
    | 'cancelled'
    | 'exported_unmodified'

export interface AgentWorkbookArtifact {
    workbookId: string
    revision: number
    filename: string
    workbookStatus: WorkbookStatus
    createdAt: number
}

export function isValidExcelFile(file: File): boolean {
    return file.name.toLowerCase().endsWith('.xlsx')
}

export interface ExcelWorkbookUploadResult {
    workbookId: string
    revision: number
    activeFileId: string
    fileName: string
}

export interface ExcelWorkbookMeta {
    workbookId: string
    principalId: string
    currentRevision: number
    revision?: number
    activeFileId: string
    fileName: string
    createdAt: number
    updatedAt: number
}

export interface AgentUsage {
    inputTokens?: number
    outputTokens?: number
}

export interface AgentErrorRootCause {
    component?: string
    stage?: string
    errorCode?: string
    causeCode?: string
}

export function normalizeAgentErrorRootCause(raw: unknown): AgentErrorRootCause | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const record = raw as Record<string, unknown>
    const out: AgentErrorRootCause = {}
    for (const key of ['component', 'stage', 'errorCode', 'causeCode'] as const) {
        const value = record[key]
        if (typeof value === 'string') {
            const trimmed = value.trim()
            if (trimmed) out[key] = trimmed
        }
    }
    return Object.keys(out).length > 0 ? out : undefined
}

export interface AgentEvent {
    version: typeof AGENT_EVENT_VERSION
    sequence: number
    requestId: string
    agentRunId: string
    step: number
    timestamp: string
    type: AgentEventType
    data: Record<string, unknown>
}

export interface AgentProviderInfo {
    id: AgentProviderId
    name: string
    defaultModel: string
    configured: boolean
    capabilities: {
        chatStream: boolean
        agentTools: boolean
    }
    agentModels: string[]
}

export type PersistentAgentRunStatus =
    | 'queued'
    | 'running'
    | 'waiting_approval'
    | 'completed'
    | 'failed'
    | 'cancelled'

export interface AgentApprovalSnapshot {
    approvalId: string
    runId: string
    step: number
    toolCallId: string
    toolName: string
    riskLevel: 'medium' | 'high'
    originalArguments: unknown
    decision: 'PENDING' | 'APPROVED' | 'EDITED' | 'REJECTED' | 'EXPIRED'
    mutatedArguments: unknown
    rejectReason: string | null
    decidedBy: string | null
    decidedAt: string | null
    expiresAt: string
    createdAt: string
    reason?: string
}

export interface AgentRunSnapshot {
    runId: string
    runType: 'agent'
    sessionId: string
    turnId: string
    status: PersistentAgentRunStatus
    provider: string
    model: string
    outputText: string
    lastSequence: number
    errorCode: string | null
    errorMessage: string | null
    traceId?: string | null
    rootCause?: AgentErrorRootCause | null
    createdAt: string
    startedAt: string | null
    finishedAt: string | null
    cancelRequestedAt: string | null
}

export interface CreatePersistentAgentRunResult {
    created: boolean
    run: AgentRunSnapshot
    pendingApproval: AgentApprovalSnapshot | null
    traceId?: string
}

export interface GetPersistentAgentRunResult {
    run: AgentRunSnapshot
    pendingApproval: AgentApprovalSnapshot | null
    traceId?: string
}

export interface ResolveAgentApprovalInput {
    decision: 'APPROVED' | 'EDITED' | 'REJECTED'
    mutatedArguments?: Record<string, unknown>
    rejectReason?: string
    idempotencyKey: string
}

export interface ResolveAgentApprovalResult {
    applied: boolean
    idempotent: boolean
    approval: AgentApprovalSnapshot
    run: AgentRunSnapshot
}

export interface AgentStreamOptions {
    accessKey?: string
    signal?: AbortSignal
    onEvent: (event: AgentEvent) => void | Promise<void>
    onTraceId?: (traceId: string) => void
}

export interface PersistentAgentStreamOptions extends AgentStreamOptions {
    afterSequence?: number
    onHeartbeat?: () => void
}

export class AgentClientError extends Error {
    readonly code: string
    readonly status?: number

    constructor(code: string, message: string, status?: number, options?: ErrorOptions) {
        super(message, options)
        this.name = 'AgentClientError'
        this.code = code
        this.status = status
    }
}

const agentEventTypes = new Set<AgentEventType>([
    'agent_started',
    'agent_queued',
    'model_started',
    'model_completed',
    'tool_started',
    'tool_completed',
    'approval_required',
    'approval_resolved',
    'text_delta',
    'assistant_message',
    'heartbeat',
    'agent_completed',
    'agent_failed',
    'agent_cancelled',
    'run_completed',
    'run_failed',
    'run_cancelled',
])

const terminalEventTypes = new Set<AgentEventType>([
    'agent_completed',
    'agent_failed',
    'agent_cancelled',
    'run_completed',
    'run_failed',
    'run_cancelled',
])

export async function fetchAgentProviders(signal?: AbortSignal): Promise<AgentProviderInfo[]> {
    const response = await apiFetch('/api/providers', { signal })
    if (!response.ok) throw await toApiError(response)

    const payload = await readJson<{ providers?: unknown }>(response)
    if (!payload || !Array.isArray(payload.providers)) {
        throw new AgentClientError('AGENT_PROVIDER_RESPONSE_INVALID', '模型厂商接口返回格式不正确。')
    }

    return payload.providers
        .filter(isAgentProviderInfo)
        .filter(provider => provider.configured && provider.capabilities.agentTools && provider.agentModels.length > 0)
}

export interface AgentProfileInfo {
    id: string
    name: string
    description: string
    toolNames: string[]
    isAvailable: boolean
    maxModelTurns?: number
}

export async function fetchAgentProfiles(accessKey?: string, signal?: AbortSignal): Promise<AgentProfileInfo[]> {
    const response = await apiFetch('/api/agent/profiles', {
        headers: buildAgentHeaders(accessKey),
        signal,
    })
    if (!response.ok) throw await toApiError(response)

    const payload = await readJson<{ profiles?: unknown }>(response)
    if (!payload || !Array.isArray(payload.profiles)) {
        throw new AgentClientError('AGENT_PROFILE_RESPONSE_INVALID', 'Agent Profile 接口返回格式不正确。')
    }

    return payload.profiles as AgentProfileInfo[]
}

export async function createPersistentAgentRun(
    request: AgentRunRequest,
    options: { accessKey?: string; signal?: AbortSignal; onTraceId?: (traceId: string) => void } = {},
): Promise<CreatePersistentAgentRunResult> {
    const headers = buildAgentHeaders(options.accessKey)
    const idemKey = request.idempotencyKey || request.agentTurnId || crypto.randomUUID()
    headers.set('Idempotency-Key', idemKey)

    let response: Response
    try {
        response = await apiFetch('/api/agent/runs', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                ...request,
                idempotencyKey: idemKey,
            }),
            signal: options.signal,
        })
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    const headerTraceId = readTraceIdHeader(response)
    if (headerTraceId) options.onTraceId?.(headerTraceId)
    if (!response.ok) throw await toApiError(response)
    const payload = await readJson<CreatePersistentAgentRunResult>(response)
    if (!payload || !payload.run || typeof payload.created !== 'boolean') {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', '创建 Agent 后台任务返回格式不正确。')
    }
    const resolvedTraceId = headerTraceId || (typeof payload.run.traceId === 'string' && payload.run.traceId.trim() ? payload.run.traceId.trim() : undefined)
    if (resolvedTraceId && !headerTraceId) options.onTraceId?.(resolvedTraceId)
    payload.run.rootCause = normalizeAgentErrorRootCause(payload.run.rootCause) ?? null
    if (resolvedTraceId) payload.traceId = resolvedTraceId
    return payload
}

export async function getPersistentAgentRun(
    runId: string,
    options: { accessKey?: string; signal?: AbortSignal; onTraceId?: (traceId: string) => void } = {},
): Promise<GetPersistentAgentRunResult> {
    let response: Response
    try {
        response = await apiFetch(`/api/agent/runs/${encodeURIComponent(runId)}`, {
            headers: buildAgentHeaders(options.accessKey, false),
            signal: options.signal,
        })
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    const headerTraceId = readTraceIdHeader(response)
    if (headerTraceId) options.onTraceId?.(headerTraceId)
    if (!response.ok) throw await toApiError(response)
    const payload = await readJson<GetPersistentAgentRunResult>(response)
    if (!payload || !payload.run) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', '查询 Agent 任务快照返回格式不正确。')
    }
    const resolvedTraceId = (typeof payload.run.traceId === 'string' && payload.run.traceId.trim() ? payload.run.traceId.trim() : undefined) || headerTraceId
    if (resolvedTraceId) {
        options.onTraceId?.(resolvedTraceId)
        payload.traceId = resolvedTraceId
    }
    payload.run.rootCause = normalizeAgentErrorRootCause(payload.run.rootCause) ?? null
    return payload
}

export async function streamPersistentAgentRunEvents(
    runId: string,
    options: PersistentAgentStreamOptions,
): Promise<void> {
    const afterSequence = typeof options.afterSequence === 'number' && Number.isInteger(options.afterSequence) && options.afterSequence > 0
        ? options.afterSequence
        : 0
    const headers = buildAgentHeaders(options.accessKey, false)
    headers.set('Accept', 'text/event-stream')
    if (afterSequence > 0) headers.set('Last-Event-ID', String(afterSequence))

    let response: Response
    try {
        response = await apiFetch(`/api/agent/runs/${encodeURIComponent(runId)}/events`, {
            headers,
            signal: options.signal,
        })
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    const headerTraceId = readTraceIdHeader(response)
    if (headerTraceId) options.onTraceId?.(headerTraceId)
    if (!response.ok) throw await toApiError(response)
    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件接口没有返回预期的 SSE 事件流。')
    }
    if (!response.body) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件接口返回了空响应流。')
    }

    const parser = new AgentSseEventParser(runId, afterSequence, options.onEvent, options.onHeartbeat)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    try {
        while (true) {
            const { value, done } = await reader.read()
            if (done) break
            await parser.push(decoder.decode(value, { stream: true }))
        }
        await parser.push(decoder.decode())
        await parser.finish()
    } catch (error) {
        await reader.cancel().catch(() => undefined)
        throw normalizeNetworkError(error, options.signal)
    } finally {
        reader.releaseLock()
    }
}

export async function resolveAgentApproval(
    runId: string,
    approvalId: string,
    input: ResolveAgentApprovalInput,
    options: { accessKey?: string; signal?: AbortSignal } = {},
): Promise<ResolveAgentApprovalResult> {
    const headers = buildAgentHeaders(options.accessKey)
    headers.set('Idempotency-Key', input.idempotencyKey)

    let response: Response
    try {
        response = await apiFetch(
            `/api/agent/runs/${encodeURIComponent(runId)}/approvals/${encodeURIComponent(approvalId)}`,
            {
                method: 'POST',
                headers,
                body: JSON.stringify(input),
                signal: options.signal,
            },
        )
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    if (!response.ok) throw await toApiError(response)
    const payload = await readJson<ResolveAgentApprovalResult>(response)
    if (!payload || !payload.approval || !payload.run) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', '审批提交返回格式不正确。')
    }
    return payload
}

export async function cancelPersistentAgentRun(
    runId: string,
    options: { accessKey?: string; signal?: AbortSignal } = {},
): Promise<AgentRunSnapshot> {
    let response: Response
    try {
        response = await apiFetch(`/api/agent/runs/${encodeURIComponent(runId)}/cancel`, {
            method: 'POST',
            headers: buildAgentHeaders(options.accessKey, false),
            signal: options.signal,
        })
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    if (!response.ok) throw await toApiError(response)
    const payload = await readJson<{ run?: AgentRunSnapshot }>(response)
    if (!payload?.run) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', '取消 Agent 任务返回格式不正确。')
    }
    return payload.run
}

export async function streamAgentRun(
    request: AgentRunRequest,
    options: AgentStreamOptions
): Promise<void> {
    let response: Response
    try {
        response = await apiFetch('/api/agent', {
            method: 'POST',
            headers: buildAgentHeaders(options.accessKey),
            body: JSON.stringify(request),
            signal: options.signal,
        })
    } catch (error) {
        throw normalizeNetworkError(error, options.signal)
    }

    const headerTraceId = readTraceIdHeader(response)
    if (headerTraceId) options.onTraceId?.(headerTraceId)
    if (!response.ok) throw await toApiError(response)
    if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 接口没有返回预期的 NDJSON 事件流。')
    }
    if (!response.body) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 接口返回了空响应流。')
    }

    const parser = new AgentEventParser(options.onEvent)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    try {
        while (true) {
            const { value, done } = await reader.read()
            if (done) break
            await parser.push(decoder.decode(value, { stream: true }))
        }
        await parser.push(decoder.decode())
        await parser.finish()
    } catch (error) {
        await reader.cancel().catch(() => undefined)
        throw normalizeNetworkError(error, options.signal)
    } finally {
        reader.releaseLock()
    }
}

export function loadAgentAccessKey(): string {
    if (typeof sessionStorage === 'undefined') return ''
    return sessionStorage.getItem(AGENT_ACCESS_KEY_STORAGE_KEY) ?? ''
}

export function saveAgentAccessKey(value: string): void {
    if (typeof sessionStorage === 'undefined') return
    const normalized = value.trim()
    if (normalized) sessionStorage.setItem(AGENT_ACCESS_KEY_STORAGE_KEY, normalized)
    else sessionStorage.removeItem(AGENT_ACCESS_KEY_STORAGE_KEY)
}

class AgentSseEventParser {
    private buffer = ''
    private lastSequence: number
    private terminalReceived = false
    private readonly runId: string
    private readonly onEvent: AgentStreamOptions['onEvent']
    private readonly onHeartbeat?: () => void

    constructor(
        runId: string,
        afterSequence: number,
        onEvent: AgentStreamOptions['onEvent'],
        onHeartbeat?: () => void,
    ) {
        this.runId = runId
        this.lastSequence = afterSequence
        this.onEvent = onEvent
        this.onHeartbeat = onHeartbeat
    }

    async push(chunk: string): Promise<void> {
        this.buffer += chunk
        const blocks = this.buffer.split(/\r?\n\r?\n/)
        this.buffer = blocks.pop() ?? ''
        for (const block of blocks) await this.consume(block)
    }

    async finish(): Promise<void> {
        if (this.buffer.trim()) await this.consume(this.buffer)
        this.buffer = ''
        if (!this.terminalReceived) {
            throw new AgentClientError('AGENT_STREAM_INCOMPLETE', 'Agent 事件流在终态返回前已结束。')
        }
    }

    private async consume(block: string): Promise<void> {
        if (!block.trim() || this.terminalReceived) return
        if (block.trimStart().startsWith(':')) {
            this.onHeartbeat?.()
            return
        }
        const lines = block.split(/\r?\n/)
        const rawId = lines.find(line => line.startsWith('id:'))?.slice(3).trim()
        const eventType = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
        const dataText = lines
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart())
            .join('\n')
        if (!rawId || !eventType || !dataText || !/^[1-9][0-9]*$/.test(rawId)) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent SSE 事件缺少有效的 id、event 或 data。')
        }

        let value: unknown
        try {
            value = JSON.parse(dataText)
        } catch (error) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent SSE 事件包含无效 JSON。', undefined, { cause: error })
        }

        if (!isRecord(value) || value.version !== AGENT_EVENT_VERSION) {
            throw new AgentClientError('AGENT_PROTOCOL_VERSION_UNSUPPORTED', '不支持的 Agent SSE 事件版本。')
        }
        const sequence = Number(value.sequence)
        const rawType = typeof value.type === 'string' ? value.type : eventType
        const timestamp = typeof value.timestamp === 'string' ? value.timestamp : new Date().toISOString()
        const data = isRecord(value.data) ? value.data : {}
        const runId = typeof value.runId === 'string' ? value.runId : this.runId
        if (!Number.isInteger(sequence) || sequence !== Number(rawId) || runId !== this.runId) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent SSE 事件标识或序号不一致。')
        }
        if (sequence <= this.lastSequence) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent SSE 事件序号未单调递增。')
        }
        if (!agentEventTypes.has(rawType as AgentEventType)) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', `未知的 Agent 事件类型 ${rawType}。`)
        }

        const normalizedType = normalizeSseEventType(rawType as AgentEventType)
        const step = typeof data.step === 'number' && Number.isInteger(data.step) && data.step >= 0 ? data.step : 0
        const event: AgentEvent = {
            version: AGENT_EVENT_VERSION,
            sequence,
            requestId: typeof data.requestId === 'string' && data.requestId ? data.requestId : runId,
            agentRunId: runId,
            step,
            timestamp,
            type: normalizedType,
            data,
        }

        this.lastSequence = sequence
        if (terminalEventTypes.has(rawType as AgentEventType)) {
            this.terminalReceived = true
        }
        await this.onEvent(event)
    }
}

function normalizeSseEventType(type: AgentEventType): AgentEventType {
    if (type === 'run_completed') return 'agent_completed'
    if (type === 'run_failed') return 'agent_failed'
    if (type === 'run_cancelled') return 'agent_cancelled'
    return type
}

class AgentEventParser {
    private buffer = ''
    private sequence = 0
    private requestId = ''
    private agentRunId = ''
    private terminalReceived = false
    private readonly onEvent: AgentStreamOptions['onEvent']

    constructor(onEvent: AgentStreamOptions['onEvent']) {
        this.onEvent = onEvent
    }

    async push(chunk: string): Promise<void> {
        this.buffer += chunk
        const lines = this.buffer.split(/\r?\n/)
        this.buffer = lines.pop() ?? ''
        for (const line of lines) await this.consume(line)
    }

    async finish(): Promise<void> {
        if (this.buffer.trim()) await this.consume(this.buffer)
        this.buffer = ''
        if (!this.terminalReceived) {
            throw new AgentClientError('AGENT_STREAM_INCOMPLETE', 'Agent 事件流在终态返回前已结束。')
        }
    }

    private async consume(line: string): Promise<void> {
        if (!line.trim() || this.terminalReceived) return

        let value: unknown
        try {
            value = JSON.parse(line)
        } catch (error) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件流包含无效 JSON。', undefined, { cause: error })
        }

        const event = parseAgentEvent(value)
        if (event.sequence !== this.sequence + 1) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件序号不连续。')
        }
        if (this.sequence === 0) {
            this.requestId = event.requestId
            this.agentRunId = event.agentRunId
        } else if (event.requestId !== this.requestId || event.agentRunId !== this.agentRunId) {
            throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件运行标识在流中发生变化。')
        }

        this.sequence = event.sequence
        if (terminalEventTypes.has(event.type)) this.terminalReceived = true
        await this.onEvent(event)
    }
}

function parseAgentEvent(value: unknown): AgentEvent {
    if (!isRecord(value)) throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件必须是对象。')
    if (value.version !== AGENT_EVENT_VERSION) {
        throw new AgentClientError('AGENT_PROTOCOL_VERSION_UNSUPPORTED', `不支持 Agent 事件协议版本 ${String(value.version)}。`)
    }
    if (!Number.isInteger(value.sequence) || (value.sequence as number) < 1) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件序号无效。')
    }
    if (!Number.isInteger(value.step) || (value.step as number) < 0) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件步骤无效。')
    }
    if (typeof value.requestId !== 'string' || !value.requestId || typeof value.agentRunId !== 'string' || !value.agentRunId) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件缺少运行标识。')
    }
    if (typeof value.timestamp !== 'string' || Number.isNaN(Date.parse(value.timestamp))) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件时间无效。')
    }
    if (typeof value.type !== 'string' || !agentEventTypes.has(value.type as AgentEventType)) {
        throw new AgentClientError('AGENT_PROTOCOL_ERROR', `未知的 Agent 事件类型 ${String(value.type)}。`)
    }
    if (!isRecord(value.data)) throw new AgentClientError('AGENT_PROTOCOL_ERROR', 'Agent 事件 data 必须是对象。')

    return value as unknown as AgentEvent
}

function readTraceIdHeader(response: Response): string | undefined {
    const value = response.headers.get('x-trace-id')?.trim()
    return value ? value : undefined
}

function buildAgentHeaders(accessKey: string | undefined, includeJsonContentType = true): Headers {
    const headers = new Headers()
    if (includeJsonContentType) headers.set('Content-Type', 'application/json')
    const normalized = accessKey?.trim()
    if (normalized) headers.set('x-agent-api-key', normalized)
    return headers
}

async function toApiError(response: Response): Promise<AgentClientError> {
    const payload = await readJson<{ error?: unknown; message?: unknown; code?: unknown }>(response)
    const code = typeof payload?.code === 'string' ? payload.code : `HTTP_${response.status}`
    const message = typeof payload?.error === 'string'
        ? payload.error
        : typeof payload?.message === 'string'
            ? payload.message
            : `Agent 请求失败，HTTP ${response.status}。`
    return new AgentClientError(code, message, response.status)
}

async function readJson<T>(response: Response): Promise<T | null> {
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) return null
    return response.json().catch(() => null) as Promise<T | null>
}

function normalizeNetworkError(error: unknown, signal?: AbortSignal): AgentClientError {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        return new AgentClientError('CLIENT_ABORTED', 'Agent 请求已取消。', undefined, { cause: error })
    }
    if (error instanceof AgentClientError) return error
    return new AgentClientError(
        'AGENT_NETWORK_ERROR',
        error instanceof Error ? error.message : '无法连接 Agent 接口。',
        undefined,
        { cause: error }
    )
}

function isAgentProviderInfo(value: unknown): value is AgentProviderInfo {
    return isRecord(value)
        && isAgentProviderId(value.id)
        && typeof value.name === 'string'
        && typeof value.defaultModel === 'string'
        && typeof value.configured === 'boolean'
        && isRecord(value.capabilities)
        && typeof value.capabilities.chatStream === 'boolean'
        && typeof value.capabilities.agentTools === 'boolean'
        && Array.isArray(value.agentModels)
        && value.agentModels.every(model => typeof model === 'string')
}

export async function uploadExcelWorkbook(
    file: File,
    accessKey?: string,
    signal?: AbortSignal
): Promise<ExcelWorkbookUploadResult> {
    if (!isValidExcelFile(file)) {
        throw new AgentClientError('INVALID_FILE_TYPE', '仅支持上传 .xlsx 格式的 Excel 表格文件。')
    }

    const formData = new FormData()
    formData.append('file', file)

    const headers: Record<string, string> = {}
    const normalizedKey = accessKey?.trim()
    if (normalizedKey) headers['x-agent-api-key'] = normalizedKey

    const response = await apiFetch('/api/excel/upload', {
        method: 'POST',
        headers,
        body: formData,
        signal,
    })

    if (!response.ok) {
        throw await toApiError(response)
    }

    const data = await response.json()
    return data as ExcelWorkbookUploadResult
}

export function getExcelWorkbookDownloadUrl(workbookId: string, revision?: number, accessKey?: string): string {
    const params = new URLSearchParams()
    if (revision !== undefined) params.set('revision', String(revision))
    if (accessKey?.trim()) params.set('accessKey', accessKey.trim())
    const query = params.toString()
    return `/api/excel/${encodeURIComponent(workbookId)}/download${query ? `?${query}` : ''}`
}

export async function fetchExcelWorkbookMeta(
    workbookId: string,
    accessKey?: string,
    signal?: AbortSignal,
    revision?: number
): Promise<ExcelWorkbookMeta> {
    const headers: Record<string, string> = {}
    const normalizedKey = accessKey?.trim()
    if (normalizedKey) headers['x-agent-api-key'] = normalizedKey

    const revisionQuery = revision === undefined ? '' : `?revision=${encodeURIComponent(String(revision))}`
    const response = await apiFetch(`/api/excel/${encodeURIComponent(workbookId)}/meta${revisionQuery}`, {
        method: 'GET',
        headers,
        signal,
    })

    if (!response.ok) {
        throw await toApiError(response)
    }

    return await response.json() as ExcelWorkbookMeta
}

export async function downloadExcelWorkbookFile(
    workbookId: string,
    fileName: string,
    revision?: number,
    accessKey?: string
): Promise<void> {
    const headers: Record<string, string> = {}
    const normalizedKey = accessKey?.trim()
    if (normalizedKey) headers['x-agent-api-key'] = normalizedKey

    const url = getExcelWorkbookDownloadUrl(workbookId, revision)
    const response = await apiFetch(url, { headers })
    if (!response.ok) {
        throw await toApiError(response)
    }

    const blob = await response.blob()
    const downloadUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = fileName || `workbook_${workbookId}_v${revision ?? 1}.xlsx`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => {
        URL.revokeObjectURL(downloadUrl)
    }, 1500)
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}
