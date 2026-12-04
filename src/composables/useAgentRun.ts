import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import type { AgentStoredExecution } from '../services/agentPersistence'
import {
    AgentClientError,
    cancelPersistentAgentRun,
    createPersistentAgentRun,
    getPersistentAgentRun,
    resolveAgentApproval,
    streamPersistentAgentRunEvents,
    type AgentApprovalSnapshot,
    type AgentEvent,
    type AgentRunRequest,
    type AgentUsage,
} from '../services/agent'

export type AgentRunStatus =
    | 'idle'
    | 'connecting'
    | 'queued'
    | 'running'
    | 'using_tool'
    | 'waiting_approval'
    | 'cancelling'
    | 'completed'
    | 'failed'
    | 'cancelled'

export interface AgentRunSummary {
    finishReason: string
    modelTurns: number
    toolCallCount: number
    usage: AgentUsage | null
    workbookStatus?: string
    workbookId?: string
    filename?: string
    newRevision?: number
    artifactFileId?: string
}

export interface AgentRunStartOptions {
    onRunCreated?: (runId: string) => void | Promise<void>
}

export interface SubmitApprovalOptions {
    decision: 'APPROVED' | 'EDITED' | 'REJECTED'
    mutatedArguments?: Record<string, unknown>
    rejectReason?: string
    accessKey?: string
}

const maxReconnectAttempts = 5

