import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import type { AgentStoredExecution } from '../services/agentPersistence'
import {
    AgentClientError,
    cancelPersistentAgentRun,
    createPersistentAgentRun,
    getPersistentAgentRun,
    normalizeAgentErrorRootCause,
    resolveAgentApproval,
    streamPersistentAgentRunEvents,
    type AgentApprovalSnapshot,
    type AgentErrorRootCause,
    type AgentEvent,
    type AgentRunRequest,
    type AgentRunSnapshot,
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
    traceId?: string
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
const cancelFallbackTimeoutMs = 3000

export function useAgentRun() {
    const status = ref<AgentRunStatus>('idle')
    const events = ref<AgentEvent[]>([])
    const answer = ref('')
    const errorCode = ref('')
    const errorMessage = ref('')
    const errorRootCause = ref<AgentErrorRootCause | null>(null)
    const requestId = ref('')
    const traceId = ref('')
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
    let cancelFallbackTimer: ReturnType<typeof setTimeout> | null = null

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
                onTraceId: id => {
                    if (generation === runGeneration && id) traceId.value = id
                },
            })
            if (generation !== runGeneration) return

            agentRunId.value = created.run.runId
            requestId.value = created.run.runId
            if (typeof created.run.traceId === 'string' && created.run.traceId.trim()) {
                traceId.value = created.run.traceId.trim()
            } else if (created.traceId) {
                traceId.value = created.traceId
            }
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
                if (controller.value === activeController) {
                    controller.value = null
                }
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
                onTraceId: id => {
                    if (generation === runGeneration && id && !traceId.value) traceId.value = id
                },
            })
            if (generation !== runGeneration) return

            if (typeof snapshot.run.traceId === 'string' && snapshot.run.traceId.trim()) {
                traceId.value = snapshot.run.traceId.trim()
            } else if (snapshot.traceId) {
                traceId.value = snapshot.traceId
            }
            if (snapshot.run.status === 'failed') {
                errorRootCause.value = normalizeAgentErrorRootCause(snapshot.run.rootCause) ?? null
            }
            if (snapshot.run.outputText) answer.value = snapshot.run.outputText
            if (snapshot.pendingApproval) setPendingApproval(snapshot.pendingApproval)
            if (snapshot.run.status === 'waiting_approval') status.value = 'waiting_approval'

            await streamWithReconnect(runId, accessKey, generation, activeController)
            if (generation === runGeneration && !terminalReceived && ['completed', 'failed', 'cancelled'].includes(snapshot.run.status)) {
                applyTerminalSnapshot(snapshot.run)
            }
        } catch (error) {
            handleStreamFailure(error, generation)
        } finally {
            if (generation === runGeneration) {
                activeStreamRunId = ''
                if (controller.value === activeController) {
                    controller.value = null
                }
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

            // 若 SSE 此前在挂起期间因达到重连上限而静默退出，提交审批后主动补连 SSE 直至终态
            if (!terminalReceived && activeStreamRunId !== currentRunId) {
                const generation = runGeneration
                const activeController = new AbortController()
                controller.value = activeController
                void streamWithReconnect(currentRunId, keyToUse, generation, activeController)
                    .catch(error => handleStreamFailure(error, generation))
                    .finally(() => {
                        if (generation === runGeneration) {
                            activeStreamRunId = ''
                            if (controller.value === activeController) {
                                controller.value = null
                            }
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
                    onTraceId: id => {
                        if (generation === runGeneration && !terminalReceived && id && !traceId.value) {
                            traceId.value = id
                        }
                    },
                    onHeartbeat: () => {
                        if (generation === runGeneration) {
                            attempt = 0
                            lastHeartbeatAt.value = new Date().toISOString()
                        }
                    },
                    onEvent: event => {
                        if (generation !== runGeneration || terminalReceived) return
                        attempt = 0
                        applyEvent(event)
                    },
                })
                if (terminalReceived || activeController.signal.aborted) return
            } catch (error) {
                if (generation !== runGeneration || terminalReceived) return
                if (error instanceof AgentClientError && error.code === 'CLIENT_ABORTED') {
                    if (status.value === 'cancelling' && !terminalReceived) {
                        clearCancelFallbackTimer()
                        pendingApproval.value = null
                        errorCode.value = 'CLIENT_ABORTED'
                        errorMessage.value = 'Agent 运行已取消。'
                        status.value = 'cancelled'
                        terminalReceived = true
                    }
                    return
                }
                if (error instanceof AgentClientError && (error.status === 401 || error.status === 403 || error.status === 404)) {
                    throw error
                }

                // 处于 waiting_approval 长等待期间断流时，先核对后端真实状态，绝不误销毁审批卡片
                if (status.value === 'waiting_approval') {
                    let snapshot: Awaited<ReturnType<typeof getPersistentAgentRun>> | null = null
                    try {
                        snapshot = await getPersistentAgentRun(runId, {
                            accessKey,
                            signal: activeController.signal,
                        })
                    } catch (snapError) {
                        if (snapError instanceof AgentClientError && snapError.code === 'CLIENT_ABORTED') {
                            return
                        }
                    }
                    if (generation !== runGeneration || terminalReceived) return

                    if (snapshot) {
                        if (snapshot.run.status === 'waiting_approval') {
                            if (snapshot.pendingApproval) {
                                setPendingApproval(snapshot.pendingApproval)
                            }
                            if (attempt >= maxReconnectAttempts) {
                                activeStreamRunId = ''
                                return
                            }
                            attempt += 1
                            const delayMs = Math.min(4000, 500 * (2 ** (attempt - 1)))
                            await waitWithSignal(delayMs, activeController.signal)
                            continue
                        }

                        if (['completed', 'failed', 'cancelled'].includes(snapshot.run.status)) {
                            if (snapshot.run.lastSequence > lastSequence.value) {
                                try {
                                    await streamPersistentAgentRunEvents(runId, {
                                        accessKey,
                                        afterSequence: lastSequence.value,
                                        signal: activeController.signal,
                                        onEvent: event => {
                                            if (generation !== runGeneration || terminalReceived) return
                                            applyEvent(event)
                                        },
                                    })
                                } catch {
                                    // 若事件补拉失败，下面按快照终态直接收敛
                                }
                            }
                            if (generation !== runGeneration || terminalReceived) return
                            applyTerminalSnapshot(snapshot.run)
                            return
                        }

                        pendingApproval.value = null
                        status.value = snapshot.run.status === 'queued' ? 'queued' : 'running'
                    } else if (attempt >= maxReconnectAttempts) {
                        activeStreamRunId = ''
                        return
                    }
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

    function applyTerminalSnapshot(runSnap: AgentRunSnapshot): void {
        clearCancelFallbackTimer()
        pendingApproval.value = null
        if (typeof runSnap.traceId === 'string' && runSnap.traceId.trim()) {
            traceId.value = runSnap.traceId.trim()
        }
        if (runSnap.outputText) {
            answer.value = runSnap.outputText
        }
        if (runSnap.status === 'completed') {
            status.value = 'completed'
        } else if (runSnap.status === 'cancelled') {
            errorCode.value = runSnap.errorCode || 'CLIENT_ABORTED'
            errorMessage.value = runSnap.errorMessage || 'Agent 运行已取消。'
            status.value = 'cancelled'
        } else {
            errorCode.value = runSnap.errorCode || 'AGENT_FAILED'
            errorMessage.value = runSnap.errorMessage || 'Agent 运行失败。'
            errorRootCause.value = normalizeAgentErrorRootCause(runSnap.rootCause) ?? errorRootCause.value
            status.value = 'failed'
        }
        terminalReceived = true
    }

    function handleStreamFailure(error: unknown, generation: number): void {
        if (generation !== runGeneration || terminalReceived) return
        clearCancelFallbackTimer()
        const clientError = error instanceof AgentClientError
            ? error
            : new AgentClientError('AGENT_CLIENT_ERROR', error instanceof Error ? error.message : 'Agent 运行失败。')
        if (clientError.code === 'CLIENT_ABORTED') {
            if (status.value === 'cancelling') {
                pendingApproval.value = null
                errorCode.value = 'CLIENT_ABORTED'
                errorMessage.value = 'Agent 运行已取消。'
                status.value = 'cancelled'
                terminalReceived = true
            }
            return
        }
        errorCode.value = clientError.code
        errorMessage.value = clientError.message
        status.value = 'failed'
        pendingApproval.value = null
        terminalReceived = true
    }

    async function cancel(): Promise<void> {
        if (terminalReceived) return
        const targetGeneration = runGeneration
        const currentRunId = agentRunId.value
        status.value = 'cancelling'

        if (!currentRunId) {
            controller.value?.abort()
            pendingApproval.value = null
            errorCode.value = 'CLIENT_ABORTED'
            errorMessage.value = 'Agent 请求已取消。'
            status.value = 'cancelled'
            terminalReceived = true
            return
        }

        try {
            const updated = await cancelPersistentAgentRun(currentRunId, { accessKey: activeAccessKey })
            if (targetGeneration !== runGeneration || terminalReceived) return

            if (updated.status === 'cancelled') {
                clearCancelFallbackTimer()
                pendingApproval.value = null
                errorCode.value = updated.errorCode || 'CLIENT_ABORTED'
                errorMessage.value = updated.errorMessage || 'Agent 运行已取消。'
                status.value = 'cancelled'
                terminalReceived = true
                controller.value?.abort()
                return
            }

            // 后端任务仍在运行并将在收尾后推送 run_cancelled：保留 SSE 订阅等待终态，同时加 3s 兜底定时器
            if (!controller.value || activeStreamRunId !== currentRunId) {
                const activeController = new AbortController()
                controller.value = activeController
                void streamWithReconnect(currentRunId, activeAccessKey, targetGeneration, activeController)
                    .catch(error => handleStreamFailure(error, targetGeneration))
                    .finally(() => {
                        if (targetGeneration === runGeneration) {
                            activeStreamRunId = ''
                            if (controller.value === activeController) {
                                controller.value = null
                            }
                        }
                    })
            }

            clearCancelFallbackTimer()
            cancelFallbackTimer = setTimeout(() => {
                cancelFallbackTimer = null
                if (targetGeneration !== runGeneration || terminalReceived) return
                pendingApproval.value = null
                errorCode.value = 'CLIENT_ABORTED'
                errorMessage.value = 'Agent 运行已取消。'
                status.value = 'cancelled'
                terminalReceived = true
                controller.value?.abort()
            }, cancelFallbackTimeoutMs)
        } catch {
            if (targetGeneration !== runGeneration || terminalReceived) return
            clearCancelFallbackTimer()
            pendingApproval.value = null
            errorCode.value = 'CLIENT_ABORTED'
            errorMessage.value = 'Agent 运行已取消。'
            status.value = 'cancelled'
            terminalReceived = true
            controller.value?.abort()
        }
    }

    function clearCancelFallbackTimer(): void {
        if (cancelFallbackTimer) {
            clearTimeout(cancelFallbackTimer)
            cancelFallbackTimer = null
        }
    }

    function disconnectStream(): void {
        clearCancelFallbackTimer()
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
        // text_delta 高频到达时不写入时间轴事件数组，避免重渲染与本地快照膨胀
        if (event.type !== 'text_delta') {
            events.value.push(event)
        }
        requestId.value = event.requestId
        agentRunId.value = event.agentRunId
        currentStep.value = event.step

        switch (event.type) {
            case 'agent_started': {
                const evTraceId = readString(event.data?.traceId).trim()
                if (evTraceId) traceId.value = evTraceId
                if (typeof event.data?.maxModelTurns === 'number') {
                    maxModelTurns.value = event.data.maxModelTurns
                }
                if (status.value !== 'cancelling') {
                    status.value = 'running'
                }
                break
            }
            case 'model_started':
                // 新一轮模型推理开始时清空上一轮流式草稿，防止工具调用过渡文案与最终回答粘连
                answer.value = ''
                if (status.value !== 'cancelling') {
                    status.value = 'running'
                }
                break
            case 'model_completed':
                if (status.value !== 'cancelling') {
                    status.value = 'running'
                }
                break
            case 'agent_queued':
                if (status.value !== 'cancelling') {
                    status.value = 'queued'
                }
                break
            case 'tool_started':
                if (status.value !== 'cancelling') {
                    status.value = 'using_tool'
                }
                break
            case 'tool_completed':
                if (status.value !== 'cancelling') {
                    status.value = 'running'
                }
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
                if (status.value !== 'cancelling') {
                    status.value = 'running'
                }
                break
            case 'text_delta': {
                const chunk = readString(event.data.content)
                if (chunk) {
                    answer.value += chunk
                }
                break
            }
            case 'assistant_message':
                answer.value = readString(event.data.content)
                break
            case 'heartbeat':
                lastHeartbeatAt.value = event.timestamp
                break
            case 'agent_completed':
            case 'run_completed': {
                clearCancelFallbackTimer()
                const evTraceId = readString(event.data?.traceId).trim()
                if (evTraceId) traceId.value = evTraceId
                const resolvedTraceId = evTraceId || traceId.value || undefined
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
                    ...(resolvedTraceId ? { traceId: resolvedTraceId } : {}),
                }
                pendingApproval.value = null
                status.value = 'completed'
                terminalReceived = true
                break
            }
            case 'agent_failed':
            case 'run_failed': {
                clearCancelFallbackTimer()
                const evTraceId = readString(event.data?.traceId).trim()
                if (evTraceId) traceId.value = evTraceId
                errorCode.value = readString(event.data.code, readString(event.data.errorCode, 'AGENT_FAILED'))
                errorMessage.value = readString(event.data.message, 'Agent 运行失败。')
                const eventRootCause = normalizeAgentErrorRootCause(event.data?.rootCause)
                if (eventRootCause) {
                    errorRootCause.value = eventRootCause
                }
                pendingApproval.value = null
                status.value = 'failed'
                terminalReceived = true
                break
            }
            case 'agent_cancelled':
            case 'run_cancelled': {
                clearCancelFallbackTimer()
                const evTraceId = readString(event.data?.traceId).trim()
                if (evTraceId) traceId.value = evTraceId
                errorCode.value = readString(event.data.code, 'CLIENT_ABORTED')
                errorMessage.value = readString(event.data.message, 'Agent 请求已取消。')
                pendingApproval.value = null
                status.value = 'cancelled'
                terminalReceived = true
                break
            }
        }
    }

    function resetRunState(): void {
        clearCancelFallbackTimer()
        terminalReceived = false
        activeStreamRunId = ''
        currentApprovalIdemKey = ''
        status.value = 'idle'
        events.value = []
        answer.value = ''
        errorCode.value = ''
        errorMessage.value = ''
        errorRootCause.value = null
        requestId.value = ''
        traceId.value = ''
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
            traceId: traceId.value || undefined,
            status: finalStatus,
            currentStep: currentStep.value,
            events: [...events.value],
            summary: summary.value ? { ...summary.value } : null,
            errorCode: errorCode.value || undefined,
            errorMessage: errorMessage.value || undefined,
            errorRootCause: errorRootCause.value ?? undefined,
            createdAt: Date.now(),
        }
    }

    function loadSnapshot(snapshot: AgentStoredExecution): void {
        reset()
        status.value = snapshot.status
        events.value = [...snapshot.events]
        currentStep.value = snapshot.currentStep
        requestId.value = snapshot.requestId || ''
        traceId.value = snapshot.traceId || ''
        agentRunId.value = snapshot.agentRunId || ''
        summary.value = snapshot.summary ? { ...snapshot.summary } : null
        errorCode.value = snapshot.errorCode || ''
        errorMessage.value = snapshot.errorMessage || ''
        errorRootCause.value = normalizeAgentErrorRootCause(snapshot.errorRootCause) ?? null
    }

    // 页面卸载只断开 SSE 订阅，绝不向后端发取消请求
    onBeforeUnmount(disconnectStream)

    return {
        status,
        events,
        answer,
        errorCode,
        errorMessage,
        errorRootCause,
        requestId,
        traceId,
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
