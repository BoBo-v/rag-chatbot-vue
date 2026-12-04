import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '../dist')

console.log('=== 开始执行 Agent HITL 审批流与刷新恢复 Playwright 验证 ===\n')

async function setupHitlMocking(page: Page) {
    let approvalResolved = false
    let submittedDecision: string | null = null
    let submittedIdemKey: string | null = null
    let submittedMutatedArgs: Record<string, unknown> | null = null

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
            return route.fulfill({
                status: 202,
                contentType: 'application/json',
                body: JSON.stringify({
                    created: true,
                    run: {
                        runId: 'run-hitl-ui-1',
                        runType: 'agent',
                        sessionId: 'sess-ui-1',
                        turnId: 'turn-ui-1',
                        status: 'queued',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: '',
                        lastSequence: 0,
                        errorCode: null,
                        errorMessage: null,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: null,
                        finishedAt: null,
                        cancelRequestedAt: null,
                    },
                    pendingApproval: null,
                }),
            })
        }

        if (url.endsWith('/api/agent/runs/run-hitl-ui-1') && req.method() === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    run: {
                        runId: 'run-hitl-ui-1',
                        runType: 'agent',
                        sessionId: 'sess-ui-1',
                        turnId: 'turn-ui-1',
                        status: approvalResolved ? 'completed' : 'waiting_approval',
                        provider: 'ollama',
                        model: 'qwen2.5:7b',
                        outputText: approvalResolved ? '已完成表格改参修改。' : '',
                        lastSequence: approvalResolved ? 6 : 3,
                        errorCode: null,
                        errorMessage: null,
                        createdAt: '2026-12-04T06:00:00Z',
                        startedAt: '2026-12-04T06:00:01Z',
                        finishedAt: approvalResolved ? '2026-12-04T06:00:05Z' : null,
                        cancelRequestedAt: null,
                    },
                    pendingApproval: approvalResolved
                        ? null
                        : {
                            approvalId: 'appr-ui-1',
                            runId: 'run-hitl-ui-1',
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
                        },
                }),
            })
        }

        if (url.endsWith('/api/agent/runs/run-hitl-ui-1/approvals/appr-ui-1') && req.method() === 'POST') {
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
                        runId: 'run-hitl-ui-1',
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
                        runId: 'run-hitl-ui-1',
                        runType: 'agent',
                        sessionId: 'sess-ui-1',
                        turnId: 'turn-ui-1',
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

        if (url.endsWith('/api/agent/runs/run-hitl-ui-1/events') && req.method() === 'GET') {
            const afterSeq = Number(req.headers()['last-event-id'] ?? '0')
            const events = [
                {
                    id: 1,
                    event: 'agent_started',
                    data: {
                        version: 1,
                        runId: 'run-hitl-ui-1',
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
                        runId: 'run-hitl-ui-1',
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
                        runId: 'run-hitl-ui-1',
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
                                runId: 'run-hitl-ui-1',
                                sequence: 4,
                                type: 'approval_resolved',
                                timestamp: '2026-12-04T06:00:03Z',
                                data: { step: 1, approvalId: 'appr-ui-1', toolName: 'excel_mutate', decision: submittedDecision || 'EDITED', decidedBy: 'test-admin' },
                            },
                        },
                        {
                            id: 5,
                            event: 'assistant_message',
                            data: {
                                version: 1,
                                runId: 'run-hitl-ui-1',
                                sequence: 5,
                                type: 'assistant_message',
                                timestamp: '2026-12-04T06:00:04Z',
                                data: { step: 2, content: '已完成表格改参修改。' },
                            },
                        },
                        {
                            id: 6,
                            event: 'run_completed',
                            data: {
                                version: 1,
                                runId: 'run-hitl-ui-1',
                                sequence: 6,
                                type: 'run_completed',
                                timestamp: '2026-12-04T06:00:05Z',
                                data: { step: 2, finishReason: 'stop', modelTurns: 2, toolCallCount: 1, usage: { inputTokens: 20, outputTokens: 10 } },
                            },
                        },
                    ]
                    : []),
            ].filter(ev => ev.id > afterSeq)

            const sseBody = events
                .map(ev => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`)
                .join('')

            return route.fulfill({
                status: 200,
                contentType: 'text/event-stream; charset=utf-8',
                body: sseBody,
            })
        }

        return route.continue()
    })

    return {
        getResult: () => ({ approvalResolved, submittedDecision, submittedIdemKey, submittedMutatedArgs }),
    }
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

        const context = await browser.newContext()
        const page = await context.newPage()
        const tracker = await setupHitlMocking(page)

        await page.goto(appUrl)
        const openAgentWorkspace = async () => {
            const agentNavBtn = page.locator('button.rail-button:has-text("排障 Agent"), button:has-text("排障 Agent")').first()
            await agentNavBtn.waitFor({ state: 'visible', timeout: 5000 })
            await agentNavBtn.click()
            await page.waitForSelector('textarea[aria-label="Agent 任务"]')
        }
        await openAgentWorkspace()

        // 1. 提交任务 -> 触发高危挂起 -> 展示 HITL 审批卡片
        await page.fill('textarea[aria-label="Agent 任务"]', '把明细金额翻倍')
        await page.click('button[aria-label="运行任务"]')
        await page.waitForSelector('.agent-hitl-card')

        const badgeText = await page.textContent('.hitl-risk-badge')
        assert.ok(badgeText?.includes('高风险审批'), `expected high risk badge, got ${badgeText}`)

        // 2. 模拟页面刷新：重新打开 Agent 工作区，应自动恢复 activeRunId 并展示审批卡片
        await page.reload()
        await openAgentWorkspace()
        await page.waitForSelector('.agent-hitl-card')

        // 3. 点击“修改参数”，改参为 factor: 3，提交审批并完成运行
        await page.click('.agent-hitl-card button:has-text("修改参数")')
        await page.fill('textarea[aria-label="修改工具参数 JSON"]', JSON.stringify({ sheetName: '明细', factor: 3 }, null, 2))
        await page.click('.agent-hitl-card button:has-text("确认改参并执行")')

        await page.waitForSelector('.agent-message.is-assistant:has-text("已完成表格改参修改。")')
        const res = tracker.getResult()
        assert.equal(res.approvalResolved, true)
        assert.equal(res.submittedDecision, 'EDITED')
        assert.ok(res.submittedIdemKey, 'approval request should carry Idempotency-Key')
        assert.deepEqual(res.submittedMutatedArgs, { sheetName: '明细', factor: 3 })

        console.log('✅ Agent HITL 审批卡片、刷新恢复、改参续跑端到端 UI 验证通过！')
    } finally {
        await browser?.close().catch(() => undefined)
        server.close()
    }
}

main().catch(err => {
    console.error(err)
    process.exit(1)
})