export function useAgentRun() {
    const status = ref<AgentRunStatus>('idle')
    const events = ref<AgentEvent[]>([])
    const answer = ref('')
    const errorCode = ref('')
    const errorMessage = ref('')
    const requestId = ref('')
    const agentRunId = ref('')
    const currentStep = ref(0)
    const maxModelTurns = ref(8)
    const lastHeartbeatAt = ref('')
    const lastSequence = ref(0)
    const summary = ref<AgentRunSummary | null>(null)
    const pendingApproval = ref<AgentApprovalSnapshot | null>(null)
    const approvalSubmitting = ref(false)
    const approvalError = ref('')
    const controller = shallowRef<AbortController | null>(null)

    let runGeneration = 0
    let terminalReceived = false
    let activeAccessKey = ''
    let currentApprovalIdemKey = ''
    let activeStreamRunId = ''

    const isRunning = computed(() => [
        'connecting',
        'queued',
        'running',
        'using_tool',
        'cancelling',
    ].includes(status.value))

    const isWaitingApproval = computed(() => status.value === 'waiting_approval')
    const isBusy = computed(() => isRunning.value || isWaitingApproval.value)

    async function run(
        request: AgentRunRequest,
        accessKey?: string,
        options: AgentRunStartOptions = {},
    ): Promise<void> {
        if (isBusy.value) return
        resetRunState()
        status.value = 'connecting'
        activeAccessKey = accessKey ?? ''
        const generation = ++runGeneration
        const activeController = new AbortController()
        controller.value = activeController

        try {
            const created = await createPersistentAgentRun(request, {
                accessKey,
                signal: activeController.signal,
            })
            if (generation !== runGeneration) return

            agentRunId.value = created.run.runId
            requestId.value = created.run.runId
            await options.onRunCreated?.(created.run.runId)

            if (created.pendingApproval) {
                setPendingApproval(created.pendingApproval)
            }
            if (created.run.outputText) {
                answer.value = created.run.outputText
            }

            await streamWithReconnect(created.run.runId, accessKey, generation, activeController)
        } catch (error) {
            handleStreamFailure(error, generation)
        } finally {
            if (generation === runGeneration) {
                activeStreamRunId = ''
                controller.value = null
            }
        }
    }

    async function attachExistingRun(runId: string, accessKey?: string): Promise<void> {
        if (!runId) return
        disconnectStream()
        resetRunState()
        status.value = 'connecting'
        activeAccessKey = accessKey ?? ''
        const generation = ++runGeneration
        const activeController = new AbortController()
        controller.value = activeController
        agentRunId.value = runId
        requestId.value = runId

        try {
            const snapshot = await getPersistentAgentRun(runId, {
                accessKey,
                signal: activeController.signal,
            })
            if (generation !== runGeneration) return

            if (snapshot.run.outputText) answer.value = snapshot.run.outputText
            if (snapshot.pendingApproval) setPendingApproval(snapshot.pendingApproval)
            if (snapshot.run.status === 'waiting_approval') status.value = 'waiting_approval'

            await streamWithReconnect(runId, accessKey, generation, activeController)
        } catch (error) {
            handleStreamFailure(error, generation)
        } finally {
            if (generation === runGeneration) {
                activeStreamRunId = ''
                controller.value = null
            }
        }
    }

    async function submitApproval(options: SubmitApprovalOptions): Promise<boolean> {
        const currentRunId = agentRunId.value
        const approval = pendingApproval.value
        if (!currentRunId || !approval || approvalSubmitting.value) return false

        const keyToUse = options.accessKey ?? activeAccessKey
        if (!currentApprovalIdemKey) {
            currentApprovalIdemKey = crypto.randomUUID()
        }

        approvalSubmitting.value = true
        approvalError.value = ''
        try {
            const result = await resolveAgentApproval(
                currentRunId,
                approval.approvalId,
                {
                    decision: options.decision,
                    mutatedArguments: options.mutatedArguments,
                    rejectReason: options.rejectReason,
                    idempotencyKey: currentApprovalIdemKey,
                },
                { accessKey: keyToUse },
            )
            currentApprovalIdemKey = ''
            pendingApproval.value = null
            status.value = result.run.status === 'waiting_approval' ? 'waiting_approval' : 'running'

            // 若当前页面未挂着该 Run 的 SSE 流（例如刷新重连后），主动续接 SSE 流直至终态
            if (!terminalReceived && activeStreamRunId !== currentRunId) {
                const generation = runGeneration
                const activeController = new AbortController()
                controller.value = activeController
                void streamWithReconnect(currentRunId, keyToUse, generation, activeController)
                    .catch(error => handleStreamFailure(error, generation))
                    .finally(() => {
                        if (generation === runGeneration) {
                            activeStreamRunId = ''
                            controller.value = null
                        }
                    })
            }
            return true
        } catch (error) {
            const clientError = error instanceof AgentClientError
                ? error
                : new AgentClientError('APPROVAL_SUBMIT_FAILED', error instanceof Error ? error.message : '提交审批失败。')
            approvalError.value = clientError.message
            return false
        } finally {
            approvalSubmitting.value = false
        }
    }

    async function streamWithReconnect(
        runId: string,
        accessKey: string | undefined,
        generation: number,
        activeController: AbortController,
    ): Promise<void> {
        activeStreamRunId = runId
        let attempt = 0

        while (generation === runGeneration && !terminalReceived && !activeController.signal.aborted) {
            try {
                await streamPersistentAgentRunEvents(runId, {
                    accessKey,
                    afterSequence: lastSequence.value,
                    signal: activeController.signal,
                    onHeartbeat: () => {
                        if (generation === runGeneration) {
                            lastHeartbeatAt.value = new Date().toISOString()
                        }
                    },
                    onEvent: event => {
                        if (generation !== runGeneration || terminalReceived) return
                        applyEvent(event)
                    },
                })
                if (terminalReceived || activeController.signal.aborted) return
            } catch (error) {
                if (generation !== runGeneration || terminalReceived) return
                if (error instanceof AgentClientError && error.code === 'CLIENT_ABORTED') {
                    return
                }
                if (error instanceof AgentClientError && (error.status === 401 || error.status === 403 || error.status === 404)) {
                    throw error
                }
                if (attempt >= maxReconnectAttempts) {
                    throw error
                }
                attempt += 1
                const delayMs = Math.min(4000, 500 * (2 ** (attempt - 1)))
                await waitWithSignal(delayMs, activeController.signal)
            }
        }
    }

    function handleStreamFailure(error: unknown, generation: number): void {
        if (generation !== runGeneration || terminalReceived) return
        const clientError = error instanceof AgentClientError
            ? error
            : new AgentClientError('AGENT_CLIENT_ERROR', error instanceof Error ? error.message : 'Agent 运行失败。')
        if (clientError.code === 'CLIENT_ABORTED' && status.value !== 'cancelling') {
            return
        }
        errorCode.value = clientError.code
        errorMessage.value = clientError.message
        status.value = clientError.code === 'CLIENT_ABORTED' ? 'cancelled' : 'failed'
        pendingApproval.value = null
        terminalReceived = true
    }

    async function cancel(): Promise<void> {
        if (terminalReceived) return
        const currentRunId = agentRunId.value
        status.value = 'cancelling'
        if (currentRunId) {
            try {
                const updated = await cancelPersistentAgentRun(currentRunId, { accessKey: activeAccessKey })
                if (updated.status === 'cancelled') {
                    pendingApproval.value = null
                    errorCode.value = updated.errorCode || 'CLIENT_ABORTED'
                    errorMessage.value = updated.errorMessage || 'Agent 运行已取消。'
                    status.value = 'cancelled'
                    terminalReceived = true
                }
            } catch {
                // Fall back to aborting local stream when backend cancel fails or already settled.
            }
        }
        controller.value?.abort()
    }

    function disconnectStream(): void {
        activeStreamRunId = ''
        controller.value?.abort()
        controller.value = null
    }

    function reset(): void {
        disconnectStream()
        runGeneration += 1
        resetRunState()
    }

    function setPendingApproval(approval: AgentApprovalSnapshot): void {
        if (pendingApproval.value?.approvalId !== approval.approvalId) {
            currentApprovalIdemKey = crypto.randomUUID()
        }
        pendingApproval.value = approval
        approvalError.value = ''
    }

    function applyEvent(event: AgentEvent): void {
        if (event.sequence <= lastSequence.value) return
        lastSequence.value = event.sequence
        events.value.push(event)
        requestId.value = event.requestId
        agentRunId.value = event.agentRunId
        currentStep.value = event.step

        switch (event.type) {
            case 'agent_started':
                if (typeof event.data?.maxModelTurns === 'number') {
                    maxModelTurns.value = event.data.maxModelTurns
                }
                status.value = 'running'
                break
            case 'model_started':
            case 'model_completed':
                status.value = 'running'
                break
            case 'agent_queued':
                status.value = 'queued'
                break
            case 'tool_started':
                status.value = 'using_tool'
                break
            case 'tool_completed':
                status.value = 'running'
                break
            case 'approval_required': {
                const approvalId = readString(event.data.approvalId)
                const toolCallId = readString(event.data.toolCallId)
                const toolName = readString(event.data.toolName)
                const riskLevel = event.data.riskLevel === 'high' ? 'high' : 'medium'
                const expiresAt = readString(event.data.expiresAt)
                if (approvalId && toolName) {
                    setPendingApproval({
                        approvalId,
                        runId: event.agentRunId,
                        step: event.step,
                        toolCallId,
                        toolName,
                        riskLevel,
                        originalArguments: event.data.originalArguments ?? {},
                        decision: 'PENDING',
                        mutatedArguments: null,
                        rejectReason: null,
                        decidedBy: null,
                        decidedAt: null,
                        expiresAt,
                        createdAt: event.timestamp,
                        reason: typeof event.data.reason === 'string' ? event.data.reason : undefined,
                    })
                }
                status.value = 'waiting_approval'
                break
            }
            case 'approval_resolved':
                pendingApproval.value = null
                currentApprovalIdemKey = ''
                approvalError.value = ''
                status.value = 'running'
                break
            case 'assistant_message':
                answer.value = readString(event.data.content)
                break
            case 'heartbeat':
                lastHeartbeatAt.value = event.timestamp
                break
            case 'agent_completed':
            case 'run_completed':
                summary.value = {
                    finishReason: readString(event.data.finishReason, 'unknown'),
                    modelTurns: readNumber(event.data.modelTurns),
                    toolCallCount: readNumber(event.data.toolCallCount),
                    usage: readUsage(event.data.usage),
                    workbookStatus: typeof event.data.workbookStatus === 'string' ? event.data.workbookStatus : undefined,
                    workbookId: typeof event.data.workbookId === 'string' ? event.data.workbookId : undefined,
                    filename: typeof event.data.filename === 'string' ? event.data.filename : undefined,
                    newRevision: typeof event.data.newRevision === 'number' ? event.data.newRevision : undefined,
                    artifactFileId: typeof event.data.artifactFileId === 'string' ? event.data.artifactFileId : undefined,
                }
                pendingApproval.value = null
                status.value = 'completed'
                terminalReceived = true
                break
            case 'agent_failed':
            case 'run_failed':
                errorCode.value = readString(event.data.code, readString(event.data.errorCode, 'AGENT_FAILED'))
                errorMessage.value = readString(event.data.message, 'Agent 运行失败。')
                pendingApproval.value = null
                status.value = 'failed'
                terminalReceived = true
                break
            case 'agent_cancelled':
            case 'run_cancelled':
                errorCode.value = readString(event.data.code, 'CLIENT_ABORTED')
                errorMessage.value = readString(event.data.message, 'Agent 请求已取消。')
                pendingApproval.value = null
                status.value = 'cancelled'
                terminalReceived = true
                break
        }
    }

    function resetRunState(): void {
        terminalReceived = false
        activeStreamRunId = ''
        currentApprovalIdemKey = ''
        status.value = 'idle'
        events.value = []
        answer.value = ''
        errorCode.value = ''
        errorMessage.value = ''
        requestId.value = ''
        agentRunId.value = ''
        currentStep.value = 0
        maxModelTurns.value = 8
        lastHeartbeatAt.value = ''
        lastSequence.value = 0
        summary.value = null
        pendingApproval.value = null
        approvalSubmitting.value = false
        approvalError.value = ''
    }

    function exportSnapshot(): AgentStoredExecution {
        const finalStatus: 'completed' | 'failed' | 'cancelled' =
            status.value === 'completed'
                ? 'completed'
                : status.value === 'cancelled' || status.value === 'cancelling'
                    ? 'cancelled'
                    : 'failed'

        return {
            agentRunId: agentRunId.value || undefined,
            requestId: requestId.value || undefined,
            status: finalStatus,
            currentStep: currentStep.value,
            events: [...events.value],
            summary: summary.value ? { ...summary.value } : null,
            errorCode: errorCode.value || undefined,
            errorMessage: errorMessage.value || undefined,
            createdAt: Date.now(),
        }
    }

    function loadSnapshot(snapshot: AgentStoredExecution): void {
        reset()
        status.value = snapshot.status
        events.value = [...snapshot.events]
        currentStep.value = snapshot.currentStep
        requestId.value = snapshot.requestId || ''
        agentRunId.value = snapshot.agentRunId || ''
        summary.value = snapshot.summary ? { ...snapshot.summary } : null
        errorCode.value = snapshot.errorCode || ''
        errorMessage.value = snapshot.errorMessage || ''
    }

    // 页面卸载只断开 SSE 订阅，绝不向后端发取消请求
    onBeforeUnmount(disconnectStream)

    return {
        status,
        events,
        answer,
        errorCode,
        errorMessage,
        requestId,
        agentRunId,
        currentStep,
        maxModelTurns,
        lastHeartbeatAt,
        lastSequence,
        summary,
        pendingApproval,
        approvalSubmitting,
        approvalError,
        isRunning,
        isWaitingApproval,
        isBusy,
        run,
        attachExistingRun,
        submitApproval,
        cancel,
        disconnectStream,
        reset,
        exportSnapshot,
        loadSnapshot,
    }
}

function waitWithSignal(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
        return Promise.reject(new AgentClientError('CLIENT_ABORTED', 'Agent 请求已取消。'))
    }
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort)
            resolve()
        }, ms)
        const onAbort = () => {
            clearTimeout(timer)
            reject(new AgentClientError('CLIENT_ABORTED', 'Agent 请求已取消。'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

function readString(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback
}

function readNumber(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readUsage(value: unknown): AgentUsage | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const usage = value as Record<string, unknown>
    const inputTokens = readOptionalNumber(usage.inputTokens)
    const outputTokens = readOptionalNumber(usage.outputTokens)
    return inputTokens === undefined && outputTokens === undefined
        ? null
        : { inputTokens, outputTokens }
}

function readOptionalNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
