import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '../dist')

console.log('=== 开始执行 Agent HITL 审批流与关键状态机回归 Playwright 验证 ===\n')

type ScenarioMode =
    | 'hitl-edit'
    | 'cancel-running'
    | 'disconnect-then-approve'
    | 'retry-failed'
    | 'streaming-multi-turn'
    | 'reconnect-failed-snapshot'
    | 'create-run-http-error'

const TRACE_ID_FAIL_1 = 'trace000000000000000000000000001'
const TRACE_ID_FAIL_2 = 'trace000000000000000000000000002'
const TRACE_ID_RECONNECT_FAIL = '11112222333344445555666677778888'
const TRACE_ID_CREATE_HTTP_ERR = 'err00000000000000000000000000500'

async function setupMocking(page: Page, mode: ScenarioMode) {
    let runCounter = 0
    const createdRuns: Array<{ runId: string; idempotencyKey: string | null; agentTurnId?: string }> = []
    let approvalResolved = false
    let submittedDecision: string | null = null
    let submittedIdemKey: string | null = null
    let submittedMutatedArgs: Record<string, unknown> | null = null
    let cancelRequested = false
    let sseOpenCount = 0

    await page.route('**/api/**', async (route) => {
        const req = route.request()
        const url = req.url()

        if (url.includes('/api/auth/me')) {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    authenticated: true,
                    requiresAuth: false,
                    user: { username: 'test-admin', role: 'admin' },
                }),
            })
        }

        if (url.includes('/api/providers')) {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    providers: [{
                        id: 'ollama',
                        name: 'Ollama (本地)',
                        defaultModel: 'qwen2.5:7b',
                        configured: true,
                        capabilities: { chatStream: true, agentTools: true },
                        agentModels: ['qwen2.5:7b'],
                    }],
                }),
            })
        }

        if (url.includes('/api/agent/profiles')) {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    profiles: [
                        {
                            id: 'agent-v1',
                            name: 'Agent-v1 综合助手',
                            description: '综合工具助手',
                            toolNames: ['calculator', 'web_search'],
                            isAvailable: true,
                            maxModelTurns: 8,
                        },
                        {
                            id: 'excel-agent-v1',
                            name: 'Excel 智能数据助手',
                            description: 'Excel 数据分析与修改',
                            toolNames: ['excel_inspect', 'excel_mutate'],
                            isAvailable: true,
                            maxModelTurns: 8,
                        },
                    ],
                }),
            })
        }

        if (url.endsWith('/api/agent/runs') && req.method() === 'POST') {
            if (mode === 'create-run-http-error') {
                return route.fulfill({
                    status: 500,
                    contentType: 'application/json',
                    headers: {
                        'X-Trace-Id': TRACE_ID_CREATE_HTTP_ERR,
                        'Access-Control-Expose-Headers': 'X-Request-Id, X-Trace-Id',
                    },
                    body: JSON.stringify({
                        code: 'INTERNAL_ERROR',
                        error: '模拟建单接口 500 异常。',
                    }),
                })
            }
            runCounter += 1
            const runId = `run-${mode}-${runCounter}`
            const body = JSON.parse(req.postData() || '{}') as { agentTurnId?: string; idempotencyKey?: string }
            createdRuns.push({
                runId,
                idempotencyKey: req.headers()['idempotency-key'] ?? body.idempotencyKey ?? null,
                agentTurnId: body.agentTurnId,
            })
            const createTraceId = mode === 'retry-failed'
                ? (runCounter === 1 ? TRACE_ID_FAIL_1 : TRACE_ID_FAIL_2)
                : `trace-${mode}-${runCounter}`.padEnd(32, '0').slice(0, 32)
            return route.fulfill({
                status: 202,
                contentType: 'application/json',
                headers: {
                    'X-Trace-Id': createTraceId,
                    'Access-Control-Expose-Headers': 'X-Request-Id, X-Trace-Id',
                },
                body: JSON.stringify({
                    created: true,
                    run: {
                        runId,
                        runType: 'agent',
                        sessionId: `sess-${mode}`,
                        turnId: body.agentTurnId || `turn-${runCounter}`,
                        status: 'queued',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: '',
                        lastSequence: 0,
                        errorCode: null,
                        errorMessage: null,
                        traceId: createTraceId,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: null,
                        finishedAt: null,
                        cancelRequestedAt: null,
                    },
                    pendingApproval: null,
                }),
            })
        }

        const runMatch = url.match(/\/api\/agent\/runs\/([^/]+)$/)
        if (runMatch && req.method() === 'GET') {
            const runId = decodeURIComponent(runMatch[1])
            if (mode === 'reconnect-failed-snapshot') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    headers: {
                        'X-Trace-Id': TRACE_ID_RECONNECT_FAIL,
                        'Access-Control-Expose-Headers': 'X-Request-Id, X-Trace-Id',
                    },
                    body: JSON.stringify({
                        run: {
                            runId,
                            runType: 'agent',
                            sessionId: 'sess-reconnect-fail',
                            turnId: 'turn-reconnect-fail',
                            status: 'failed',
                            provider: 'ollama',
                            model: 'qwen2.5:7b',
                            outputText: '',
                            lastSequence: 2,
                            errorCode: 'VERSION_CONFLICT',
                            errorMessage: '工作簿版本冲突。',
                            traceId: TRACE_ID_RECONNECT_FAIL,
                            rootCause: {
                                component: 'workbook_commit',
                                stage: 'commit',
                                errorCode: 'VERSION_CONFLICT',
                                upstreamHost: 'hidden-host.internal',
                                stderrTail: 'sensitive stderr',
                                stack: 'Error: hidden stack',
                            },
                            createdAt: '2026-12-04T06:00:00Z',
                            startedAt: '2026-12-04T06:00:01Z',
                            finishedAt: '2026-12-04T06:00:03Z',
                            cancelRequestedAt: null,
                        },
                        pendingApproval: null,
                    }),
                })
            }
            const isWaiting = (mode === 'hitl-edit' || mode === 'disconnect-then-approve') && !approvalResolved
            const isRunning = mode === 'cancel-running' && !cancelRequested
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    run: {
                        runId,
                        runType: 'agent',
                        sessionId: `sess-${mode}`,
                        turnId: 'turn-1',
                        status: isWaiting
                            ? 'waiting_approval'
                            : isRunning
                                ? 'running'
                                : mode === 'cancel-running'
                                    ? 'cancelled'
                                    : 'completed',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: approvalResolved ? '已完成审批续跑并落库。' : '',
                        lastSequence: approvalResolved ? 6 : 3,
                        errorCode: null,
                        errorMessage: null,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: '2026-12-04T06:00:01Z',
                        finishedAt: isWaiting || isRunning ? null : '2026-12-04T06:00:05Z',
                        cancelRequestedAt: null,
                    },
                    pendingApproval: isWaiting
                        ? {
                            approvalId: 'appr-ui-1',
                            runId,
                            step: 1,
                            toolCallId: 'call-ui-1',
                            toolName: 'excel_mutate',
                            riskLevel: 'high',
                            originalArguments: { sheetName: '明细', factor: 2 },
                            decision: 'PENDING',
                            mutatedArguments: null,
                            rejectReason: null,
                            decidedBy: null,
                            decidedAt: null,
                            expiresAt: '2026-12-04T06:30:00Z',
                            createdAt: '2026-12-04T06:00:02Z',
                            reason: '该操作会修改目标工作簿数据，请确认参数。',
                        }
                        : null,
                }),
            })
        }

        const cancelMatch = url.match(/\/api\/agent\/runs\/([^/]+)\/cancel$/)
        if (cancelMatch && req.method() === 'POST') {
            const runId = decodeURIComponent(cancelMatch[1])
            cancelRequested = true
            // 故意同步返回 status: 'running'，验证前端不会死锁在 cancelling，而是通过 SSE run_cancelled / 兜底完成
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    run: {
                        runId,
                        runType: 'agent',
                        sessionId: `sess-${mode}`,
                        turnId: 'turn-1',
                        status: 'running',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: '',
                        lastSequence: 2,
                        errorCode: null,
                        errorMessage: null,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: '2026-12-04T06:00:01Z',
                        finishedAt: null,
                        cancelRequestedAt: '2026-12-04T06:00:03Z',
                    },
                }),
            })
        }

        const approveMatch = url.match(/\/api\/agent\/runs\/([^/]+)\/approvals\/([^/]+)$/)
        if (approveMatch && req.method() === 'POST') {
            const runId = decodeURIComponent(approveMatch[1])
            const body = JSON.parse(req.postData() || '{}') as {
                decision: string
                mutatedArguments?: Record<string, unknown>
                idempotencyKey?: string
            }
            approvalResolved = true
            submittedDecision = body.decision
            submittedIdemKey = body.idempotencyKey ?? req.headers()['idempotency-key'] ?? null
            submittedMutatedArgs = body.mutatedArguments ?? null
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    applied: true,
                    idempotent: false,
                    approval: {
                        approvalId: 'appr-ui-1',
                        runId,
                        step: 1,
                        toolCallId: 'call-ui-1',
                        toolName: 'excel_mutate',
                        riskLevel: 'high',
                        originalArguments: { sheetName: '明细', factor: 2 },
                        decision: body.decision,
                        mutatedArguments: body.mutatedArguments ?? null,
                        rejectReason: null,
                        decidedBy: 'test-admin',
                        decidedAt: '2026-12-04T06:00:03Z',
                        expiresAt: '2026-12-04T06:30:00Z',
                        createdAt: '2026-12-04T06:00:02Z',
                    },
                    run: {
                        runId,
                        runType: 'agent',
                        sessionId: `sess-${mode}`,
                        turnId: 'turn-1',
                        status: 'running',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: '',
                        lastSequence: 4,
                        errorCode: null,
                        errorMessage: null,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: '2026-12-04T06:00:01Z',
                        finishedAt: null,
                        cancelRequestedAt: null,
                    },
                }),
            })
        }

        const eventsMatch = url.match(/\/api\/agent\/runs\/([^/]+)\/events$/)
        if (eventsMatch && req.method() === 'GET') {
            const runId = decodeURIComponent(eventsMatch[1])
            const afterSeq = Number(req.headers()['last-event-id'] ?? '0')
            sseOpenCount += 1

            if (mode === 'cancel-running') {
                // 等待 cancelRequested 变为 true（模拟长运行期间收到取消指令后推送 run_cancelled）
                const waitStarted = Date.now()
                while (!cancelRequested && Date.now() - waitStarted < 1500) {
                    await new Promise(resolve => setTimeout(resolve, 40))
                }
                const events = [
                    {
                        id: 1,
                        event: 'agent_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 1,
                            type: 'agent_started',
                            timestamp: '2026-12-04T06:00:01Z',
                            data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8 },
                        },
                    },
                    {
                        id: 2,
                        event: 'model_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 2,
                            type: 'model_started',
                            timestamp: '2026-12-04T06:00:01Z',
                            data: { step: 1, model: 'qwen2.5:7b' },
                        },
                    },
                    {
                        id: 3,
                        event: 'run_cancelled',
                        data: {
                            version: 1,
                            runId,
                            sequence: 3,
                            type: 'run_cancelled',
                            timestamp: '2026-12-04T06:00:03Z',
                            data: { step: 1, code: 'CLIENT_ABORTED', message: '生成任务已由客户端取消。' },
                        },
                    },
                ].filter(ev => ev.id > afterSeq)
                return route.fulfill({
                    status: 200,
                    contentType: 'text/event-stream; charset=utf-8',
                    body: events.map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`).join(''),
                })
            }

            if (mode === 'streaming-multi-turn') {
                const events = [
                    {
                        id: 1,
                        event: 'agent_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 1,
                            type: 'agent_started',
                            timestamp: '2026-12-04T06:00:01Z',
                            data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8 },
                        },
                    },
                    {
                        id: 2,
                        event: 'model_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 2,
                            type: 'model_started',
                            timestamp: '2026-12-04T06:00:01Z',
                            data: { step: 1, model: 'qwen2.5:7b' },
                        },
                    },
                    {
                        id: 3,
                        event: 'text_delta',
                        data: {
                            version: 1,
                            runId,
                            sequence: 3,
                            type: 'text_delta',
                            timestamp: '2026-12-04T06:00:02Z',
                            data: { step: 1, content: '正在查询...' },
                        },
                    },
                    {
                        id: 4,
                        event: 'tool_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 4,
                            type: 'tool_started',
                            timestamp: '2026-12-04T06:00:02Z',
                            data: { step: 1, toolCallId: 'call-calc-1', name: 'calculator', ordinal: 1 },
                        },
                    },
                    {
                        id: 5,
                        event: 'tool_completed',
                        data: {
                            version: 1,
                            runId,
                            sequence: 5,
                            type: 'tool_completed',
                            timestamp: '2026-12-04T06:00:03Z',
                            data: { step: 1, toolCallId: 'call-calc-1', name: 'calculator', isError: false, durationMs: 12 },
                        },
                    },
                    {
                        id: 6,
                        event: 'model_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 6,
                            type: 'model_started',
                            timestamp: '2026-12-04T06:00:03Z',
                            data: { step: 2, model: 'qwen2.5:7b' },
                        },
                    },
                    {
                        id: 7,
                        event: 'text_delta',
                        data: {
                            version: 1,
                            runId,
                            sequence: 7,
                            type: 'text_delta',
                            timestamp: '2026-12-04T06:00:04Z',
                            data: { step: 2, content: '最终' },
                        },
                    },
                    {
                        id: 8,
                        event: 'text_delta',
                        data: {
                            version: 1,
                            runId,
                            sequence: 8,
                            type: 'text_delta',
                            timestamp: '2026-12-04T06:00:04Z',
                            data: { step: 2, content: '结论' },
                        },
                    },
                    {
                        id: 9,
                        event: 'assistant_message',
                        data: {
                            version: 1,
                            runId,
                            sequence: 9,
                            type: 'assistant_message',
                            timestamp: '2026-12-04T06:00:05Z',
                            data: { step: 2, content: '最终结论' },
                        },
                    },
                    {
                        id: 10,
                        event: 'run_completed',
                        data: {
                            version: 1,
                            runId,
                            sequence: 10,
                            type: 'run_completed',
                            timestamp: '2026-12-04T06:00:05Z',
                            data: { step: 2, finishReason: 'stop', modelTurns: 2, toolCallCount: 1 },
                        },
                    },
                ]
                return route.fulfill({
                    status: 200,
                    contentType: 'text/event-stream; charset=utf-8',
                    body: events.filter(ev => ev.id > afterSeq).map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`).join(''),
                })
            }

            if (mode === 'reconnect-failed-snapshot') {
                const events = [
                    {
                        id: 1,
                        event: 'agent_started',
                        data: {
                            version: 1,
                            runId,
                            sequence: 1,
                            type: 'agent_started',
                            timestamp: '2026-12-04T06:00:01Z',
                            data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8, traceId: TRACE_ID_RECONNECT_FAIL },
                        },
                    },
                    {
                        id: 2,
                        event: 'run_failed',
                        data: {
                            version: 1,
                            runId,
                            sequence: 2,
                            type: 'run_failed',
                            timestamp: '2026-12-04T06:00:03Z',
                            data: { step: 1, code: 'VERSION_CONFLICT', message: '工作簿版本冲突。', traceId: TRACE_ID_RECONNECT_FAIL },
                        },
                    },
                ].filter(ev => ev.id > afterSeq)
                return route.fulfill({
                    status: 200,
                    contentType: 'text/event-stream; charset=utf-8',
                    headers: {
                        'X-Trace-Id': TRACE_ID_RECONNECT_FAIL,
                        'Access-Control-Expose-Headers': 'X-Request-Id, X-Trace-Id',
                    },
                    body: events.map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`).join(''),
                })
            }

            if (mode === 'retry-failed') {
                const isFirstAttempt = runCounter === 1
                const events = isFirstAttempt
                    ? [
                        {
                            id: 1,
                            event: 'agent_started',
                            data: {
                                version: 1,
                                runId,
                                sequence: 1,
                                type: 'agent_started',
                                timestamp: '2026-12-04T06:00:01Z',
                                data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8, traceId: TRACE_ID_FAIL_1 },
                            },
                        },
                        {
                            id: 2,
                            event: 'run_failed',
                            data: {
                                version: 1,
                                runId,
                                sequence: 2,
                                type: 'run_failed',
                                timestamp: '2026-12-04T06:00:02Z',
                                data: {
                                    step: 1,
                                    code: 'MODEL_TIMEOUT',
                                    message: '首次运行超时。',
                                    traceId: TRACE_ID_FAIL_1,
                                    rootCause: {
                                        component: 'llm_http',
                                        stage: 'stream_read',
                                        errorCode: 'MODEL_TIMEOUT',
                                        causeCode: 'UND_ERR_BODY_TIMEOUT',
                                        upstreamHost: 'secret-upstream.internal',
                                        stderrTail: 'sensitive stderr',
                                        stack: 'Error: sensitive stack',
                                    },
                                },
                            },
                        },
                    ]
                    : [
                        {
                            id: 1,
                            event: 'agent_started',
                            data: {
                                version: 1,
                                runId,
                                sequence: 1,
                                type: 'agent_started',
                                timestamp: '2026-12-04T06:00:03Z',
                                data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8, traceId: TRACE_ID_FAIL_2 },
                            },
                        },
                        {
                            id: 2,
                            event: 'assistant_message',
                            data: {
                                version: 1,
                                runId,
                                sequence: 2,
                                type: 'assistant_message',
                                timestamp: '2026-12-04T06:00:04Z',
                                data: { step: 1, content: '重试后执行成功。' },
                            },
                        },
                        {
                            id: 3,
                            event: 'run_completed',
                            data: {
                                version: 1,
                                runId,
                                sequence: 3,
                                type: 'run_completed',
                                timestamp: '2026-12-04T06:00:05Z',
                                data: { step: 1, finishReason: 'stop', modelTurns: 1, toolCallCount: 0, traceId: TRACE_ID_FAIL_2 },
                            },
                        },
                    ]
                return route.fulfill({
                    status: 200,
                    contentType: 'text/event-stream; charset=utf-8',
                    headers: {
                        'X-Trace-Id': isFirstAttempt ? TRACE_ID_FAIL_1 : TRACE_ID_FAIL_2,
                        'Access-Control-Expose-Headers': 'X-Request-Id, X-Trace-Id',
                    },
                    body: events.filter(ev => ev.id > afterSeq).map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`).join(''),
                })
            }

            // hitl-edit 或 disconnect-then-approve
            const baseEvents = [
                {
                    id: 1,
                    event: 'agent_started',
                    data: {
                        version: 1,
                        runId,
                        sequence: 1,
                        type: 'agent_started',
                        timestamp: '2026-12-04T06:00:01Z',
                        data: { step: 0, provider: 'ollama', model: 'qwen2.5:7b', maxModelTurns: 8 },
                    },
                },
                {
                    id: 2,
                    event: 'tool_started',
                    data: {
                        version: 1,
                        runId,
                        sequence: 2,
                        type: 'tool_started',
                        timestamp: '2026-12-04T06:00:02Z',
                        data: { step: 1, toolCallId: 'call-ui-1', name: 'excel_mutate', ordinal: 1 },
                    },
                },
                {
                    id: 3,
                    event: 'approval_required',
                    data: {
                        version: 1,
                        runId,
                        sequence: 3,
                        type: 'approval_required',
                        timestamp: '2026-12-04T06:00:02Z',
                        data: {
                            step: 1,
                            approvalId: 'appr-ui-1',
                            toolCallId: 'call-ui-1',
                            toolName: 'excel_mutate',
                            riskLevel: 'high',
                            expiresAt: '2026-12-04T06:30:00Z',
                            reason: '该操作会修改目标工作簿数据，请确认参数。',
                            originalArguments: { sheetName: '明细', factor: 2 },
                        },
                    },
                },
                ...(approvalResolved
                    ? [
                        {
                            id: 4,
                            event: 'approval_resolved',
                            data: {
                                version: 1,
                                runId,
                                sequence: 4,
                                type: 'approval_resolved',
                                timestamp: '2026-12-04T06:00:03Z',
                                data: { step: 1, approvalId: 'appr-ui-1', toolName: 'excel_mutate', decision: submittedDecision || 'APPROVED', decidedBy: 'test-admin' },
                            },
                        },
                        {
                            id: 5,
                            event: 'assistant_message',
                            data: {
                                version: 1,
                                runId,
                                sequence: 5,
                                type: 'assistant_message',
                                timestamp: '2026-12-04T06:00:04Z',
                                data: { step: 2, content: '已完成审批续跑并落库。' },
                            },
                        },
                        {
                            id: 6,
                            event: 'run_completed',
                            data: {
                                version: 1,
                                runId,
                                sequence: 6,
                                type: 'run_completed',
                                timestamp: '2026-12-04T06:00:05Z',
                                data: { step: 2, finishReason: 'stop', modelTurns: 2, toolCallCount: 1, usage: { inputTokens: 20, outputTokens: 10 } },
                            },
                        },
                    ]
                    : []),
            ].filter(ev => ev.id > afterSeq)

            // disconnect-then-approve 场景中，挂起态重连超过一次后故意返回 503 触发断流静默保活，测试审批后仍能补连完成
            if (mode === 'disconnect-then-approve' && !approvalResolved && sseOpenCount > 1) {
                return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'temp disconnect' }) })
            }

            return route.fulfill({
                status: 200,
                contentType: 'text/event-stream; charset=utf-8',
                body: baseEvents.map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`).join(''),
            })
        }

        return route.continue()
    })

    return {
        getResult: () => ({
            approvalResolved,
            submittedDecision,
            submittedIdemKey,
            submittedMutatedArgs,
            createdRuns,
            sseOpenCount,
        }),
    }
}

async function openAgentWorkspace(page: Page) {
    const agentNavBtn = page.locator('button.rail-button:has-text("排障 Agent"), button:has-text("排障 Agent")').first()
    await agentNavBtn.waitFor({ state: 'visible', timeout: 5000 })
    await agentNavBtn.click()
    await page.waitForSelector('textarea[aria-label="Agent 任务"]')
}

async function main() {
    assert.ok(fs.existsSync(distDir), '必须先执行 npm run build 生成 dist 目录')

    const mimeTypes: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.ttf': 'font/ttf',
        '.svg': 'image/svg+xml',
    }

    const server = http.createServer((req, res) => {
        let reqUrl = (req.url || '/').split('?')[0].split('#')[0]
        if (reqUrl.startsWith('/ai/')) reqUrl = reqUrl.replace(/^\/ai\//, '/')
        else if (reqUrl === '/ai') reqUrl = '/'

        let relativePath = reqUrl === '/' || !path.extname(reqUrl) ? 'index.html' : reqUrl
        if (relativePath.startsWith('/')) relativePath = relativePath.slice(1)

        const filePath = path.join(distDir, relativePath)
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const ext = path.extname(filePath).toLowerCase()
            res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' })
            fs.createReadStream(filePath).pipe(res)
            return
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        fs.createReadStream(path.join(distDir, 'index.html')).pipe(res)
    })

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const address = server.address() as { port: number }
    const appUrl = `http://127.0.0.1:${address.port}/ai/`

    let browser: Browser | null = null
    try {
        for (const opt of [{ channel: 'msedge', headless: true }, { channel: 'chrome', headless: true }, { headless: true }]) {
            try {
                browser = await chromium.launch(opt)
                break
            } catch {
                // try next
            }
        }
        assert.ok(browser, '未检测到可用浏览器')

        // 场景 1：HITL 挂起 -> 页面刷新恢复 -> 修改参数提交审批 -> 完成
        {
            const context = await browser.newContext()
            const page = await context.newPage()
            const tracker = await setupMocking(page, 'hitl-edit')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '把明细金额翻倍')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('.agent-hitl-card')

            const badgeText = await page.textContent('.hitl-risk-badge')
            assert.ok(badgeText?.includes('高风险审批'), `expected high risk badge, got ${badgeText}`)

            await page.reload()
            await openAgentWorkspace(page)
            await page.waitForSelector('.agent-hitl-card')

            await page.click('.agent-hitl-card button:has-text("修改参数")')
            await page.fill('textarea[aria-label="修改工具参数 JSON"]', JSON.stringify({ sheetName: '明细', factor: 3 }, null, 2))
            await page.click('.agent-hitl-card button:has-text("确认改参并执行")')

            await page.waitForSelector('.agent-message.is-assistant:has-text("已完成审批续跑并落库。")')
            const res = tracker.getResult()
            assert.equal(res.approvalResolved, true)
            assert.equal(res.submittedDecision, 'EDITED')
            assert.ok(res.submittedIdemKey, 'approval request should carry Idempotency-Key')
            assert.deepEqual(res.submittedMutatedArgs, { sheetName: '明细', factor: 3 })
            await context.close()
            console.log('✓ 场景 1 通过: 审批卡片、刷新恢复与 EDITED 改参续跑')
        }

        // 场景 2：取消运行中任务（POST /cancel 同步返回 running）不卡死在 cancelling
        {
            const context = await browser.newContext()
            const page = await context.newPage()
            await setupMocking(page, 'cancel-running')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '长时间分析任务')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('button[aria-label="停止运行"]')
            await page.click('button[aria-label="停止运行"]')

            await page.waitForSelector('.agent-run-message.is-cancelled')
            const textareaDisabled = await page.isDisabled('textarea[aria-label="Agent 任务"]')
            assert.equal(textareaDisabled, false, 'textarea should be re-enabled after cancellation')

            const activeRunIdAfterCancel = await page.evaluate(async () => {
                return new Promise<string | undefined>((resolve, reject) => {
                    const req = indexedDB.open('ai-chat-db')
                    req.onerror = () => reject(req.error)
                    req.onsuccess = () => {
                        const tx = req.result.transaction(['agentSessions'], 'readonly')
                        const allReq = tx.objectStore('agentSessions').getAll()
                        allReq.onsuccess = () => resolve((allReq.result[0] as { activeRunId?: string } | undefined)?.activeRunId)
                    }
                })
            })
            assert.equal(activeRunIdAfterCancel, undefined, 'activeRunId should be cleared after cancel')
            await context.close()
            console.log('✓ 场景 2 通过: 运行中任务取消不死锁，状态机和输入框恢复正常')
        }

        // 场景 3：waiting_approval 长等待期间 SSE 断流保活，提交审批后补连 SSE 并持久化刷新不丢
        {
            const context = await browser.newContext()
            const page = await context.newPage()
            const tracker = await setupMocking(page, 'disconnect-then-approve')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '挂起断连后审批恢复')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('.agent-hitl-card')

            // 等待全部重连次数耗尽静默退出后，确认审批卡片依然存在且状态未变为 failed
            const waitDeadline = Date.now() + 18_000
            while (tracker.getResult().sseOpenCount < 6 && Date.now() < waitDeadline) {
                await page.waitForTimeout(200)
            }
            await page.waitForTimeout(200)
            assert.ok(tracker.getResult().sseOpenCount >= 6, `expected SSE reconnect attempts to exhaust, got ${tracker.getResult().sseOpenCount}`)
            assert.equal(await page.locator('.agent-hitl-card').count(), 1, 'HITL card must remain visible after SSE disconnect')
            assert.equal(await page.locator('.agent-run-message.is-error').count(), 0, 'run must not transition to failed while waiting_approval')

            await page.click('.agent-hitl-card button:has-text("批准执行")')
            await page.waitForSelector('.agent-message.is-assistant:has-text("已完成审批续跑并落库。")')

            await page.reload()
            await openAgentWorkspace(page)
            await page.waitForSelector('.agent-message.is-assistant:has-text("已完成审批续跑并落库。")')

            const activeRunAfterReload = await page.evaluate(async () => {
                return new Promise<string | undefined>((resolve, reject) => {
                    const req = indexedDB.open('ai-chat-db')
                    req.onerror = () => reject(req.error)
                    req.onsuccess = () => {
                        const tx = req.result.transaction(['agentSessions'], 'readonly')
                        const allReq = tx.objectStore('agentSessions').getAll()
                        allReq.onsuccess = () => resolve((allReq.result[0] as { activeRunId?: string } | undefined)?.activeRunId)
                    }
                })
            })
            assert.equal(activeRunAfterReload, undefined, 'activeRunId should be cleared after terminal persistence')
            await context.close()
            console.log('✓ 场景 3 通过: 挂起断流保活审批卡片、submitApproval 补连 SSE 及完整落库')
        }

        // 场景 4：失败后归因展示、Trace 一键复制与「重新运行」刷新 agentTurnId / Idempotency-Key / 清空旧归因
        {
            const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
            const page = await context.newPage()
            const tracker = await setupMocking(page, 'retry-failed')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '首次失败再重试')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('.agent-run-message.is-error')

            const attrText = await page.textContent('.agent-run-message.is-error .agent-error-attribution')
            assert.ok(attrText?.includes('模型请求 (llm_http)') && attrText?.includes('流式读取 (stream_read)'), `expected localized rootCause in error card, got ${attrText}`)
            assert.ok(attrText?.includes('UND_ERR_BODY_TIMEOUT'), `expected causeCode pill, got ${attrText}`)
            assert.ok(!attrText?.includes('secret-upstream.internal') && !attrText?.includes('sensitive'), 'non-whitelisted fields must not render')

            await page.click('.agent-run-message.is-error .attribution-trace-btn')
            await page.waitForSelector('.agent-run-message.is-error .attribution-trace-btn.copied')
            const copiedTrace = await page.evaluate(() => navigator.clipboard.readText())
            assert.equal(copiedTrace, TRACE_ID_FAIL_1, 'clicking Trace button should copy full 32-char traceId')

            const metaTraceText = await page.textContent('.agent-run-meta')
            assert.ok(metaTraceText?.includes('Trace ID') && metaTraceText?.includes('trace000...000001'), `expected Trace ID card in agent-run-meta, got ${metaTraceText}`)

            await page.click('.agent-run-message.is-error button:has-text("重新运行")')
            await page.waitForSelector('.agent-message.is-assistant:has-text("重试后执行成功。")')

            const metaTraceAfterRetry = await page.textContent('.agent-run-meta')
            assert.ok(metaTraceAfterRetry?.includes('trace000...000002'), `expected new traceId after retry, got ${metaTraceAfterRetry}`)
            assert.equal(await page.locator('.agent-error-attribution.is-history-panel').count(), 0, 'completed retry must not show old error attribution')

            const runs = tracker.getResult().createdRuns
            assert.equal(runs.length, 2, `expected 2 POST /api/agent/runs requests, got ${runs.length}`)
            assert.notEqual(runs[0]?.idempotencyKey, runs[1]?.idempotencyKey, 'retry must refresh Idempotency-Key')
            assert.notEqual(runs[0]?.agentTurnId, runs[1]?.agentTurnId, 'retry must refresh agentTurnId')
            await context.close()
            console.log('✓ 场景 4 通过: 失败归因展示、Trace 一键复制与重新运行清空旧归因')
        }

        // 场景 5：多轮流式 text_delta 消费、model_started 清空草稿防粘连、时间轴不刷屏
        {
            const context = await browser.newContext()
            const page = await context.newPage()
            await setupMocking(page, 'streaming-multi-turn')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '两轮流式防粘连测试')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('.agent-message.is-assistant:has-text("最终结论")')

            const assistantText = await page.textContent('.agent-message.is-assistant:last-of-type .agent-markdown-bubble')
            assert.ok(assistantText?.includes('最终结论'), `expected final answer, got ${assistantText}`)
            assert.ok(!assistantText?.includes('正在查询'), `step 1 transition text must not stick to final answer: ${assistantText}`)

            const activityText = await page.textContent('.agent-activity-list')
            assert.ok(!activityText?.includes('正在生成答复'), `timeline must filter out text_delta cards: ${activityText}`)
            await context.close()
            console.log('✓ 场景 5 通过: 多轮 text_delta 流式消费、防过渡文案粘连与时间轴过滤')
        }

        // 场景 6：attachExistingRun 断线重连拉取失败快照时恢复 traceId 与 errorRootCause 并过滤非白名单字段
        {
            const context = await browser.newContext()
            const page = await context.newPage()
            await setupMocking(page, 'reconnect-failed-snapshot')

            await page.goto(appUrl)
            await page.waitForLoadState('domcontentloaded')

            await page.evaluate(async () => {
                await new Promise<void>((resolve, reject) => {
                    const req = indexedDB.open('ai-chat-db')
                    req.onerror = () => reject(req.error)
                    req.onsuccess = () => {
                        const tx = req.result.transaction(['agentSessions', 'agentMessages'], 'readwrite')
                        tx.objectStore('agentSessions').put({
                            id: 'sess-reconnect-fail',
                            title: '断线重连失败快照恢复',
                            provider: 'ollama',
                            model: 'qwen2.5:7b',
                            agentProfile: 'excel-agent-v1',
                            activeRunId: 'run-reconnect-fail-1',
                            createdAt: 1740000000000,
                            updatedAt: 1740000005000,
                        })
                        tx.objectStore('agentMessages').put({
                            id: 'msg-reconnect-u1',
                            sessionId: 'sess-reconnect-fail',
                            role: 'user',
                            content: '提交工作簿修改',
                            createdAt: 1740000001000,
                        })
                        tx.oncomplete = () => resolve()
                    }
                })
            })

            await openAgentWorkspace(page)
            await page.waitForSelector('.agent-run-message.is-error')

            const reconnectAttr = await page.textContent('.agent-run-message.is-error .agent-error-attribution')
            assert.ok(reconnectAttr?.includes('工作簿提交 (workbook_commit)'), `expected workbook_commit attribution from snapshot, got ${reconnectAttr}`)
            assert.ok(reconnectAttr?.includes('11112222...778888'), `expected traceId from snapshot, got ${reconnectAttr}`)
            assert.ok(!reconnectAttr?.includes('hidden-host.internal'), 'snapshot rootCause must strip non-whitelisted fields')

            await context.close()
            console.log('✓ 场景 6 通过: attachExistingRun 断线重连拉取失败快照恢复 traceId 与脱敏 rootCause')
        }

        // 场景 7：POST /api/agent/runs 直接返回 500 时，依然从响应头捕获 X-Trace-Id 并展示在错误卡片上
        {
            const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
            const page = await context.newPage()
            await setupMocking(page, 'create-run-http-error')

            await page.goto(appUrl)
            await openAgentWorkspace(page)

            await page.fill('textarea[aria-label="Agent 任务"]', '触发建单 500 捕获 X-Trace-Id')
            await page.click('button[aria-label="运行任务"]')
            await page.waitForSelector('.agent-run-message.is-error')

            const errAttrText = await page.textContent('.agent-run-message.is-error .agent-error-attribution')
            assert.ok(errAttrText?.includes('err00000...000500'), `expected X-Trace-Id on HTTP 500 error card, got ${errAttrText}`)

            await page.click('.agent-run-message.is-error .attribution-trace-btn')
            await page.waitForSelector('.agent-run-message.is-error .attribution-trace-btn.copied')
            const copied = await page.evaluate(() => navigator.clipboard.readText())
            assert.equal(copied, TRACE_ID_CREATE_HTTP_ERR, 'HTTP 500 error card should copy full X-Trace-Id from response header')

            await context.close()
            console.log('✓ 场景 7 通过: 建单接口直接返回 4xx/5xx 时仍捕获响应头 X-Trace-Id 并支持复制')
        }

        console.log('\n✅ Agent HITL 审批流与关键状态机回归 Playwright 验证全部通过！')
    } finally {
        await browser?.close().catch(() => undefined)
        server.close()
    }
}

main().catch(err => {
    console.error(err)
    process.exit(1)
})
