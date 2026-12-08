<template>
  <section class="agent-workspace">
    <header class="agent-toolbar">
      <div class="agent-heading">
        <div class="agent-title-row">
          <h1>Agent工作台</h1>
          <span class="agent-status" :class="`is-${agent.status.value}`">
            <span class="agent-status-dot" aria-hidden="true"></span>
            {{ statusLabel }}
          </span>
        </div>
      </div>

      <div class="agent-controls">
        <div class="agent-model-field">
          <span class="field-label">模型</span>
          <UiSelect
            v-model="selectedModelKey"
            :options="agentModelUiOptions"
            :disabled="providersLoading || agent.isBusy.value || modelOptions.length === 0"
            header-text="选择运行模型"
            root-class="agent-topbar-ui-select"
          />
        </div>

        <div class="agent-model-field">
          <span class="field-label">Profile</span>
          <UiSelect
            v-model="selectedProfile"
            :options="agentProfileUiOptions"
            :disabled="agent.isBusy.value"
            header-text="选择 Agent 预设"
            root-class="agent-topbar-ui-select"
          />
        </div>

        <label class="agent-key-field">
          <span class="field-label">密钥</span>
          <span class="agent-key-input">
            <KeyRound :size="14" class="key-icon" aria-hidden="true" />
            <input
              ref="accessKeyInput"
              v-model="accessKey"
              :type="showAccessKey ? 'text' : 'password'"
              maxlength="512"
              autocomplete="off"
              placeholder="可选密钥"
            />
            <button
              type="button"
              class="key-toggle-btn"
              :title="showAccessKey ? '隐藏密钥' : '显示密钥'"
              :aria-label="showAccessKey ? '隐藏 Agent 密钥' : '显示 Agent 密钥'"
              @click="showAccessKey = !showAccessKey"
            >
              <EyeOff v-if="showAccessKey" :size="13" aria-hidden="true" />
              <Eye v-else :size="13" aria-hidden="true" />
            </button>
          </span>
        </label>

        <button
          type="button"
          class="agent-icon-button"
          :title="historyCollapsed ? '展开会话记录' : '收起会话记录'"
          :aria-label="historyCollapsed ? '展开会话记录' : '收起会话记录'"
          :aria-expanded="!historyCollapsed"
          @click="toggleHistory"
        >
          <PanelLeft :size="16" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="agent-icon-button agent-activity-toggle-btn"
          :class="{ 'has-active': agent.isBusy.value }"
          :title="activityCollapsed ? '展开执行过程' : '收起执行过程'"
          :aria-label="activityCollapsed ? '展开执行过程' : '收起执行过程'"
          :aria-expanded="!activityCollapsed"
          @click="toggleActivity"
        >
          <PanelRight :size="16" aria-hidden="true" />
          <span v-if="agent.isBusy.value" class="agent-activity-badge" aria-hidden="true"></span>
        </button>

        <button
          type="button"
          class="agent-icon-button"
          title="清空运行记录"
          aria-label="清空运行记录"
          :disabled="agent.isBusy.value || messages.length === 0"
          @click="clearWorkspace"
        >
          <Trash2 :size="16" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div v-if="providerError" class="agent-notice" role="status">
      <TriangleAlert :size="17" aria-hidden="true" />
      <span>{{ providerError }}</span>
      <button type="button" :disabled="providersLoading" @click="loadProviders">
        <RefreshCw :size="15" :class="{ spinning: providersLoading }" aria-hidden="true" />
        重试
      </button>
    </div>

    <!-- 移动端侧滑抽屉遮罩 -->
    <transition name="drawer-fade">
      <div
        v-if="isNarrowScreen && (!historyCollapsed || !activityCollapsed)"
        class="agent-drawer-backdrop"
        aria-hidden="true"
        @click="closeMobileDrawers"
      ></div>
    </transition>

    <div
      class="agent-main"
      :class="{
        'is-activity-collapsed': activityCollapsed,
        'is-history-collapsed': historyCollapsed,
      }"
    >
      <aside class="agent-history" aria-label="Agent 会话记录">
        <header class="agent-history-header">
          <div>
            <span class="agent-eyebrow">History</span>
            <strong>会话记录</strong>
          </div>
          <div class="agent-history-actions">
            <button
              type="button"
              title="新建 Agent 会话"
              aria-label="新建 Agent 会话"
              :disabled="agent.isBusy.value"
              @click="startNewAgentSession"
            >
              <Plus :size="17" aria-hidden="true" />
            </button>
            <button
              v-if="isNarrowScreen"
              type="button"
              class="agent-drawer-close"
              title="关闭会话记录"
              aria-label="关闭会话记录"
              @click="historyCollapsed = true"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div v-if="historyLoading" class="agent-history-state">
          <LoaderCircle :size="18" class="spinning" aria-hidden="true" />
          <span>加载中</span>
        </div>
        <div v-else-if="historyError" class="agent-history-state is-error" role="status">
          <TriangleAlert :size="18" aria-hidden="true" />
          <span>{{ historyError }}</span>
          <button type="button" @click="restoreAgentHistory">重试</button>
        </div>
        <div v-else-if="sessions.length === 0" class="agent-history-state">
          <MessageSquare :size="20" aria-hidden="true" />
          <span>暂无会话记录</span>
        </div>
        <div v-else class="agent-history-list">
          <article
            v-for="session in sessions"
            :key="session.id"
            class="agent-history-item"
            :class="{ active: activeSessionId === session.id, loading: switchingSessionId === session.id }"
          >
            <button
              type="button"
              class="agent-history-select"
              :disabled="agent.isBusy.value"
              @click="selectAgentSession(session.id)"
            >
              <strong>{{ session.title }}</strong>
              <span>{{ formatAgentSessionMeta(session) }}</span>
            </button>
            <span
              v-if="switchingSessionId === session.id"
              class="agent-history-item-spinner"
              title="正在加载会话"
              aria-label="正在加载会话"
            >
              <LoaderCircle :size="13" class="spinning" aria-hidden="true" />
            </span>
            <button
              v-else
              type="button"
              class="agent-history-delete"
              title="删除会话"
              aria-label="删除会话"
              :disabled="agent.isBusy.value"
              @click="removeAgentSession(session)"
            >
              <Trash2 :size="14" aria-hidden="true" />
            </button>
          </article>
        </div>
      </aside>

      <section class="agent-conversation" aria-label="Agent 对话">
        <div ref="messageFeed" class="agent-message-feed" aria-live="polite">
          <!-- 空状态引导卡片 -->
          <div v-if="messages.length === 0 && !agent.isBusy.value" class="agent-empty">
            <div class="agent-empty-hero">
              <div class="agent-empty-icon">
                <Bot :size="30" :stroke-width="1.6" aria-hidden="true" />
              </div>
              <h2 class="agent-empty-title">Agent 智能执行工作台</h2>
              <p class="agent-empty-desc">具备自主规划决策、多步工具调用（全网检索、复杂计算、MCP系统）的自动化执行流</p>
            </div>

            <div class="agent-empty-suggestions">
              <button
                v-for="(card, idx) in agentSuggestions"
                :key="idx"
                type="button"
                class="agent-suggestion-card"
                @click="applySuggestion(card.prompt)"
              >
                <div class="suggestion-header">
                  <component :is="card.icon" :size="15" class="suggestion-icon" aria-hidden="true" />
                  <span class="suggestion-title">{{ card.title }}</span>
                </div>
                <p class="suggestion-snippet">{{ card.desc }}</p>
              </button>
            </div>
          </div>

          <article
            v-for="message in messages"
            :key="message.id"
            class="agent-message"
            :class="`is-${message.role}`"
          >
            <div class="agent-message-avatar" aria-hidden="true">
              <Bot v-if="message.role === 'assistant'" :size="16" />
              <UserRound v-else :size="16" />
            </div>
            <div class="agent-message-content">
              <div
                v-if="message.role === 'assistant' && message.execution"
                class="agent-msg-execution-bar"
                :class="{ 'is-selected': selectedExecutionMessageId === message.id }"
                role="button"
                tabindex="0"
                :title="selectedExecutionMessageId === message.id ? '当前正在查看此轮执行' : '点击在右侧查看此轮执行过程'"
                @click="viewMessageExecution(message.id)"
                @keydown.enter="viewMessageExecution(message.id)"
              >
                <div class="execution-bar-info">
                  <Activity :size="13" class="execution-bar-icon" aria-hidden="true" />
                  <span class="execution-bar-text">{{ formatExecutionSummary(message.execution) }}</span>
                </div>
                <span class="execution-bar-action">
                  {{ selectedExecutionMessageId === message.id ? '查看中' : '回溯执行' }}
                  <ChevronRight :size="12" aria-hidden="true" />
                </span>
              </div>
              <template v-if="message.role === 'assistant'">
                <div
                  class="markdown-body agent-markdown-bubble"
                  @click="handleCodeBlockAction($event, message.id)"
                  v-html="message.renderedContent"
                ></div>

                <!-- 业务冲突与决策卡片 (支持快速执行与重新弹窗) -->
                <div
                  v-if="message.actionOptions && message.actionOptions.length > 0"
                  class="agent-msg-conflict-card"
                >
                  <div class="conflict-card-header">
                    <div class="conflict-card-title">
                      <TriangleAlert :size="15" class="conflict-card-icon" aria-hidden="true" />
                      <span>{{ message.conflictTitle || resolveConflictTitle(message.execution?.events, message.content) }}：</span>
                    </div>
                    <button
                      type="button"
                      class="conflict-card-reopen-btn"
                      title="打开大弹窗查看详细选项"
                      @click="openConflictModalForMessage(message)"
                    >
                      <ExternalLink :size="12" aria-hidden="true" />
                      <span>弹窗决策</span>
                    </button>
                  </div>
                  <div class="conflict-card-options-grid">
                    <div
                      v-for="(opt, oIdx) in message.actionOptions"
                      :key="oIdx"
                      class="conflict-grid-item"
                    >
                      <div class="conflict-grid-info">
                        <span class="conflict-grid-badge">{{ oIdx + 1 }}</span>
                        <div class="conflict-grid-text-wrap">
                          <span class="conflict-grid-label">{{ opt.label }}</span>
                          <span class="conflict-grid-prompt" :title="opt.prompt">{{ opt.prompt }}</span>
                        </div>
                      </div>
                      <div class="conflict-grid-actions">
                        <button
                          type="button"
                          class="conflict-item-btn-run"
                          :disabled="agent.isBusy.value"
                          title="立即发送给 Agent 执行"
                          @click="handleExecuteOption(opt.prompt)"
                        >
                          <Play :size="11" aria-hidden="true" />
                          <span>立即执行</span>
                        </button>
                        <button
                          type="button"
                          class="conflict-item-btn-fill"
                          :disabled="agent.isBusy.value"
                          title="填入输入框编辑"
                          @click="handleSelectOption(opt.prompt)"
                        >
                          <ArrowUpRight :size="11" aria-hidden="true" />
                          <span>填入</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Excel 成果与操作卡片 (随历史消息持久化) -->
                <div
                  v-if="message.workbookArtifact"
                  class="agent-workbook-artifact-card"
                  :class="`is-${message.workbookArtifact.workbookStatus}`"
                >
                  <div class="artifact-card-main">
                    <div class="artifact-icon-wrapper" :class="`is-${message.workbookArtifact.workbookStatus}`">
                      <FileSpreadsheet :size="20" aria-hidden="true" />
                    </div>

                    <div class="artifact-info">
                      <div class="artifact-header-row">
                        <span class="artifact-title" :title="message.workbookArtifact.filename">
                          {{ message.workbookArtifact.filename }}
                        </span>
                        <span class="artifact-status-pill" :class="`is-${message.workbookArtifact.workbookStatus}`">
                          <span class="pill-dot"></span>
                          <span v-if="message.workbookArtifact.workbookStatus === 'committed'">已更新至 v{{ message.workbookArtifact.revision }}</span>
                          <span v-else-if="message.workbookArtifact.workbookStatus === 'exported_unmodified'">导出的原文件 (v{{ message.workbookArtifact.revision }})</span>
                          <span v-else-if="message.workbookArtifact.workbookStatus === 'dry_run_discarded'">演习完成 (未修改)</span>
                          <span v-else-if="message.workbookArtifact.workbookStatus === 'error'">处理失败</span>
                        </span>
                      </div>

                      <p class="artifact-desc">
                        <template v-if="message.workbookArtifact.workbookStatus === 'committed'">
                          已安全保存修改 · 当前最新版本为 v{{ message.workbookArtifact.revision }}
                        </template>
                        <template v-else-if="message.workbookArtifact.workbookStatus === 'exported_unmodified'">
                          数据未产生改动 · 原始/导出工作簿已生成独立副本，可随时下载
                        </template>
                        <template v-else-if="message.workbookArtifact.workbookStatus === 'dry_run_discarded'">
                          演习模式已验证：系统已预估变动，工作簿文件未做实际改动
                        </template>
                        <template v-else-if="message.workbookArtifact.workbookStatus === 'error'">
                          工作簿在处理过程中发生异常，未能保存修改，请调整指令后重试
                        </template>
                      </p>

                      <div
                        v-if="message.workbookArtifact.workbookStatus === 'committed' || message.workbookArtifact.workbookStatus === 'exported_unmodified'"
                        class="artifact-action-row"
                      >
                        <button
                          type="button"
                          class="artifact-download-action-btn"
                          @click="downloadArtifactWorkbook(message.workbookArtifact)"
                        >
                          <Download :size="13" aria-hidden="true" />
                          <span>下载此版本工作簿 (.xlsx)</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </template>
              <p v-else class="agent-user-bubble">{{ message.content }}</p>
              <!-- 消息快捷操作栏（支持复制提问、编辑提问、复制Agent全文） -->
              <div class="agent-msg-actions" :class="{ 'is-user': message.role === 'user' }">
                <template v-if="message.role === 'user'">
                  <button
                    type="button"
                    class="agent-msg-action-btn"
                    data-tooltip="编辑问题"
                    aria-label="编辑问题"
                    @click="handleEditPrompt(message.content)"
                  >
                    <Pencil :size="13" :stroke-width="1.75" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="agent-msg-action-btn"
                    :class="{ copied: copiedMsgId === message.id }"
                    :data-tooltip="copiedMsgId === message.id ? '已复制' : '复制问题'"
                    :aria-label="copiedMsgId === message.id ? '已复制' : '复制问题'"
                    @click="copyMessageContent(message.id, message.content, 'user')"
                  >
                    <Check v-if="copiedMsgId === message.id" :size="13" :stroke-width="2" aria-hidden="true" />
                    <Copy v-else :size="13" :stroke-width="1.75" aria-hidden="true" />
                  </button>
                </template>
                <template v-else>
                  <button
                    type="button"
                    class="agent-msg-action-btn"
                    :class="{ copied: copiedMsgId === message.id }"
                    :data-tooltip="copiedMsgId === message.id ? '已复制' : '复制全文'"
                    :aria-label="copiedMsgId === message.id ? '已复制' : '复制全文'"
                    @click="copyMessageContent(message.id, message.content, 'assistant')"
                  >
                    <Check v-if="copiedMsgId === message.id" :size="13" :stroke-width="2" aria-hidden="true" />
                    <Copy v-else :size="13" :stroke-width="1.75" aria-hidden="true" />
                  </button>
                </template>
              </div>
            </div>
          </article>

          <article v-if="agent.isRunning.value" class="agent-message is-assistant is-live">
            <div class="agent-message-avatar" aria-hidden="true">
              <LoaderCircle :size="16" class="spinning" />
            </div>
            <div class="agent-message-content">
              <div
                v-if="renderedLiveAnswer"
                class="markdown-body agent-markdown-bubble"
                @click="handleCodeBlockAction($event, `live-${agent.agentRunId.value || 'agent'}`)"
                v-html="renderedLiveAnswer"
              ></div>
              <div class="agent-live-bubble">
                <span class="agent-pulse-dot" aria-hidden="true"></span>
                <p>{{ activeStatusText }}</p>
              </div>
            </div>
          </article>

          <article
            v-if="agent.status.value === 'waiting_approval' && agent.pendingApproval.value"
            class="agent-hitl-card"
            role="region"
            aria-label="高风险操作人工审批"
          >
            <header class="hitl-card-header">
              <div class="hitl-card-title-row">
                <span class="hitl-risk-badge" :class="`is-${agent.pendingApproval.value.riskLevel}`">
                  <TriangleAlert :size="14" aria-hidden="true" />
                  <span>{{ agent.pendingApproval.value.riskLevel === 'high' ? '高风险审批' : '中风险审批' }}</span>
                </span>
                <strong class="hitl-tool-name">{{ agent.pendingApproval.value.toolName }}</strong>
                <span class="hitl-step-tag">Step {{ agent.pendingApproval.value.step }}</span>
              </div>
              <span class="hitl-expires-tag">
                过期时间 {{ formatEventTime(agent.pendingApproval.value.expiresAt) }}
              </span>
            </header>

            <p class="hitl-reason">
              {{ agent.pendingApproval.value.reason || '该操作将修改工作簿数据，需要人工确认参数后方可执行。' }}
            </p>

            <div class="hitl-args-section">
              <div class="hitl-args-header">
                <span>{{ approvalEditMode ? '编辑工具参数 (JSON)' : '待执行工具参数' }}</span>
                <button
                  type="button"
                  class="hitl-mode-link"
                  :disabled="agent.approvalSubmitting.value"
                  @click="toggleApprovalEditMode"
                >
                  <Pencil :size="12" aria-hidden="true" />
                  <span>{{ approvalEditMode ? '取消改参' : '修改参数' }}</span>
                </button>
              </div>
              <textarea
                v-if="approvalEditMode"
                v-model="approvalMutatedArgsText"
                class="hitl-args-editor"
                rows="7"
                spellcheck="false"
                aria-label="修改工具参数 JSON"
              ></textarea>
              <pre v-else class="hitl-args-preview">{{ formattedApprovalArgs }}</pre>
            </div>

            <div v-if="approvalRejectMode" class="hitl-reject-box">
              <label class="hitl-reject-label" for="hitl-reject-reason-input">拒绝原因（将反馈给模型重新规划）</label>
              <input
                id="hitl-reject-reason-input"
                v-model="approvalRejectReason"
                type="text"
                class="hitl-reject-input"
                placeholder="例如：只修改文具分类，不要全表改动"
                maxlength="300"
              />
            </div>

            <p v-if="approvalLocalError || agent.approvalError.value" class="hitl-error-text" role="alert">
              {{ approvalLocalError || agent.approvalError.value }}
            </p>

            <footer class="hitl-card-actions">
              <template v-if="approvalEditMode">
                <button
                  type="button"
                  class="hitl-btn is-primary"
                  :disabled="agent.approvalSubmitting.value"
                  @click="handleSubmitApproval('EDITED')"
                >
                  <Check :size="14" aria-hidden="true" />
                  <span>{{ agent.approvalSubmitting.value ? '提交中...' : '确认改参并执行' }}</span>
                </button>
                <button
                  type="button"
                  class="hitl-btn is-ghost"
                  :disabled="agent.approvalSubmitting.value"
                  @click="toggleApprovalEditMode"
                >
                  返回
                </button>
              </template>
              <template v-else-if="approvalRejectMode">
                <button
                  type="button"
                  class="hitl-btn is-danger"
                  :disabled="agent.approvalSubmitting.value"
                  @click="handleSubmitApproval('REJECTED')"
                >
                  <X :size="14" aria-hidden="true" />
                  <span>{{ agent.approvalSubmitting.value ? '提交中...' : '确认拒绝该操作' }}</span>
                </button>
                <button
                  type="button"
                  class="hitl-btn is-ghost"
                  :disabled="agent.approvalSubmitting.value"
                  @click="approvalRejectMode = false"
                >
                  返回
                </button>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="hitl-btn is-primary"
                  :disabled="agent.approvalSubmitting.value"
                  @click="handleSubmitApproval('APPROVED')"
                >
                  <Check :size="14" aria-hidden="true" />
                  <span>{{ agent.approvalSubmitting.value ? '提交中...' : '批准执行' }}</span>
                </button>
                <button
                  type="button"
                  class="hitl-btn is-secondary"
                  :disabled="agent.approvalSubmitting.value"
                  @click="toggleApprovalEditMode"
                >
                  <Pencil :size="14" aria-hidden="true" />
                  <span>修改参数</span>
                </button>
                <button
                  type="button"
                  class="hitl-btn is-danger-outline"
                  :disabled="agent.approvalSubmitting.value"
                  @click="openApprovalRejectMode"
                >
                  <X :size="14" aria-hidden="true" />
                  <span>拒绝</span>
                </button>
                <button
                  type="button"
                  class="hitl-btn is-ghost"
                  :disabled="agent.approvalSubmitting.value"
                  @click="agent.cancel"
                >
                  <CircleStop :size="14" aria-hidden="true" />
                  <span>取消任务</span>
                </button>
              </template>
            </footer>
          </article>

          <article v-if="agent.status.value === 'failed'" class="agent-run-message is-error" role="alert">
            <CircleX :size="18" aria-hidden="true" />
            <div>
              <strong>{{ agent.errorCode.value || 'AGENT_FAILED' }}</strong>
              <p>{{ displayErrorMessage }}</p>
              <div
                v-if="agent.errorRootCause.value || agent.traceId.value"
                class="agent-error-attribution"
              >
                <span v-if="formatRootCauseLocation(agent.errorRootCause.value)" class="attribution-location">
                  定位：{{ formatRootCauseLocation(agent.errorRootCause.value) }}
                </span>
                <span
                  v-if="agent.errorRootCause.value?.causeCode"
                  class="attribution-cause-code"
                  :title="agent.errorRootCause.value.causeCode"
                >
                  {{ agent.errorRootCause.value.causeCode }}
                </span>
                <button
                  v-if="agent.traceId.value"
                  type="button"
                  class="attribution-trace-btn"
                  :class="{ copied: copiedMetaKey === 'live-trace' }"
                  :title="`点击复制完整 Trace ID: ${agent.traceId.value}`"
                  @click="copyMetaId('live-trace', agent.traceId.value, 'Trace ID')"
                >
                  <span>Trace: {{ compactId(agent.traceId.value) }}</span>
                  <Check v-if="copiedMetaKey === 'live-trace'" :size="11" aria-hidden="true" />
                  <Copy v-else :size="11" aria-hidden="true" />
                </button>
              </div>
            </div>
            <button type="button" :disabled="!canRetry" @click="retryLastTask">
              <RotateCcw :size="15" aria-hidden="true" />
              重新运行
            </button>
          </article>

          <article v-else-if="agent.status.value === 'cancelled'" class="agent-run-message is-cancelled" role="status">
            <CircleStop :size="18" aria-hidden="true" />
            <div>
              <strong>运行已取消</strong>
              <p>{{ displayErrorMessage }}</p>
            </div>
            <button type="button" :disabled="!canRetry" @click="retryLastTask">
              <RotateCcw :size="15" aria-hidden="true" />
              重新运行
            </button>
          </article>
        </div>

        <form class="agent-composer" @submit.prevent="submitTask">
          <div class="agent-composer-input">
            <div v-if="!isSelectedProfileAvailable" class="agent-profile-warning-banner" role="alert">
              <TriangleAlert :size="14" aria-hidden="true" />
              <span>当前选中的 Profile ({{ selectedProfile }}) 未在后端提供或暂不可用，请切换至可用预设后再提交任务。</span>
            </div>

            <!-- Excel 工作簿绑定面板 (当选中 Excel 相关 Profile 或已有绑定时展示) -->
            <div
              v-if="isExcelProfile || attachedWorkbook"
              class="agent-workbook-dock"
              :class="{ 'is-drag-over': isWorkbookDragOver, 'has-workbook': !!attachedWorkbook }"
              @dragenter.prevent="onWorkbookDragEnter"
              @dragover.prevent="onWorkbookDragOver"
              @dragleave.prevent="onWorkbookDragLeave"
              @drop.prevent="onWorkbookDrop"
            >
              <input
                ref="workbookFileInputRef"
                type="file"
                accept=".xlsx"
                class="workbook-hidden-file-input"
                @change="onWorkbookFileSelected"
              />

              <!-- 已绑定工作簿胶囊 -->
              <div
                v-if="attachedWorkbook"
                class="agent-workbook-capsule"
                :class="isExcelProfile ? 'is-active' : 'is-inactive'"
              >
                <div class="capsule-info">
                  <FileSpreadsheet
                    :size="15"
                    class="capsule-icon"
                    :class="isExcelProfile ? 'text-emerald' : 'text-muted'"
                  />
                  <span
                    class="capsule-name"
                    :title="attachedWorkbook.fileName"
                  >
                    {{ attachedWorkbook.fileName }}
                  </span>
                  <span
                    v-if="isExcelProfile"
                    class="capsule-badge"
                  >
                    v{{ attachedWorkbook.revision }}
                  </span>
                  <span
                    v-if="isExcelProfile && activeDatasetSelection"
                    class="capsule-dataset-pill"
                    :title="`当前工具状态寄存器活跃选区: ${activeDatasetSelection.handle}`"
                  >
                    <span class="dataset-pulse-dot" aria-hidden="true"></span>
                    选区: {{ activeDatasetSelection.count !== undefined ? `${activeDatasetSelection.count}行 ` : '' }}({{ activeDatasetSelection.handle }})
                  </span>
                  <template v-else>
                    <span class="capsule-inactive-tag">
                      当前预设未启用表格
                    </span>
                    <button
                      type="button"
                      class="capsule-switch-btn"
                      @click="selectedProfile = 'excel-agent-v1'"
                    >
                      切回表格模式
                    </button>
                  </template>
                </div>

                <div class="capsule-actions">
                  <button
                    type="button"
                    class="capsule-btn"
                    title="下载当前绑定的工作簿快照"
                    :disabled="agent.isBusy.value"
                    @click="downloadCurrentWorkbook"
                  >
                    <Download :size="12" aria-hidden="true" />
                    <span>下载</span>
                  </button>
                  <button
                    type="button"
                    class="capsule-btn"
                    title="更换工作簿文件"
                    :disabled="agent.isBusy.value || workbookUploading"
                    @click="() => triggerWorkbookUpload()"
                  >
                    <FileUp :size="12" aria-hidden="true" />
                    <span>更换</span>
                  </button>
                  <button
                    type="button"
                    class="capsule-remove-btn"
                    title="移除已绑定的工作簿"
                    :disabled="agent.isBusy.value"
                    @click="detachWorkbook"
                  >
                    <X :size="13" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div v-if="attachedWorkbook && isExcelProfile" class="agent-source-workbooks">
                <div v-for="source in auxiliaryWorkbooks" :key="source.workbookId" class="agent-source-workbook">
                  <div class="source-workbook-info">
                    <FileSpreadsheet :size="14" aria-hidden="true" />
                    <span class="source-workbook-name" :title="source.fileName">{{ source.fileName }}</span>
                    <span class="source-workbook-role">只读 · v{{ source.revision }}</span>
                  </div>
                  <div class="source-workbook-actions">
                    <button
                      type="button"
                      class="capsule-btn"
                      title="设为可写目标工作簿"
                      :disabled="agent.isBusy.value"
                      @click="promoteSourceToTarget(source)"
                    >
                      <Check :size="13" aria-hidden="true" />
                      <span>设为目标</span>
                    </button>
                    <button
                      type="button"
                      class="capsule-remove-btn"
                      title="移除只读源工作簿"
                      :disabled="agent.isBusy.value"
                      @click="removeSourceWorkbook(source.workbookId)"
                    >
                      <X :size="13" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  class="source-workbook-add"
                  :disabled="agent.isBusy.value || workbookUploading || auxiliaryWorkbooks.length >= 3"
                  @click="() => triggerWorkbookUpload('source')"
                >
                  <Plus :size="14" aria-hidden="true" />
                  添加只读源
                  <span>{{ auxiliaryWorkbooks.length }}/3</span>
                </button>
              </div>

              <!-- 未绑定时拖拽与上传区 -->
              <div
                v-else
                class="workbook-upload-dropzone pointer-events-auto"
                role="button"
                tabindex="0"
                :class="{ 'is-uploading': workbookUploading }"
                @click="() => triggerWorkbookUpload()"
                @keydown.enter="() => triggerWorkbookUpload()"
              >
                <LoaderCircle v-if="workbookUploading" :size="16" class="spinning pointer-events-none" aria-hidden="true" />
                <UploadCloud v-else :size="16" class="upload-icon pointer-events-none" aria-hidden="true" />
                <div class="upload-text-group pointer-events-none">
                  <span class="upload-primary-text">
                    {{ workbookUploading ? '正在上传并初始化工作簿快照...' : '点击或将 Excel 文件 (.xlsx) 拖拽至此处绑定' }}
                  </span>
                  <span class="upload-subtext">单文件上限 400MB · 仅支持纯数据表格 (自动不可变隔离保护)</span>
                </div>
              </div>
            </div>

            <textarea
              ref="promptTextareaRef"
              v-model="prompt"
              rows="3"
              maxlength="8000"
              :disabled="agent.isBusy.value"
              :placeholder="composerPlaceholder"
              aria-label="Agent 任务"
              @keydown="handlePromptKeydown"
            ></textarea>
            <span class="agent-char-count">{{ prompt.length }}/8000</span>
          </div>
          <button
            v-if="agent.isBusy.value"
            type="button"
            class="agent-action-btn stop-btn"
            :disabled="agent.status.value === 'cancelling'"
            :title="agent.status.value === 'cancelling' ? '正在停止...' : '停止运行'"
            :aria-label="agent.status.value === 'cancelling' ? '正在停止' : '停止运行'"
            @click="agent.cancel"
          >
            <CircleStop :size="18" aria-hidden="true" />
          </button>
          <button
            v-else
            type="submit"
            class="agent-action-btn send-btn"
            :class="{ ready: canSubmit }"
            :disabled="!canSubmit"
            title="运行任务 (Enter 发送，Shift+Enter 换行)"
            aria-label="运行任务"
          >
            <Play :size="16" fill="currentColor" aria-hidden="true" />
          </button>
        </form>
      </section>

      <aside class="agent-activity" :class="{ 'is-collapsed': activityCollapsed }" aria-label="Agent 执行过程">
        <header class="agent-activity-header">
          <div>
            <span class="agent-eyebrow">Execution</span>
            <strong>执行过程</strong>
          </div>
          <div class="agent-activity-actions">
            <span v-if="displayedExecution.isLive && displayedExecution.currentStep > 0" class="agent-step is-live">
              实时 Step {{ displayedExecution.currentStep }}/{{ displayedExecution.maxModelTurns }}
            </span>
            <span v-else-if="!displayedExecution.isLive && displayedExecution.events.length > 0" class="agent-step" :class="`is-${displayedExecution.status}`">
              {{ executionStatusBadge(displayedExecution.status) }}
            </span>
            <button
              v-if="isNarrowScreen"
              type="button"
              class="agent-drawer-close"
              title="关闭执行过程"
              aria-label="关闭执行过程"
              @click="activityCollapsed = true"
            >
              <X :size="16" aria-hidden="true" />
            </button>
            <button
              v-else
              type="button"
              class="agent-activity-toggle"
              title="展开或收起执行过程"
              :aria-expanded="!activityCollapsed"
              aria-label="展开或收起执行过程"
              @click="activityCollapsed = !activityCollapsed"
            >
              <ChevronDown :size="17" :class="{ rotated: !activityCollapsed }" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="agent-activity-list">
          <div v-if="displayedExecution.events.length === 0" class="agent-activity-empty">
            <Activity :size="22" :stroke-width="1.5" aria-hidden="true" />
            <span>暂无执行事件</span>
          </div>

          <article v-for="event in displayedExecution.events" :key="event.sequence" class="agent-event" :class="[eventTone(event), `event-kind-${toolMetadata(event)?.kind || 'generic'}`]">
            <span class="agent-event-dot" aria-hidden="true"></span>
            <div class="agent-event-body">
              <div class="agent-event-title">
                <strong>{{ eventTitle(event) }}</strong>
                <time :datetime="event.timestamp">{{ formatEventTime(event.timestamp) }}</time>
              </div>
              <p>{{ eventDetail(event) }}</p>
              <div v-if="toolMetadata(event) || toolResult(event)" class="agent-tool-result">
                <template v-if="toolMetadata(event)?.kind === 'web_search'">
                  <div class="agent-search-results">
                    <a
                      v-for="item in webSearchResults(event)"
                      :key="item.url"
                      class="agent-search-result"
                      :href="item.url"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <div class="search-result-header">
                        <Globe :size="12" class="search-result-icon" aria-hidden="true" />
                        <span class="search-result-source">{{ item.source }}<template v-if="item.publishedAt"> · {{ item.publishedAt }}</template></span>
                      </div>
                      <strong>{{ item.title }}</strong>
                      <p>{{ item.snippet }}</p>
                    </a>
                  </div>
                </template>
                <template v-else-if="toolMetadata(event)?.kind === 'mcp'">
                  <div class="agent-mcp-result">
                    <strong>{{ readText(toolMetadata(event)?.serverToolName, 'readonly_mcp') }}</strong>
                    <pre v-if="structuredContent(event)">{{ structuredContent(event) }}</pre>
                  </div>
                </template>
                <details v-if="toolResult(event)" class="agent-raw-details">
                  <summary class="agent-raw-summary">查看原始数据</summary>
                  <pre>{{ toolResult(event) }}</pre>
                </details>
              </div>
            </div>
          </article>
        </div>

        <div
          v-if="!displayedExecution.isLive && displayedExecution.status === 'failed' && displayedExecution.errorRootCause"
          class="agent-error-attribution is-history-panel"
        >
          <span v-if="formatRootCauseLocation(displayedExecution.errorRootCause)" class="attribution-location">
            定位：{{ formatRootCauseLocation(displayedExecution.errorRootCause) }}
          </span>
          <span
            v-if="displayedExecution.errorRootCause.causeCode"
            class="attribution-cause-code"
            :title="displayedExecution.errorRootCause.causeCode"
          >
            {{ displayedExecution.errorRootCause.causeCode }}
          </span>
          <button
            v-if="displayedExecution.traceId"
            type="button"
            class="attribution-trace-btn"
            :class="{ copied: copiedMetaKey === 'history-trace' }"
            :title="`点击复制完整 Trace ID: ${displayedExecution.traceId}`"
            @click="copyMetaId('history-trace', displayedExecution.traceId, 'Trace ID')"
          >
            <span>Trace: {{ compactId(displayedExecution.traceId) }}</span>
            <Check v-if="copiedMetaKey === 'history-trace'" :size="11" aria-hidden="true" />
            <Copy v-else :size="11" aria-hidden="true" />
          </button>
        </div>

        <div v-if="displayedExecution.requestId || displayedExecution.traceId || displayedExecution.agentRunId" class="agent-run-meta">
          <button
            v-if="displayedExecution.traceId"
            type="button"
            class="agent-meta-card is-copyable"
            :class="{ copied: copiedMetaKey === 'traceId' }"
            :title="`点击复制完整 Trace ID: ${displayedExecution.traceId}`"
            @click="copyMetaId('traceId', displayedExecution.traceId, 'Trace ID')"
          >
            <span class="meta-label-row">
              <span class="meta-label">Trace ID</span>
              <Check v-if="copiedMetaKey === 'traceId'" :size="11" class="meta-copy-icon" aria-hidden="true" />
              <Copy v-else :size="11" class="meta-copy-icon" aria-hidden="true" />
            </span>
            <span class="meta-val">{{ compactId(displayedExecution.traceId) }}</span>
          </button>
          <button
            v-if="displayedExecution.requestId"
            type="button"
            class="agent-meta-card is-copyable"
            :class="{ copied: copiedMetaKey === 'requestId' }"
            :title="`点击复制完整 Request ID: ${displayedExecution.requestId}`"
            @click="copyMetaId('requestId', displayedExecution.requestId, 'Request ID')"
          >
            <span class="meta-label-row">
              <span class="meta-label">Request ID</span>
              <Check v-if="copiedMetaKey === 'requestId'" :size="11" class="meta-copy-icon" aria-hidden="true" />
              <Copy v-else :size="11" class="meta-copy-icon" aria-hidden="true" />
            </span>
            <span class="meta-val">{{ compactId(displayedExecution.requestId) }}</span>
          </button>
          <button
            v-if="displayedExecution.agentRunId"
            type="button"
            class="agent-meta-card is-copyable"
            :class="{ copied: copiedMetaKey === 'agentRunId' }"
            :title="`点击复制完整 Run ID: ${displayedExecution.agentRunId}`"
            @click="copyMetaId('agentRunId', displayedExecution.agentRunId, 'Run ID')"
          >
            <span class="meta-label-row">
              <span class="meta-label">Run ID</span>
              <Check v-if="copiedMetaKey === 'agentRunId'" :size="11" class="meta-copy-icon" aria-hidden="true" />
              <Copy v-else :size="11" class="meta-copy-icon" aria-hidden="true" />
            </span>
            <span class="meta-val">{{ compactId(displayedExecution.agentRunId) }}</span>
          </button>
          <div v-if="displayedExecution.summary" class="agent-meta-card">
            <span class="meta-label">调用统计</span>
            <span class="meta-val">{{ displayedExecution.summary.modelTurns }} 轮次 / {{ displayedExecution.summary.toolCallCount }} 工具</span>
          </div>
          <div v-if="displayedExecution.summary?.usage" class="agent-meta-card">
            <span class="meta-label">Token 消耗</span>
            <span class="meta-val">{{ formatUsage(displayedExecution.summary.usage) }}</span>
          </div>
        </div>
      </aside>
    </div>
  </section>

  <!-- 业务冲突决策模态弹窗 (弹提示) -->
  <Teleport to="body">
    <div
      v-if="isConflictModalOpen && activeConflictDecision"
      class="conflict-modal-overlay"
      @click.self="closeConflictModal"
    >
      <div class="conflict-modal-card" role="dialog" aria-modal="true" aria-labelledby="conflict-modal-heading">
        <header class="conflict-modal-header">
          <div class="conflict-modal-header-info">
            <span class="conflict-modal-badge">
              <TriangleAlert :size="15" aria-hidden="true" />
              <span>数据冲突保护 · 等待用户决策</span>
            </span>
            <h3 id="conflict-modal-heading" class="conflict-modal-title">{{ activeConflictDecision.title }}</h3>
          </div>
          <button type="button" class="conflict-modal-close" title="关闭弹窗" @click="closeConflictModal">
            <X :size="18" aria-hidden="true" />
          </button>
        </header>

        <div class="conflict-modal-body">
          <div class="conflict-modal-reason-box">
            <div class="reason-box-title">
              <Sparkles :size="14" aria-hidden="true" />
              <span>冲突原因说明</span>
            </div>
            <p class="reason-box-desc">{{ activeConflictDecision.reason }}</p>
          </div>

          <div class="conflict-modal-prompt">
            <span>请选择是否允许写入及写入策略（点击「立即执行」直接生效）：</span>
          </div>

          <div class="conflict-modal-options-list">
            <div
              v-for="(opt, idx) in activeConflictDecision.options"
              :key="idx"
              class="conflict-modal-option-card"
            >
              <div class="option-card-main">
                <span class="option-card-index">{{ idx + 1 }}</span>
                <div class="option-card-content">
                  <div class="option-card-label">{{ opt.label }}</div>
                  <div class="option-card-prompt">{{ opt.prompt }}</div>
                </div>
              </div>
              <div class="option-card-buttons">
                <button
                  type="button"
                  class="btn-option-execute"
                  :disabled="agent.isBusy.value"
                  title="立即发送此决策给 Agent 执行"
                  @click="handleExecuteOption(opt.prompt)"
                >
                  <Play :size="13" aria-hidden="true" />
                  <span>立即执行</span>
                </button>
                <button
                  type="button"
                  class="btn-option-fill"
                  :disabled="agent.isBusy.value"
                  title="填入输入框，可在修改后发送"
                  @click="handleSelectOption(opt.prompt)"
                >
                  <ArrowUpRight :size="13" aria-hidden="true" />
                  <span>填入编辑</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <footer class="conflict-modal-footer">
          <span class="modal-footer-tip">💡 提示：您也可以关闭此弹窗，直接在下方输入框中用自然语言对 Agent 提出要求。</span>
          <button type="button" class="btn-modal-dismiss" @click="closeConflictModal">
            关闭
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Activity,
  Bot,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  CircleStop,
  CircleX,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileUp,
  Globe,
  KeyRound,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  TriangleAlert,
  UploadCloud,
  UserRound,
  Wrench,
  X,
  ArrowUpRight,
  Download,
  Sparkles,
  ExternalLink,
} from 'lucide-vue-next'
import { useAgentRun } from '../composables/useAgentRun'
import { useConfirm } from '../composables/useConfirm'
import { useToast } from '../composables/useToast'
import { db } from '../db'
import {
  appendAgentMessage,
  createAgentSession,
  createAgentSessionWithWorkbook,
  deleteAgentSession,
  listAgentSessions,
  loadAgentSession,
  type AgentSessionListItem,
  type AgentSessionRuntime,
  type AgentStoredExecution,
  type AgentStoredMessage,
} from '../services/agentPersistence'
import {
  AgentClientError,
  fetchExcelWorkbookMeta,
  fetchAgentProviders,
  fetchAgentProfiles,
  type AgentProfileInfo,
  loadAgentAccessKey,
  normalizeAgentErrorRootCause,
  saveAgentAccessKey,
  type AgentErrorRootCause,
  type AgentEvent,
  type AgentProviderId,
  type AgentProfileId,
  type AgentProviderInfo,
  type AgentRunRequest,
  type AgentAuxiliaryWorkbookBinding,
  type AgentUsage,
  type AgentWorkbookArtifact,
  type WorkbookStatus,
  uploadExcelWorkbook,
  downloadExcelWorkbookFile,
  isValidExcelFile,
} from '../services/agent'
import type { Message } from '../types/chat'
import { useMessageRenderer } from '../composables/useMessageRenderer'
import UiSelect, { type UiSelectOption } from '../components/UiSelect.vue'

interface AgentModelOption {
  key: string
  provider: AgentProviderId
  providerName: string
  model: string
}

interface WorkspaceMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  renderedContent?: string
  createdAt: number
  execution?: AgentStoredExecution
  workbookArtifact?: AgentWorkbookArtifact
  actionOptions?: Array<{ label: string; prompt: string }>
  conflictTitle?: string
}

const AGENT_CONTEXT_MAX_MESSAGES = 20
const AGENT_CONTEXT_MESSAGE_MAX_CHARS = 8000
const AGENT_CONTEXT_TOTAL_MAX_CHARS = 30_000

const agent = useAgentRun()
const { confirm } = useConfirm()
const providers = ref<AgentProviderInfo[]>([])
const providersLoading = ref(false)
const providerError = ref('')
const selectedModelKey = ref('')
const selectedProfile = ref<AgentProfileId>('agent-v1')
const accessKey = ref(loadAgentAccessKey())

interface AttachedWorkbookState {
  workbookId: string
  fileName: string
  revision: number
}

interface ActiveDatasetSelection {
  handle: string
  count?: number
}

const attachedWorkbook = ref<AttachedWorkbookState | null>(null)
const auxiliaryWorkbooks = ref<AgentAuxiliaryWorkbookBinding[]>([])
const activeDatasetSelection = ref<ActiveDatasetSelection | null>(null)
const previousProfileBeforeBind = ref<AgentProfileId | null>(null)
const workbookUploading = ref(false)
const workbookUploadError = ref('')
const isWorkbookDragOver = ref(false)
let dragEnterCounter = 0
const workbookFileInputRef = ref<HTMLInputElement | null>(null)
const workbookUploadRole = ref<'target' | 'source'>('target')

const isExcelProfile = computed(() =>
  selectedProfile.value.startsWith('excel-')
)
const accessKeyInput = ref<HTMLInputElement | null>(null)
const showAccessKey = ref(false)
const activityCollapsed = ref(false)
const historyCollapsed = ref(false)
const isNarrowScreen = ref(false)

function updateNarrowScreen(): void {
  if (typeof window !== 'undefined') {
    isNarrowScreen.value = window.matchMedia('(max-width: 1024px)').matches
  }
}

function closeMobileDrawers(): void {
  if (isNarrowScreen.value) {
    historyCollapsed.value = true
    activityCollapsed.value = true
  }
}

function toggleHistory(): void {
  historyCollapsed.value = !historyCollapsed.value
  if (!historyCollapsed.value && isNarrowScreen.value) {
    activityCollapsed.value = true
  }
}

function toggleActivity(): void {
  activityCollapsed.value = !activityCollapsed.value
  if (!activityCollapsed.value && isNarrowScreen.value) {
    historyCollapsed.value = true
  }
}

function handleKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && isNarrowScreen.value) {
    closeMobileDrawers()
  }
}
const prompt = ref('')
const messages = ref<WorkspaceMessage[]>([])
const sessions = ref<AgentSessionListItem[]>([])
const activeSessionId = ref<string | null>(null)
const historyLoading = ref(false)
const switchingSessionId = ref<string | null>(null)
const historyError = ref('')
const messageFeed = ref<HTMLElement | null>(null)
let sessionSwitchSeq = 0

const AGENT_NEW_DRAFT_STORAGE_KEY = 'ai_chat_agent_new_draft_v1'
const AGENT_NEW_DRAFT_KEY = '__new__'
const agentDrafts = new Map<string, string>()
let isSwitchingAgentSession = false

function getAgentDraftKey(sessionId: string | null): string {
  return sessionId ?? AGENT_NEW_DRAFT_KEY
}

function readPersistedAgentNewDraft(): string {
  try {
    return localStorage.getItem(AGENT_NEW_DRAFT_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function writePersistedAgentNewDraft(text: string): void {
  try {
    if (text) {
      localStorage.setItem(AGENT_NEW_DRAFT_STORAGE_KEY, text)
    } else {
      localStorage.removeItem(AGENT_NEW_DRAFT_STORAGE_KEY)
    }
  } catch {
    // 忽略隐私模式或存储配额导致的写入失败
  }
}

const initialAgentNewDraft = readPersistedAgentNewDraft()
if (initialAgentNewDraft) {
  agentDrafts.set(AGENT_NEW_DRAFT_KEY, initialAgentNewDraft)
}

function saveAgentDraft(sessionId: string | null, value = prompt.value): void {
  const key = getAgentDraftKey(sessionId)
  if (value) {
    agentDrafts.set(key, value)
  } else {
    agentDrafts.delete(key)
  }
  if (sessionId === null) {
    writePersistedAgentNewDraft(value)
  }
}

function restoreAgentDraft(sessionId: string | null): void {
  isSwitchingAgentSession = true
  try {
    prompt.value = agentDrafts.get(getAgentDraftKey(sessionId))
      ?? (sessionId === null ? readPersistedAgentNewDraft() : '')
  } finally {
    isSwitchingAgentSession = false
  }
}

watch(prompt, (val) => {
  if (isSwitchingAgentSession || activeSessionId.value !== null) return
  saveAgentDraft(null, val)
})
const lastRequest = ref<AgentRunRequest | null>(null)
const pendingModelKey = ref('')
const promptTextareaRef = ref<HTMLTextAreaElement | null>(null)
const { show: showToast } = useToast()
const copiedMsgId = ref<string | null>(null)
const copiedMetaKey = ref<string | null>(null)
let copiedMetaTimer: ReturnType<typeof setTimeout> | null = null

const TRACE_COMPONENT_LABELS: Record<string, string> = {
  http_gateway: '请求网关',
  agent_runner: '规划引擎',
  llm_http: '模型请求',
  llm_parser: '协议解析',
  tool_validator: '参数校验',
  tool_exec: '工具执行',
  excel_worker: '表格引擎',
  excel_python: '媒体保留引擎',
  hitl_gate: '审批门禁',
  workbook_commit: '工作簿提交',
}

const TRACE_STAGE_LABELS: Record<string, string> = {
  connect: '建立连接',
  headers: '响应头',
  ttft: '首包等待',
  stream_read: '流式读取',
  json_parse: 'JSON 解析',
  ajv_validate: 'Schema 校验',
  python_spawn: 'Python 引擎',
  cas_commit: '版本提交',
}

function formatRootCauseSegment(value: string | undefined, labels: Record<string, string>): string {
  if (!value) return ''
  const label = labels[value]
  return label ? `${label} (${value})` : value
}

function formatRootCauseLocation(rootCause?: AgentErrorRootCause | null): string {
  if (!rootCause) return ''
  const parts = [
    formatRootCauseSegment(rootCause.component, TRACE_COMPONENT_LABELS),
    formatRootCauseSegment(rootCause.stage, TRACE_STAGE_LABELS),
  ].filter(Boolean)
  return parts.join(' · ')
}

function copyMetaId(key: string, value: string, label: string): void {
  if (!value) return
  navigator.clipboard.writeText(value).then(() => {
    copiedMetaKey.value = key
    showToast(`已复制 ${label}`, 'success', 2000)
    if (copiedMetaTimer) clearTimeout(copiedMetaTimer)
    copiedMetaTimer = setTimeout(() => {
      if (copiedMetaKey.value === key) {
        copiedMetaKey.value = null
      }
    }, 2000)
  }).catch(() => {
    showToast('复制失败，请手动选择复制', 'error')
  })
}

function copyMessageContent(id: string, text: string, role: 'assistant' | 'user' = 'assistant') {
  if (!text) return
  navigator.clipboard.writeText(text).then(() => {
    copiedMsgId.value = id
    const label = role === 'user' ? '提问内容' : 'Agent 回复全文'
    showToast(`已复制${label}`, 'success', 2000)
    setTimeout(() => {
      if (copiedMsgId.value === id) {
        copiedMsgId.value = null
      }
    }, 2000)
  }).catch(() => {
    showToast('复制失败，请手动选择复制', 'error')
  })
}

function handleEditPrompt(content: string) {
  prompt.value = content
  nextTick(() => {
    promptTextareaRef.value?.focus()
  })
  showToast('已载入问题到输入框', 'success', 2000)
}

const { handleCodeBlockAction, renderContent, clearSnapshots, retainMessages } = useMessageRenderer()

watch(
  () => messages.value.map(message => message.id),
  ids => retainMessages(ids),
  { immediate: true },
)

onUnmounted(() => {
  if (copiedMetaTimer) {
    clearTimeout(copiedMetaTimer)
    copiedMetaTimer = null
  }
  clearSnapshots()
})

const agentSuggestions = [
  {
    icon: Globe,
    title: '全网前沿技术调研',
    desc: '检索并总结 2025 年主流开源 AI Agent 框架的发展趋势与对比分析',
    prompt: '请帮我全网检索并总结 2025 年主流开源 AI Agent 框架（如 LangGraph, CrewAI, AutoGen 等）的最新发展趋势，并输出优缺点对比表格。',
  },
  {
    icon: Calculator,
    title: '复合多步金融计算',
    desc: '计算本金 10 万元按年化 4.5% 复合增长 15 年的本息总额与关键差值',
    prompt: '请帮我计算：本金 100,000 元，按年化 4.5% 复利增长 15 年，最终本息总额是多少？并分别列出第 5 年、第 10 年和第 15 年的资产总额与收益增量。',
  },
  {
    icon: Clock,
    title: '时间与项目规划',
    desc: '查询当前系统真实时间，规划未来两周的产品迭代里程碑时间表',
    prompt: '请先查询当前的系统实时时间与日期，然后基于当前日期，帮我制定一份接下来为期两周的产品敏捷开发迭代计划与关键里程碑时间表。',
  },
  {
    icon: Wrench,
    title: 'MCP 联动环境检索',
    desc: '结合本地 MCP 工具快速检索只读资源与系统配置概要',
    prompt: '请使用本地可用的只读 MCP 工具，检索当前系统的配置信息与环境变量概要，并给出格式清晰的摘要。',
  },
]

function applySuggestion(text: string) {
  prompt.value = text
}

interface ConflictDecisionState {
  title: string
  conflictCode?: string
  reason: string
  options: Array<{ label: string; prompt: string }>
}

const isConflictModalOpen = ref(false)
const activeConflictDecision = ref<ConflictDecisionState | null>(null)

const FORMULA_PROTECT_TITLE = '公式保护确认（需用户确认是否继续修改）'
const CROSS_WORKBOOK_CONFLICT_TITLE = '跨表操作冲突确认（需用户确认是否允许写入）'

function resolveConflictTitle(events?: AgentEvent[], content?: string): string {
  if (events) {
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]
      if (ev.type === 'tool_completed' && ev.data && isRecord(ev.data.metadata)) {
        const meta = ev.data.metadata as Record<string, unknown>
        const hasConflictTitle = typeof meta.conflictTitle === 'string' && meta.conflictTitle.trim().length > 0
        const hasActionOptions = Array.isArray(meta.actionOptions) && meta.actionOptions.length > 0
        if (!hasConflictTitle && !hasActionOptions) continue
        if (hasConflictTitle) {
          return String(meta.conflictTitle).trim()
        }
        const code = typeof meta.errorCode === 'string'
          ? meta.errorCode
          : (typeof meta.conflictType === 'string' ? meta.conflictType : '')
        if (code === 'FORMULA_NOT_SUPPORTED') {
          return FORMULA_PROTECT_TITLE
        }
        if (code) {
          return CROSS_WORKBOOK_CONFLICT_TITLE
        }
      }
    }
  }
  if (content && (content.includes('FORMULA_NOT_SUPPORTED') || content.includes('公式保护'))) {
    return FORMULA_PROTECT_TITLE
  }
  return CROSS_WORKBOOK_CONFLICT_TITLE
}

function extractConflictReason(content: string): string {
  const extractLineReason = () => {
    const match = content.match(/原因说明：([^\n]+)/)
    return match ? match[1] : undefined
  }

  // 1. 优先匹配明确错误码，避免被数据样本中的常规词汇误触发
  if (content.includes('FORMULA_NOT_SUPPORTED')) {
    return extractLineReason() || '检测到目标单元格或工作簿包含公式，系统已启用公式保护；请用户确认是否授权继续执行（携带 allowFormula: true）或放弃本次修改。'
  }
  if (content.includes('DUPLICATE_SOURCE_KEY')) {
    return extractLineReason() || '源工作表匹配键存在重复记录，跨表关联存在多重对应歧义。系统已安全暂停写入，避免错误覆盖。'
  }
  if (content.includes('DUPLICATE_TARGET_KEY')) {
    return extractLineReason() || '目标工作表匹配键存在重复记录，存在多行共用同一键值的歧义，系统已安全暂停写入。'
  }
  if (content.includes('TARGET_COLUMN_NOT_FOUND')) {
    return '目标表中未找到待更新的列，需要您确认是改为新增列还是映射到其他已有列。'
  }
  if (content.includes('TARGET_VALUE_CONFLICT')) {
    return '目标单元格中已存在不同的旧值，需要您确认是否允许直接覆盖或保留现有值。'
  }
  if (content.includes('SOURCE_COLUMN_NOT_MAPPED')) {
    return '源表中存在未映射到目标表的列，需要您确认是忽略未映射列还是取消并重新明确映射。'
  }

  // 2. 兜底匹配精确中文标题特征
  if (content.includes('【公式保护') || content.includes('公式保护')) {
    return extractLineReason() || '检测到目标单元格或工作簿包含公式，系统已启用公式保护；请用户确认是否授权继续执行（携带 allowFormula: true）或放弃本次修改。'
  }
  if (
    content.includes('【跨表操作被安全暂停：源工作表存在重复匹配键】') ||
    content.includes('共用同一个编码') ||
    content.includes('复合键') ||
    (content.includes('源表') && content.includes('重复')) ||
    (content.includes('源工作表') && content.includes('重复'))
  ) {
    const lineReason = extractLineReason()
    if (lineReason) return lineReason
    if (content.includes('HQF1VY') || content.includes('共用同一个编码')) {
      return '源表中存在共用同一编码的重复记录（例如标配与带蒸笼款），推荐改用复合键（编码+产品名称）或指定保留策略以安全写入。'
    }
    return '源工作表匹配键存在重复记录，跨表关联存在多重对应歧义。系统已安全暂停写入，避免错误覆盖。'
  }
  if (content.includes('目标工作表存在重复匹配键')) {
    return extractLineReason() || '目标工作表匹配键存在重复记录，存在多行共用同一键值的歧义，系统已安全暂停写入。'
  }
  if (content.includes('目标表列不存在')) {
    return '目标表中未找到待更新的列，需要您确认是改为新增列还是映射到其他已有列。'
  }
  if (content.includes('目标单元格已有不同值')) {
    return '目标单元格中已存在不同的旧值，需要您确认是否允许直接覆盖或保留现有值。'
  }
  if (content.includes('未映射列')) {
    return '源表中存在未映射到目标表的列，需要您确认是忽略未映射列还是取消并重新明确映射。'
  }
  return '检测到表格数据冲突或待确认事项，系统已暂停写入以保护文件。请确认是否允许写入及具体策略。'
}

function resolveActionOptions(events?: AgentEvent[], content?: string): Array<{ label: string; prompt: string }> | undefined {
  if (events) {
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]
      if (ev.type === 'tool_completed' && ev.data && isRecord(ev.data.metadata)) {
        const opts = (ev.data.metadata as any).actionOptions
        if (Array.isArray(opts) && opts.length > 0) {
          return opts
        }
      }
    }
  }

  // Fallback: 如果元数据没有，从文本内容正则识别
  if (content) {
    if (
      content.includes('FORMULA_NOT_SUPPORTED') ||
      content.includes('公式保护')
    ) {
      return [
        {
          label: '允许在含公式工作簿上继续修改',
          prompt: '已确认风险，允许在包含公式的工作簿上继续执行刚才的修改，请携带 allowFormula: true 参数重试',
        },
        {
          label: '放弃对公式列的修改',
          prompt: '取消修改包含公式的单元格，保持公式不变',
        },
      ]
    }
    if (
      content.includes('DUPLICATE_SOURCE_KEY') ||
      content.includes('复合键') ||
      content.includes('共用同一个编码') ||
      content.includes('保留首条') ||
      (content.includes('源表') && content.includes('重复')) ||
      (content.includes('源工作表') && content.includes('重复'))
    ) {
      return [
        { label: '使用复合键关联匹配', prompt: '确认使用复合键匹配：请结合商品编码和产品名称作为联合主键，将源表的商品图片完整合并补全到目标表' },
        { label: '保留首条并写入', prompt: '允许写入，遇到重复键采用保留首条策略（use_first）继续合并商品图片' },
        { label: '保留末条并写入', prompt: '允许写入，遇到重复键采用保留末条策略（use_last）继续合并商品图片' },
        { label: '跳过重复项写入', prompt: '允许写入，但跳过存在重复键的行（skip）继续合并商品图片' },
      ]
    }
    if (content.includes('DUPLICATE_TARGET_KEY') || content.includes('目标工作表存在重复匹配键')) {
      return [
        { label: '改用复合键匹配', prompt: '改用复合键匹配：请补充区分度更高的列作为联合主键重新匹配' },
        { label: '查看目标表重复键明细', prompt: '请先查询并列出当前目标工作表中匹配键重复的具体行明细' },
      ]
    }
    if (content.includes('TARGET_COLUMN_NOT_FOUND') || content.includes('目标表列不存在')) {
      return [
        { label: '改用追加新列', prompt: '目标表无此列，请改用 excel_merge 将其作为新列追加到目标表' },
      ]
    }
    if (content.includes('TARGET_VALUE_CONFLICT') || content.includes('目标单元格已有不同值')) {
      return [
        { label: '允许覆盖目标值', prompt: '确认覆盖：允许将目标单元格已有的旧值覆盖为源表新值' },
        { label: '保留目标现有值', prompt: '保留目标值：目标单元格已有值的请保持不变，仅填充空单元格' },
      ]
    }
    if (content.includes('SOURCE_COLUMN_NOT_MAPPED') || content.includes('未映射列')) {
      return [
        { label: '忽略未映射列', prompt: '请忽略未映射的源表多余列，仅将已匹配列的数据追加到目标表' },
      ]
    }
  }
  return undefined
}

function openConflictModalForMessage(message: WorkspaceMessage) {
  if (!message.actionOptions || message.actionOptions.length === 0) return
  activeConflictDecision.value = {
    title: message.conflictTitle || resolveConflictTitle(message.execution?.events, message.content),
    reason: extractConflictReason(message.content),
    options: message.actionOptions,
  }
  isConflictModalOpen.value = true
}

function closeConflictModal() {
  isConflictModalOpen.value = false
}

async function handleExecuteOption(promptText: string) {
  isConflictModalOpen.value = false
  if (agent.isBusy.value) return
  prompt.value = promptText
  await submitTask(promptText)
}

function handleSelectOption(text: string) {
  isConflictModalOpen.value = false
  prompt.value = text
  nextTick(() => {
    promptTextareaRef.value?.focus()
  })
  showToast('已载入决策指令，按 Enter 即可直接发送', 'success', 2000)
}

let providerController: AbortController | null = null

const dynamicProfiles = ref<AgentProfileInfo[]>([])
const defaultProfileOptions: Array<{ id: AgentProfileId; label: string; disabled?: boolean }> = [
  { id: 'agent-v1', label: 'agent-v1 · Agent-v1 综合助手' },
  { id: 'excel-agent-v1', label: 'excel-agent-v1 · Excel 智能数据助手' },
  { id: 'troubleshoot-v1', label: 'troubleshoot-v1 · 安全排障助手' },
  { id: 'calculator-v0', label: 'calculator-v0 · 受控计算助手' },
  { id: 'tools-v0', label: 'tools-v0 · 计算与时区助手' },
]

const profileOptions = computed<Array<{ id: AgentProfileId; label: string; disabled?: boolean }>>(() => {
  const base = dynamicProfiles.value.length > 0
    ? dynamicProfiles.value.map(p => ({
        id: p.id,
        label: `${p.id} · ${p.name || p.toolNames.join(' + ')}`,
      }))
    : defaultProfileOptions

  if (selectedProfile.value && !base.some(p => p.id === selectedProfile.value)) {
    return [
      { id: selectedProfile.value, label: `${selectedProfile.value} (当前后端未提供此预设)`, disabled: true },
      ...base,
    ]
  }
  return base
})

const isSelectedProfileAvailable = computed(() => {
  const current = profileOptions.value.find(p => p.id === selectedProfile.value)
  return Boolean(current && !current.disabled)
})

const modelOptions = computed<AgentModelOption[]>(() => providers.value.flatMap(provider =>
  provider.agentModels.map(model => ({
    key: `${provider.id}:${model}`,
    provider: provider.id,
    providerName: provider.name,
    model,
  })),
))

const agentModelUiOptions = computed<UiSelectOption[]>(() => {
  if (modelOptions.value.length === 0) {
    return [{ value: '', label: '暂无可用模型', disabled: true }]
  }
  return modelOptions.value.map(opt => ({
    value: opt.key,
    label: `${opt.providerName} / ${opt.model}`,
  }))
})

const agentProfileUiOptions = computed<UiSelectOption[]>(() =>
  profileOptions.value.map(p => ({
    value: p.id,
    label: p.label,
    disabled: p.disabled,
  }))
)

const selectedModel = computed(() => modelOptions.value.find(option => option.key === selectedModelKey.value) ?? null)
const canSubmit = computed(() => Boolean(
  prompt.value.trim()
  && selectedModel.value
  && isSelectedProfileAvailable.value
  && !providersLoading.value
  && !historyLoading.value
  && switchingSessionId.value === null
  && !workbookUploading.value
  && (!isExcelProfile.value || attachedWorkbook.value)
))

const composerPlaceholder = computed(() => {
  if (isExcelProfile.value && !attachedWorkbook.value) {
    return '请先点击或拖拽上传上方所需的 Excel 工作簿 (.xlsx)，再输入任务指令'
  }
  if (isExcelProfile.value) {
    return '输入数据分析或修改指令 (例如: “统计各品类销售额” 或 “文具类商品价格打 9 折”)...'
  }
  return '输入需要 Agent 执行的任务'
})
const canRetry = computed(() => Boolean(lastRequest.value && !agent.isBusy.value))
const activityEvents = computed(() => agent.events.value.filter(event => event.type !== 'heartbeat' && event.type !== 'text_delta'))
const displayErrorMessage = computed(() => describeAgentError(agent.errorCode.value, agent.errorMessage.value))

const selectedExecutionMessageId = ref<string | null>(null)

const selectedMessage = computed(() => {
  if (!selectedExecutionMessageId.value) return null
  return messages.value.find(m => m.id === selectedExecutionMessageId.value) ?? null
})

const latestExecutionMessage = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const msg = messages.value[i]
    if (msg.role === 'assistant' && msg.execution) {
      return msg
    }
  }
  return null
})

const activeExecutionSnapshot = computed<AgentStoredExecution | null>(() => {
  if (selectedMessage.value?.execution) {
    return selectedMessage.value.execution
  }
  return latestExecutionMessage.value?.execution ?? null
})

const displayedExecution = computed(() => {
  const currentProfile = dynamicProfiles.value.find(p => p.id === selectedProfile.value)
  const defaultMaxTurns = currentProfile?.maxModelTurns ?? 8

  if (agent.isBusy.value) {
    return {
      isLive: true,
      status: agent.status.value,
      events: activityEvents.value,
      currentStep: agent.currentStep.value,
      maxModelTurns: agent.maxModelTurns.value || defaultMaxTurns,
      requestId: agent.requestId.value,
      traceId: agent.traceId.value,
      agentRunId: agent.agentRunId.value,
      summary: agent.summary.value,
      errorRootCause: agent.errorRootCause.value,
    }
  }
  const snapshot = activeExecutionSnapshot.value
  if (snapshot) {
    const startedEvent = snapshot.events.find(e => e.type === 'agent_started')
    const recordedMaxTurns = Number(startedEvent?.data?.maxModelTurns) || defaultMaxTurns
    const fallbackTraceEvent = snapshot.events.find(
      e => (e.type === 'agent_started' || e.type === 'run_failed' || e.type === 'agent_failed')
        && typeof e.data?.traceId === 'string'
        && e.data.traceId.trim().length > 0,
    )
    const fallbackTraceId = typeof fallbackTraceEvent?.data?.traceId === 'string'
      ? fallbackTraceEvent.data.traceId.trim()
      : ''
    return {
      isLive: false,
      status: snapshot.status,
      events: snapshot.events.filter(e => e.type !== 'heartbeat' && e.type !== 'text_delta'),
      currentStep: snapshot.currentStep,
      maxModelTurns: recordedMaxTurns,
      requestId: snapshot.requestId || '',
      traceId: snapshot.traceId || fallbackTraceId,
      agentRunId: snapshot.agentRunId || '',
      summary: snapshot.summary || null,
      errorRootCause: normalizeAgentErrorRootCause(snapshot.errorRootCause) ?? null,
    }
  }
  return {
    isLive: false,
    status: agent.status.value,
    events: activityEvents.value,
    currentStep: agent.currentStep.value,
    maxModelTurns: agent.maxModelTurns.value || defaultMaxTurns,
    requestId: agent.requestId.value,
    traceId: agent.traceId.value,
    agentRunId: agent.agentRunId.value,
    summary: agent.summary.value,
    errorRootCause: agent.errorRootCause.value,
  }
})

function viewMessageExecution(messageId: string): void {
  selectedExecutionMessageId.value = messageId
  activityCollapsed.value = false
  if (isNarrowScreen.value) {
    historyCollapsed.value = true
  }
}

function formatExecutionSummary(execution: AgentStoredExecution): string {
  const toolEvents = execution.events.filter(e => e.type === 'tool_started')
  const toolCount = execution.summary?.toolCallCount ?? toolEvents.length
  const stepCount = execution.currentStep || (execution.events.some(e => e.step > 0) ? Math.max(...execution.events.map(e => e.step)) : 1)
  const statusText = execution.status === 'completed'
    ? '完成'
    : execution.status === 'cancelled'
      ? '已取消'
      : '失败'
  if (toolCount > 0) {
    return `${stepCount} 步规划 · ${toolCount} 次工具调用 · ${statusText}`
  }
  return `${stepCount} 步规划 · 直接回答 · ${statusText}`
}

function executionStatusBadge(status: string): string {
  switch (status) {
    case 'completed': return '已完成'
    case 'failed': return '执行失败'
    case 'cancelled': return '已取消'
    default: return status
  }
}

const statusLabel = computed(() => ({
  idle: '就绪',
  connecting: '连接中',
  queued: '排队中',
  running: '运行中',
  using_tool: '执行工具',
  waiting_approval: '待审批',
  cancelling: '停止中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
}[agent.status.value]))

const renderedLiveAnswer = computed(() => {
  const content = agent.answer.value
  if (!content) return ''
  return renderContent({
    id: `live-${agent.agentRunId.value || 'agent'}`,
    role: 'assistant',
    content,
    status: 'streaming',
  } as Message)
})

const activeStatusText = computed(() => {
  switch (agent.status.value) {
    case 'connecting': return '正在建立 Agent 事件连接...'
    case 'queued': return '模型资源繁忙，任务正在队列中等待...'
    case 'running': return `模型正在处理第 ${Math.max(agent.currentStep.value, 1)} 步...`
    case 'using_tool': return '正在执行已批准的后端工具...'
    case 'waiting_approval': return '检测到高风险操作，等待人工审批确认...'
    case 'cancelling': return '正在终止模型和工具调用...'
    default: return 'Agent 正在运行...'
  }
})

const approvalEditMode = ref(false)
const approvalRejectMode = ref(false)
const approvalMutatedArgsText = ref('')
const approvalRejectReason = ref('')
const approvalLocalError = ref('')

const formattedApprovalArgs = computed(() => {
  const raw = agent.pendingApproval.value?.originalArguments
  if (raw === undefined) return '{}'
  try {
    return JSON.stringify(raw, null, 2)
  } catch {
    return String(raw)
  }
})

watch(
  () => agent.pendingApproval.value?.approvalId,
  () => {
    approvalEditMode.value = false
    approvalRejectMode.value = false
    approvalRejectReason.value = ''
    approvalLocalError.value = ''
    approvalMutatedArgsText.value = formattedApprovalArgs.value
  },
  { immediate: true },
)

function toggleApprovalEditMode(): void {
  approvalRejectMode.value = false
  approvalLocalError.value = ''
  approvalEditMode.value = !approvalEditMode.value
  if (approvalEditMode.value) {
    approvalMutatedArgsText.value = formattedApprovalArgs.value
  }
}

function openApprovalRejectMode(): void {
  approvalEditMode.value = false
  approvalLocalError.value = ''
  approvalRejectMode.value = true
}

async function handleSubmitApproval(decision: 'APPROVED' | 'EDITED' | 'REJECTED'): Promise<void> {
  approvalLocalError.value = ''
  let mutatedArguments: Record<string, unknown> | undefined
  if (decision === 'EDITED') {
    try {
      const parsed = JSON.parse(approvalMutatedArgsText.value)
      if (!isRecord(parsed)) {
        approvalLocalError.value = '修改后的工具参数必须是 JSON 对象。'
        return
      }
      mutatedArguments = parsed
    } catch {
      approvalLocalError.value = 'JSON 格式不正确，请检查后再提交。'
      return
    }
  }

  const ok = await agent.submitApproval({
    decision,
    mutatedArguments,
    rejectReason: decision === 'REJECTED' ? approvalRejectReason.value.trim() || undefined : undefined,
    accessKey: accessKey.value,
  })
  if (ok) {
    approvalEditMode.value = false
    approvalRejectMode.value = false
    approvalRejectReason.value = ''
  }
}

watch(accessKey, saveAgentAccessKey)
watch(modelOptions, options => {
  if (pendingModelKey.value && options.some(option => option.key === pendingModelKey.value)) {
    selectedModelKey.value = pendingModelKey.value
    pendingModelKey.value = ''
    return
  }
  if (!options.some(option => option.key === selectedModelKey.value)) {
    selectedModelKey.value = options[0]?.key ?? ''
  }
}, { immediate: true })
watch(() => [agent.events.value.length, agent.answer.value.length, messages.value.length], scrollToLatest)

onMounted(() => {
  updateNarrowScreen()
  window.addEventListener('resize', updateNarrowScreen)
  window.addEventListener('keydown', handleKeydown)
  activityCollapsed.value = window.matchMedia('(max-width: 1024px)').matches
  historyCollapsed.value = window.matchMedia('(max-width: 1180px)').matches
  void loadProviders()
  void loadProfiles()
  void restoreAgentHistory()
})

onBeforeUnmount(() => {
  providerController?.abort()
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', updateNarrowScreen)
    window.removeEventListener('keydown', handleKeydown)
  }
})

watch(selectedProfile, (newVal) => {
  if (!newVal) {
    selectedProfile.value = 'agent-v1'
  }
})

async function loadProfiles(): Promise<void> {
  try {
    const list = await fetchAgentProfiles(loadAgentAccessKey())
    if (list && list.length > 0) {
      dynamicProfiles.value = list
      // 保持当前选中的 Profile，绝不静默覆盖；若尚未选择，优先默认选中 agent-v1
      if (!selectedProfile.value) {
        selectedProfile.value = list.some(p => p.id === 'agent-v1') ? 'agent-v1' : list[0].id
      }
    }
  } catch {
    // 接口请求异常时保持内置 profileOptions 回退
  }
}

async function loadProviders(): Promise<void> {
  providerController?.abort()
  const activeController = new AbortController()
  providerController = activeController
  providersLoading.value = true
  providerError.value = ''
  try {
    providers.value = await fetchAgentProviders(activeController.signal)
    if (providers.value.length === 0) providerError.value = '后端尚未开放支持工具调用的 Agent 模型。'
  } catch (error) {
    if (activeController.signal.aborted) return
    providers.value = []
    providerError.value = error instanceof AgentClientError ? error.message : '无法读取 Agent 模型列表。'
  } finally {
    if (providerController === activeController) providersLoading.value = false
  }
}

function triggerWorkbookUpload(role: 'target' | 'source' = 'target'): void {
  if (agent.isBusy.value || workbookUploading.value) return
  if (role === 'source' && auxiliaryWorkbooks.value.length >= 3) return
  workbookUploadRole.value = role
  workbookFileInputRef.value?.click()
}

async function onWorkbookFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    await handleWorkbookUpload(file)
  } finally {
    input.value = ''
  }
}

function onWorkbookDragEnter(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes('Files')) return
  if (agent.isBusy.value || workbookUploading.value) return
  dragEnterCounter++
  if (dragEnterCounter === 1) {
    isWorkbookDragOver.value = true
  }
}

function onWorkbookDragOver(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes('Files')) return
  if (agent.isBusy.value || workbookUploading.value) return
  isWorkbookDragOver.value = true
}

function onWorkbookDragLeave(): void {
  dragEnterCounter = Math.max(0, dragEnterCounter - 1)
  if (dragEnterCounter === 0) {
    isWorkbookDragOver.value = false
  }
}

async function onWorkbookDrop(event: DragEvent): Promise<void> {
  dragEnterCounter = 0
  isWorkbookDragOver.value = false
  if (agent.isBusy.value || workbookUploading.value) return
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  await handleWorkbookUpload(file)
}

function getCurrentSessionRuntime(): AgentSessionRuntime {
  const model = selectedModel.value
  return {
    agentProfile: selectedProfile.value,
    provider: model?.provider || 'ollama',
    model: model?.model || 'default',
    workbookId: attachedWorkbook.value?.workbookId,
    workbookName: attachedWorkbook.value?.fileName,
    workbookRevision: attachedWorkbook.value?.revision,
    auxiliaryWorkbooks: auxiliaryWorkbooks.value.map(source => ({ ...source })),
  }
}

async function handleWorkbookUpload(file: File): Promise<void> {
  if (!isValidExcelFile(file)) {
    showToast('仅支持上传 .xlsx 格式的 Excel 工作簿', 'error', 3000)
    return
  }
  if (file.size > 400 * 1024 * 1024) {
    showToast('工作簿文件大小超出 400MB 上限', 'error', 3000)
    return
  }

  workbookUploading.value = true
  workbookUploadError.value = ''
  try {
    if (workbookUploadRole.value === 'source' && !attachedWorkbook.value) {
      throw new Error('请先绑定可写目标工作簿，再添加只读源。')
    }
    const res = await uploadExcelWorkbook(file, accessKey.value)

    if (!isExcelProfile.value) {
      previousProfileBeforeBind.value = selectedProfile.value
    }
    selectedProfile.value = 'excel-agent-v1'

    const uploadedWorkbook: AttachedWorkbookState = {
      workbookId: res.workbookId,
      fileName: res.fileName,
      revision: res.revision,
    }
    if (workbookUploadRole.value === 'source') {
      if (auxiliaryWorkbooks.value.length >= 3) throw new Error('最多添加 3 个只读源工作簿。')
      auxiliaryWorkbooks.value.push(uploadedWorkbook)
    } else {
      attachedWorkbook.value = uploadedWorkbook
      activeDatasetSelection.value = null
    }

    if (!attachedWorkbook.value) throw new Error('请先绑定可写目标工作簿。')

    const currentRuntime = getCurrentSessionRuntime()
    if (!activeSessionId.value) {
      const newSession = await createAgentSessionWithWorkbook(
        currentRuntime,
        attachedWorkbook.value,
        `表格: ${res.fileName}`
      )
      activeSessionId.value = newSession.id
      await refreshAgentSessionList()
    } else {
      await db.agentSessions.update(activeSessionId.value, {
        ...currentRuntime,
        workbookId: attachedWorkbook.value.workbookId,
        workbookName: attachedWorkbook.value.fileName,
        workbookRevision: attachedWorkbook.value.revision,
        auxiliaryWorkbooks: auxiliaryWorkbooks.value.map(source => ({ ...source })),
        updatedAt: Date.now(),
      })
      await refreshAgentSessionList()
    }

    showToast(`已成功绑定工作簿：${res.fileName} (v${res.revision})`, 'success', 2500)
  } catch (err: any) {
    workbookUploadError.value = err.message || '上传工作簿失败'
    showToast(workbookUploadError.value, 'error', 3500)
  } finally {
    workbookUploading.value = false
  }
}

async function detachWorkbook(): Promise<void> {
  if (agent.isBusy.value) return
  const fallbackProfile = previousProfileBeforeBind.value || 'agent-v1'
  attachedWorkbook.value = null
  auxiliaryWorkbooks.value = []
  activeDatasetSelection.value = null
  workbookUploadError.value = ''
  previousProfileBeforeBind.value = null
  if (activeSessionId.value) {
    await db.agentSessions.update(activeSessionId.value, {
      workbookId: undefined,
      workbookName: undefined,
      workbookRevision: undefined,
      auxiliaryWorkbooks: [],
      updatedAt: Date.now(),
    })
    await refreshAgentSessionList()
  }
  selectedProfile.value = fallbackProfile
  showToast('已解绑当前工作簿', 'success', 1500)
}

async function persistWorkbookBindings(): Promise<void> {
  if (!activeSessionId.value) return
  await db.agentSessions.update(activeSessionId.value, {
    ...getCurrentSessionRuntime(),
    updatedAt: Date.now(),
  })
  await refreshAgentSessionList()
}

async function removeSourceWorkbook(workbookId: string): Promise<void> {
  if (agent.isBusy.value) return
  auxiliaryWorkbooks.value = auxiliaryWorkbooks.value.filter(source => source.workbookId !== workbookId)
  await persistWorkbookBindings()
}

async function promoteSourceToTarget(source: AgentAuxiliaryWorkbookBinding): Promise<void> {
  if (agent.isBusy.value) return
  const sourceIndex = auxiliaryWorkbooks.value.findIndex(item => item.workbookId === source.workbookId)
  if (sourceIndex < 0) return
  const previousTarget = attachedWorkbook.value
  attachedWorkbook.value = { ...source }
  if (previousTarget) auxiliaryWorkbooks.value.splice(sourceIndex, 1, previousTarget)
  else auxiliaryWorkbooks.value.splice(sourceIndex, 1)
  activeDatasetSelection.value = null
  await persistWorkbookBindings()
}

function handleDownloadError(err: unknown, targetWorkbookId: string): void {
  if (err instanceof AgentClientError && err.status === 404) {
    if (attachedWorkbook.value?.workbookId === targetWorkbookId) {
      showToast('当前绑定的表格缓存已过期，已自动解除绑定，请重新上传', 'warning', 4000)
      void detachWorkbook()
    } else {
      showToast('该历史版本表格缓存已过期，无法下载', 'warning', 3000)
    }
    return
  }
  showToast(err instanceof Error ? err.message : '下载工作簿失败', 'error', 3000)
}

async function downloadCurrentWorkbook(): Promise<void> {
  if (!attachedWorkbook.value) return
  const { workbookId, fileName, revision } = attachedWorkbook.value
  const targetName = fileName.replace(/\.xlsx$/i, `_v${revision}.xlsx`)
  try {
    await downloadExcelWorkbookFile(workbookId, targetName, revision, accessKey.value)
    showToast('正在下载当前绑定的工作簿快照', 'success', 2000)
  } catch (err: unknown) {
    handleDownloadError(err, workbookId)
  }
}

async function downloadArtifactWorkbook(artifact?: AgentWorkbookArtifact): Promise<void> {
  if (!artifact?.workbookId) {
    showToast('当前未找到有效的工作簿信息，无法下载', 'error', 2500)
    return
  }
  const rev = artifact.revision
  const baseName = artifact.filename || `workbook_${artifact.workbookId}.xlsx`
  const targetName = baseName.replace(/\.xlsx$/i, `_v${rev}.xlsx`)

  try {
    await downloadExcelWorkbookFile(artifact.workbookId, targetName, rev, accessKey.value)
    showToast('工作簿下载已启动', 'success', 2000)
  } catch (err: unknown) {
    handleDownloadError(err, artifact.workbookId)
  }
}

async function submitTask(eventOrCustomTask?: SubmitEvent | string): Promise<void> {
  const task = (typeof eventOrCustomTask === 'string' ? eventOrCustomTask : prompt.value).trim()
  const runtime = selectedModel.value
  if (!task || !runtime || agent.isBusy.value) return

  const request: AgentRunRequest = {
    agentProfile: selectedProfile.value,
    provider: runtime.provider,
    model: runtime.model,
    agentTurnId: crypto.randomUUID(),
    messages: buildAgentContextMessages(task),
    ...(isExcelProfile.value && attachedWorkbook.value ? {
      workbookId: attachedWorkbook.value.workbookId,
      baseRevision: attachedWorkbook.value.revision,
      auxiliaryWorkbooks: auxiliaryWorkbooks.value.map(source => ({
        workbookId: source.workbookId,
        revision: source.revision,
      })),
    } : {}),
  }
  lastRequest.value = request
  const userMessage: WorkspaceMessage = {
    id: crypto.randomUUID(),
    role: 'user',
    content: task,
    createdAt: Date.now(),
  }
  messages.value.push(userMessage)
  if (typeof eventOrCustomTask !== 'string') {
    saveAgentDraft(activeSessionId.value, '')
  }
  isSwitchingAgentSession = true
  try {
    prompt.value = ''
  } finally {
    isSwitchingAgentSession = false
  }
  await persistAgentUserMessage(request, userMessage)
  const requestWithSession: AgentRunRequest = {
    ...request,
    ...(activeSessionId.value ? { agentSessionId: activeSessionId.value } : {}),
  }
  lastRequest.value = requestWithSession
  await executeRequest(requestWithSession)
}

function buildAgentContextMessages(task: string): AgentRunRequest['messages'] {
  const candidates: AgentRunRequest['messages'] = [
    ...messages.value.map(message => ({
      role: message.role,
      content: truncateAgentContextContent(message.content),
    })),
    { role: 'user', content: task },
  ]
  const selected: AgentRunRequest['messages'] = []
  let totalChars = 0

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const message = candidates[index]
    if (!message || selected.length >= AGENT_CONTEXT_MAX_MESSAGES) break
    if (totalChars + message.content.length > AGENT_CONTEXT_TOTAL_MAX_CHARS) break
    selected.unshift(message)
    totalChars += message.content.length
  }

  if (selected.length > 1 && selected[0]?.role === 'assistant') selected.shift()
  return selected
}

function truncateAgentContextContent(content: string): string {
  if (content.length <= AGENT_CONTEXT_MESSAGE_MAX_CHARS) return content

  const marker = '\n\n[中间内容已截断]\n\n'
  const retainedChars = AGENT_CONTEXT_MESSAGE_MAX_CHARS - marker.length
  const headChars = Math.ceil(retainedChars / 2)
  return `${content.slice(0, headChars)}${marker}${content.slice(-Math.floor(retainedChars / 2))}`
}

interface ActiveRunTracking {
  runId: string
  sessionId: string | null
  request: AgentRunRequest
  finalized: boolean
}

const activeRunTracking = ref<ActiveRunTracking | null>(null)

watch(
  () => [agent.status.value, agent.agentRunId.value] as const,
  ([nextStatus, nextRunId]) => {
    if (!['completed', 'failed', 'cancelled'].includes(nextStatus)) return
    const tracking = activeRunTracking.value
    if (!tracking || tracking.finalized) return
    if (nextRunId && tracking.runId && tracking.runId !== nextRunId) return
    if (tracking.sessionId && activeSessionId.value !== tracking.sessionId) return
    tracking.finalized = true
    void finalizeAgentRunOutcome(tracking.request, tracking.sessionId)
  },
  { flush: 'post' },
)

async function retryLastTask(): Promise<void> {
  if (!lastRequest.value || agent.isBusy.value) return
  const nextRequest: AgentRunRequest = {
    ...lastRequest.value,
    agentTurnId: crypto.randomUUID(),
    idempotencyKey: undefined,
    ...(isExcelProfile.value && attachedWorkbook.value ? {
      workbookId: attachedWorkbook.value.workbookId,
      baseRevision: attachedWorkbook.value.revision,
    } : {}),
  }
  lastRequest.value = nextRequest
  await executeRequest(nextRequest)
}

async function executeRequest(request: AgentRunRequest): Promise<void> {
  const targetSessionId = activeSessionId.value
  activeRunTracking.value = null
  await agent.run(request, accessKey.value, {
    onRunCreated: async (runId) => {
      activeRunTracking.value = {
        runId,
        sessionId: targetSessionId,
        request,
        finalized: false,
      }
      if (targetSessionId) {
        await db.agentSessions.update(targetSessionId, {
          activeRunId: runId,
          updatedAt: Date.now(),
        }).catch(() => undefined)
      }
    },
  })
  // 若建单阶段即失败（尚未拿到 runId），走一次性前置失败收尾；已建单任务由终态 watcher 统一收口
  const settledTracking = activeRunTracking.value as ActiveRunTracking | null
  if (!settledTracking && ['completed', 'failed', 'cancelled'].includes(agent.status.value)) {
    await finalizeAgentRunOutcome(request, targetSessionId)
  } else if (
    settledTracking
    && !settledTracking.finalized
    && ['completed', 'failed', 'cancelled'].includes(agent.status.value)
  ) {
    settledTracking.finalized = true
    await finalizeAgentRunOutcome(settledTracking.request, settledTracking.sessionId)
  }
}

async function finalizeAgentRunOutcome(
  request: AgentRunRequest,
  targetSessionId: string | null,
): Promise<void> {
  if (targetSessionId && activeSessionId.value !== targetSessionId) {
    return
  }

  if (targetSessionId && ['completed', 'failed', 'cancelled'].includes(agent.status.value)) {
    await db.agentSessions.update(targetSessionId, {
      activeRunId: undefined,
      updatedAt: Date.now(),
    }).catch(() => undefined)
  }

  let executionSnapshot: AgentStoredExecution | undefined
  try {
    executionSnapshot = JSON.parse(JSON.stringify(agent.exportSnapshot()))
  } catch {
    executionSnapshot = agent.exportSnapshot()
  }

  const currentRunId = agent.agentRunId.value
  const alreadyPersisted = Boolean(
    currentRunId
    && messages.value.some(m => m.role === 'assistant' && m.execution?.agentRunId === currentRunId),
  )

  if (agent.status.value === 'completed') {
    const finalAnswer = agent.answer.value.trim() || '任务已完成。'
    const summary = agent.summary.value
    if (summary?.workbookId && attachedWorkbook.value?.workbookId) {
      if (summary.workbookId !== attachedWorkbook.value.workbookId) {
        console.warn('[agent] 回调工作簿 ID 与当前绑定不匹配，忽略版本递增')
      } else if (summary.workbookStatus === 'committed' && summary.newRevision) {
        attachedWorkbook.value.revision = summary.newRevision
        if (activeSessionId.value) {
          await db.agentSessions.update(activeSessionId.value, {
            workbookRevision: summary.newRevision,
            updatedAt: Date.now(),
          })
          await refreshAgentSessionList()
        }
      }
    } else if (summary?.workbookStatus === 'committed' && summary.newRevision && attachedWorkbook.value) {
      attachedWorkbook.value.revision = summary.newRevision
      if (activeSessionId.value) {
        await db.agentSessions.update(activeSessionId.value, {
          workbookRevision: summary.newRevision,
          updatedAt: Date.now(),
        })
        await refreshAgentSessionList()
      }
    }

    let artifact: AgentWorkbookArtifact | undefined = undefined
    if (
      summary?.workbookStatus &&
      summary.workbookStatus !== 'no_change' &&
      summary.workbookStatus !== 'cancelled'
    ) {
      artifact = {
        workbookId: summary.workbookId || attachedWorkbook.value?.workbookId || '',
        revision: summary.newRevision ?? attachedWorkbook.value?.revision ?? 1,
        filename: summary.filename || attachedWorkbook.value?.fileName || `workbook_${summary.workbookId || 'data'}.xlsx`,
        workbookStatus: summary.workbookStatus as WorkbookStatus,
        createdAt: Date.now(),
      }
    }

    if (executionSnapshot?.events) {
      for (const ev of executionSnapshot.events) {
        if (ev.type === 'tool_completed' && ev.data && isRecord(ev.data.metadata)) {
          const meta = ev.data.metadata
          if (typeof meta.handle === 'string') {
            activeDatasetSelection.value = {
              handle: meta.handle,
              count: typeof meta.matchedRows === 'number' ? meta.matchedRows : undefined,
            }
          }
        }
      }
    }

    if (alreadyPersisted) return

    const actionOptions = resolveActionOptions(executionSnapshot?.events, finalAnswer)
    const conflictTitle = actionOptions && actionOptions.length > 0
      ? resolveConflictTitle(executionSnapshot?.events, finalAnswer)
      : undefined
    if (actionOptions && actionOptions.length > 0 && conflictTitle) {
      activeConflictDecision.value = {
        title: conflictTitle,
        reason: extractConflictReason(finalAnswer),
        options: actionOptions,
      }
      isConflictModalOpen.value = true
    }

    const assistantMessageId = crypto.randomUUID()
    const assistantMessage: WorkspaceMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: finalAnswer,
      renderedContent: renderContent({
        id: assistantMessageId,
        role: 'assistant',
        content: finalAnswer,
        status: 'done',
      } as Message),
      createdAt: Date.now(),
      execution: executionSnapshot,
      workbookArtifact: artifact,
      actionOptions,
      conflictTitle,
    }
    messages.value.push(assistantMessage)
    selectedExecutionMessageId.value = assistantMessageId
    await persistAgentAssistantMessage(request, assistantMessage)
  } else if (agent.status.value === 'failed' || agent.status.value === 'cancelled') {
    if (agent.errorCode.value === 'AGENT_UNAUTHORIZED') {
      showAccessKey.value = true
      await nextTick()
      accessKeyInput.value?.focus()
    }

    if (executionSnapshot?.events) {
      for (const ev of executionSnapshot.events) {
        if (ev.type === 'tool_completed' && ev.data && isRecord(ev.data.metadata)) {
          const meta = ev.data.metadata
          if (typeof meta.handle === 'string') {
            activeDatasetSelection.value = {
              handle: meta.handle,
              count: typeof meta.matchedRows === 'number' ? meta.matchedRows : undefined,
            }
          }
        }
      }
    }

    if (alreadyPersisted) return

    const fallbackText = agent.answer.value.trim()
      ? agent.answer.value
      : (agent.status.value === 'cancelled' ? 'Agent 运行已取消。' : (displayErrorMessage.value || 'Agent 运行中断。'))

    const actionOptions = resolveActionOptions(executionSnapshot?.events, fallbackText)
    const conflictTitle = actionOptions && actionOptions.length > 0
      ? resolveConflictTitle(executionSnapshot?.events, fallbackText)
      : undefined
    if (actionOptions && actionOptions.length > 0 && conflictTitle) {
      activeConflictDecision.value = {
        title: conflictTitle,
        reason: extractConflictReason(fallbackText),
        options: actionOptions,
      }
      isConflictModalOpen.value = true
    }

    const assistantMessageId = crypto.randomUUID()
    const assistantMessage: WorkspaceMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: fallbackText,
      renderedContent: renderContent({
        id: assistantMessageId,
        role: 'assistant',
        content: fallbackText,
        status: 'done',
      } as Message),
      createdAt: Date.now(),
      execution: executionSnapshot,
      actionOptions,
      conflictTitle,
    }
    messages.value.push(assistantMessage)
    selectedExecutionMessageId.value = assistantMessageId
    await persistAgentAssistantMessage(request, assistantMessage)
  }
}

function resetWorkspaceState(): void {
  activeRunTracking.value = null
  activeSessionId.value = null
  messages.value = []
  selectedExecutionMessageId.value = null
  lastRequest.value = null
  selectedProfile.value = 'agent-v1'
  attachedWorkbook.value = null
  auxiliaryWorkbooks.value = []
  workbookUploadError.value = ''
  previousProfileBeforeBind.value = null
  agent.reset()
  clearSnapshots()
}

function startNewAgentSession(): void {
  if (agent.isBusy.value) return
  ++sessionSwitchSeq
  switchingSessionId.value = null
  if (activeSessionId.value !== null) {
    saveAgentDraft(activeSessionId.value)
  }
  resetWorkspaceState()
  restoreAgentDraft(null)
  if (isNarrowScreen.value) historyCollapsed.value = true
}

function clearWorkspace(): void {
  if (agent.isBusy.value) return
  ++sessionSwitchSeq
  switchingSessionId.value = null
  saveAgentDraft(activeSessionId.value, '')
  resetWorkspaceState()
  restoreAgentDraft(null)
  if (isNarrowScreen.value) historyCollapsed.value = true
}

async function restoreAgentHistory(): Promise<void> {
  historyLoading.value = true
  historyError.value = ''
  try {
    sessions.value = await listAgentSessions()
  } catch (error) {
    historyError.value = '无法读取本地会话记录'
    console.warn('[agent] 读取会话记录失败', error)
    return
  } finally {
    historyLoading.value = false
  }

  const latestSession = sessions.value[0]
  if (latestSession) {
    switchingSessionId.value = latestSession.id
    try {
      await openAgentSession(latestSession.id, { saveCurrentDraft: false })
    } catch (error) {
      console.warn('[agent] 恢复最近会话失败', error)
      showToast('恢复最近会话失败', 'error', 2500)
    } finally {
      if (switchingSessionId.value === latestSession.id) {
        switchingSessionId.value = null
      }
    }
  } else {
    restoreAgentDraft(null)
  }
}

async function selectAgentSession(sessionId: string): Promise<void> {
  if (
    agent.isBusy.value
    || sessionId === activeSessionId.value
    || sessionId === switchingSessionId.value
  ) {
    return
  }
  switchingSessionId.value = sessionId
  try {
    await openAgentSession(sessionId)
  } catch (error) {
    showToast('无法加载所选会话', 'error', 2500)
    console.warn('[agent] 加载会话失败', error)
  } finally {
    if (switchingSessionId.value === sessionId) {
      switchingSessionId.value = null
    }
  }
}

async function openAgentSession(
  sessionId: string,
  options: { saveCurrentDraft?: boolean } = {},
): Promise<void> {
  const currentSwitchSeq = ++sessionSwitchSeq
  const session = await loadAgentSession(sessionId)
  if (currentSwitchSeq !== sessionSwitchSeq) return
  if (!session) {
    await refreshAgentSessionList()
    return
  }

  if (options.saveCurrentDraft !== false) {
    saveAgentDraft(activeSessionId.value)
  }
  clearSnapshots()
  activeSessionId.value = session.id
  messages.value = session.messages.map(message => {
    const actionOptions = (message as any).actionOptions || resolveActionOptions(message.execution?.events, message.content)
    const conflictTitle = actionOptions && actionOptions.length > 0
      ? ((message as any).conflictTitle || resolveConflictTitle(message.execution?.events, message.content))
      : undefined
    return {
      ...message,
      execution: message.execution,
      workbookArtifact: message.workbookArtifact,
      actionOptions,
      conflictTitle,
      renderedContent: message.role === 'assistant'
        ? renderContent({
            id: message.id,
            role: 'assistant',
            content: message.content,
            status: 'done',
          } as Message)
        : undefined,
    }
  })
  const lastExecMsg = [...messages.value].reverse().find(m => m.role === 'assistant' && m.execution)
  selectedExecutionMessageId.value = lastExecMsg?.id ?? null
  lastRequest.value = null
  restoreAgentDraft(session.id)
  activeRunTracking.value = null
  agent.reset()
  selectedProfile.value = session.agentProfile || 'agent-v1'
  attachedWorkbook.value = null
  auxiliaryWorkbooks.value = []
  const modelKey = `${session.provider}:${session.model}`
  if (modelOptions.value.some(option => option.key === modelKey)) {
    selectedModelKey.value = modelKey
    pendingModelKey.value = ''
  } else {
    pendingModelKey.value = modelKey
  }
  if (isNarrowScreen.value) historyCollapsed.value = true
  scrollToLatest()

  await applyAgentSessionWorkbookRuntime(session, currentSwitchSeq)

  if (session.activeRunId && currentSwitchSeq === sessionSwitchSeq && activeSessionId.value === session.id) {
    void resumeSessionActiveRun(session, session.activeRunId, currentSwitchSeq)
  }
}

async function resumeSessionActiveRun(
  session: AgentSessionListItem,
  runId: string,
  switchSeq: number,
): Promise<void> {
  const syntheticRequest: AgentRunRequest = {
    agentProfile: session.agentProfile,
    provider: session.provider,
    model: session.model,
    agentSessionId: session.id,
    messages: [],
    ...(session.workbookId ? { workbookId: session.workbookId, baseRevision: session.workbookRevision } : {}),
  }
  activeRunTracking.value = {
    runId,
    sessionId: session.id,
    request: syntheticRequest,
    finalized: false,
  }
  await agent.attachExistingRun(runId, accessKey.value)
  if (switchSeq !== sessionSwitchSeq || activeSessionId.value !== session.id) return
  if (
    activeRunTracking.value
    && activeRunTracking.value.runId === runId
    && !activeRunTracking.value.finalized
    && ['completed', 'failed', 'cancelled'].includes(agent.status.value)
  ) {
    activeRunTracking.value.finalized = true
    await finalizeAgentRunOutcome(syntheticRequest, session.id)
  }
}

async function removeAgentSession(session: AgentSessionListItem): Promise<void> {
  if (agent.isBusy.value) return
  const confirmed = await confirm({
    title: '删除 Agent 会话',
    message: `确定删除“${session.title}”吗？删除后无法恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return

  try {
    await deleteAgentSession(session.id)
    agentDrafts.delete(session.id)
    const deletingActiveSession = activeSessionId.value === session.id
    await refreshAgentSessionList()
    if (deletingActiveSession) {
      ++sessionSwitchSeq
      switchingSessionId.value = null
      resetWorkspaceState()
      const nextSession = sessions.value[0]
      if (nextSession) {
        switchingSessionId.value = nextSession.id
        try {
          await openAgentSession(nextSession.id, { saveCurrentDraft: false })
        } finally {
          if (switchingSessionId.value === nextSession.id) {
            switchingSessionId.value = null
          }
        }
      } else {
        restoreAgentDraft(null)
      }
    }
  } catch (error) {
    console.warn('[agent] 删除会话失败', error)
    showToast('删除本地会话失败', 'error', 2500)
  }
}

async function persistAgentUserMessage(
  request: AgentRunRequest,
  message: WorkspaceMessage
): Promise<void> {
  const runtime = toAgentSessionRuntime(request)
  try {
    if (activeSessionId.value) {
      await appendAgentMessage(activeSessionId.value, runtime, toAgentStoredMessage(message))
    } else {
      const session = await createAgentSession(runtime, toAgentStoredMessage(message))
      activeSessionId.value = session.id
    }
    await refreshAgentSessionList()
  } catch (error) {
    console.warn('[agent] 保存用户消息失败', error)
    showToast('保存提问记录失败', 'error', 2500)
    await refreshAgentSessionList().catch(() => {})
  }
}

async function persistAgentAssistantMessage(
  request: AgentRunRequest,
  message: WorkspaceMessage
): Promise<void> {
  if (!activeSessionId.value) return
  try {
    await appendAgentMessage(
      activeSessionId.value,
      toAgentSessionRuntime(request),
      toAgentStoredMessage(message)
    )
    await refreshAgentSessionList()
  } catch (error) {
    console.warn('[agent] 保存回答失败', error)
    showToast('保存回答记录失败', 'error', 2500)
    await refreshAgentSessionList().catch(() => {})
  }
}

async function refreshAgentSessionList(): Promise<void> {
  sessions.value = await listAgentSessions()
  historyError.value = ''
}

async function applyAgentSessionWorkbookRuntime(
  session: AgentSessionListItem,
  switchSeq: number,
): Promise<void> {
  const auxSources = (session.auxiliaryWorkbooks ?? []).slice(0, 3)
  if (!session.workbookId && auxSources.length === 0) return

  const primaryPromise = session.workbookId
    ? (async () => {
        const revision = session.workbookRevision || 1
        try {
          const meta = await fetchExcelWorkbookMeta(session.workbookId!, accessKey.value, undefined, revision)
          return {
            ok: true as const,
            workbook: {
              workbookId: session.workbookId!,
              fileName: session.workbookName || meta.fileName,
              revision,
            },
          }
        } catch {
          return { ok: false as const }
        }
      })()
    : Promise.resolve(null)

  const auxPromises = auxSources.map(async (source) => {
    try {
      const meta = await fetchExcelWorkbookMeta(source.workbookId, accessKey.value, undefined, source.revision)
      return {
        ok: true as const,
        workbook: {
          workbookId: source.workbookId,
          fileName: source.fileName || meta.fileName,
          revision: source.revision,
        },
      }
    } catch {
      return {
        ok: false as const,
        label: source.fileName || source.workbookId,
      }
    }
  })

  const [primaryResult, auxResults] = await Promise.all([
    primaryPromise,
    Promise.all(auxPromises),
  ])

  if (switchSeq !== sessionSwitchSeq || activeSessionId.value !== session.id) return

  if (primaryResult) {
    if (primaryResult.ok) {
      attachedWorkbook.value = primaryResult.workbook
    } else {
      attachedWorkbook.value = null
      showToast('原目标工作簿已失效或无权访问，请重新上传。', 'warning', 4000)
    }
  }

  const nextAux: AttachedWorkbookState[] = []
  for (const result of auxResults) {
    if (result.ok) {
      nextAux.push(result.workbook)
    } else {
      showToast(`只读源 ${result.label} 已失效，已从会话绑定中移除。`, 'warning', 3500)
    }
  }
  auxiliaryWorkbooks.value = nextAux
}

function toAgentSessionRuntime(request: AgentRunRequest): AgentSessionRuntime {
  const boundSources = new Map(auxiliaryWorkbooks.value.map(source => [source.workbookId, source]))
  return {
    agentProfile: request.agentProfile,
    provider: request.provider,
    model: request.model,
    workbookId: attachedWorkbook.value?.workbookId,
    workbookName: attachedWorkbook.value?.fileName,
    workbookRevision: attachedWorkbook.value?.revision,
    auxiliaryWorkbooks: (request.auxiliaryWorkbooks ?? []).flatMap(source => {
      const binding = boundSources.get(source.workbookId)
      return binding && binding.revision === source.revision ? [{ ...binding }] : []
    }),
  }
}

function toAgentStoredMessage(message: WorkspaceMessage): AgentStoredMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
    ...(message.execution ? { execution: message.execution } : {}),
    ...(message.workbookArtifact ? { workbookArtifact: message.workbookArtifact } : {}),
    ...(message.actionOptions ? { actionOptions: message.actionOptions } : {}),
  }
}

function formatAgentSessionMeta(session: AgentSessionListItem): string {
  const updatedAt = new Date(session.updatedAt).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${updatedAt} · ${session.messageCount} 条消息`
}

function handlePromptKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  void submitTask()
}

function scrollToLatest(): void {
  void nextTick(() => {
    if (messageFeed.value) messageFeed.value.scrollTop = messageFeed.value.scrollHeight
  })
}

function eventTitle(event: AgentEvent): string {
  switch (event.type) {
    case 'agent_started': return 'Agent 已启动'
    case 'agent_queued': return '等待模型资源'
    case 'model_started': return `模型调用 #${event.step}`
    case 'model_completed': return `模型调用 #${event.step} 完成`
    case 'tool_started': return `执行工具 ${readText(event.data.name, 'unknown')}`
    case 'tool_completed': return `工具 ${readText(event.data.name, 'unknown')} 已结束`
    case 'approval_required': return `等待审批 ${readText(event.data.toolName, '高危工具')}`
    case 'approval_resolved': return `审批结果 ${readText(event.data.decision, '已处理')}`
    case 'text_delta': return '正在生成答复'
    case 'assistant_message': return '最终答复已生成'
    case 'agent_completed':
    case 'run_completed': return 'Agent 运行完成'
    case 'agent_failed':
    case 'run_failed': return 'Agent 运行失败'
    case 'agent_cancelled':
    case 'run_cancelled': return 'Agent 运行取消'
    case 'heartbeat': return '连接保持中'
  }
}

function eventDetail(event: AgentEvent): string {
  switch (event.type) {
    case 'agent_started': return `${readText(event.data.provider)} / ${readText(event.data.model)}`
    case 'agent_queued': return `当前队列位置 ${readNumber(event.data.position)}`
    case 'model_started': return `请求模型 ${readText(event.data.model)}`
    case 'model_completed': {
      const toolCalls = readNumber(event.data.toolCallCount)
      return toolCalls > 0 ? `模型请求 ${toolCalls} 次工具调用` : `结束原因 ${readText(event.data.finishReason, 'unknown')}`
    }
    case 'tool_started': return `第 ${readNumber(event.data.ordinal)} 次工具调用`
    case 'tool_completed': return `${event.data.isError === true ? '执行失败' : '执行成功'} · ${readNumber(event.data.durationMs)} ms`
    case 'approval_required': return readText(event.data.reason, `高风险操作 ${readText(event.data.toolName)} 需人工审批`)
    case 'approval_resolved': return `审核人 ${readText(event.data.decidedBy, 'admin')} · ${readText(event.data.decision)}`
    case 'text_delta': return '实时流式输出中'
    case 'assistant_message': return `第 ${event.step} 步生成答复`
    case 'agent_completed':
    case 'run_completed': return `${readNumber(event.data.modelTurns)} 次模型调用 · ${readNumber(event.data.toolCallCount)} 次工具调用`
    case 'agent_failed':
    case 'run_failed': return readText(event.data.message, 'Agent 运行失败。')
    case 'agent_cancelled':
    case 'run_cancelled': return readText(event.data.message, 'Agent 运行已取消。')
    case 'heartbeat': return '事件连接正常'
  }
}

function eventTone(event: AgentEvent): string {
  if (event.type === 'agent_failed' || event.type === 'run_failed' || (event.type === 'tool_completed' && event.data.isError === true)) return 'is-error'
  if (event.type === 'agent_completed' || event.type === 'run_completed' || event.type === 'assistant_message' || event.type === 'tool_completed' || event.type === 'approval_resolved') return 'is-success'
  if (event.type === 'agent_cancelled' || event.type === 'run_cancelled') return 'is-muted'
  return 'is-active'
}

function toolResult(event: AgentEvent): string {
  return event.type === 'tool_completed' ? readText(event.data.result, '') : ''
}

interface WebSearchResultView {
  title: string
  url: string
  snippet: string
  publishedAt: string | null
  source: string
}

function toolMetadata(event: AgentEvent): Record<string, unknown> | null {
  if (event.type !== 'tool_completed' || !isRecord(event.data.metadata)) return null
  return event.data.metadata
}

function webSearchResults(event: AgentEvent): WebSearchResultView[] {
  const metadata = toolMetadata(event)
  if (!metadata || metadata.kind !== 'web_search' || !Array.isArray(metadata.results)) return []
  const seen = new Set<string>()
  const results: WebSearchResultView[] = []
  for (const value of metadata.results) {
    if (!isRecord(value)) continue
    const url = readHttpUrl(value.url)
    const title = readText(value.title, '')
    if (!url || !title || seen.has(url)) continue
    seen.add(url)
    results.push({
      title,
      url,
      snippet: readText(value.snippet, ''),
      publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : null,
      source: readText(value.source, new URL(url).hostname),
    })
  }
  return results
}

function structuredContent(event: AgentEvent): string {
  const metadata = toolMetadata(event)
  if (!metadata || !isRecord(metadata.structuredContent)) return ''
  return JSON.stringify(metadata.structuredContent, null, 2)
}

function readHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function formatEventTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '--:--:--' : date.toLocaleTimeString('zh-CN', { hour12: false })
}

function compactId(value: string): string {
  return value.length <= 18 ? value : `${value.slice(0, 8)}...${value.slice(-6)}`
}

function formatUsage(usage: AgentUsage): string {
  return `${usage.inputTokens ?? 0} in / ${usage.outputTokens ?? 0} out`
}

function readText(value: unknown, fallback = '-'): string {
  return typeof value === 'string' && value ? value : fallback
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function describeAgentError(code: string, fallback: string): string {
  const messages: Record<string, string> = {
    AGENT_UNAUTHORIZED: 'Agent 密钥不正确或尚未配置。',
    AGENT_LOOPBACK_REQUIRED: '当前 Agent 只允许从后端所在主机访问。',
    AGENT_QUEUE_FULL: '模型等待队列已满，请稍后重新运行。',
    AGENT_QUEUE_TIMEOUT: '等待模型执行超时，请稍后重新运行。',
    AGENT_TIMEOUT: 'Agent 整次运行超时，模型和工具调用已停止。',
    MODEL_TIMEOUT: '模型调用超时，请检查 Ollama 运行状态后重试。',
    TOOL_TIMEOUT: '工具执行超时，本次 Agent 运行已停止。',
    MODEL_PROVIDER_FAILED: '模型服务调用失败，请检查 Ollama 服务和模型状态。',
    MODEL_RESPONSE_INVALID: '模型返回的工具调用格式不符合 Agent 协议。',
    TOOL_ARGUMENTS_INVALID: '模型生成的工具参数未通过后端校验。',
    TOOL_EXECUTION_FAILED: '后端工具执行失败，本次运行已停止。',
    AGENT_LIMIT_EXCEEDED: '本次运行已达到模型或工具调用上限。',
    AGENT_STREAM_INCOMPLETE: 'Agent 连接在返回最终状态前已断开。',
    AGENT_PROTOCOL_ERROR: 'Agent 事件流不符合前端协议校验。',
    AGENT_PROTOCOL_VERSION_UNSUPPORTED: '前后端 Agent 事件协议版本不兼容。',
    AGENT_NETWORK_ERROR: '无法连接 Agent 接口，请检查后端服务。',
    NOT_FOUND: 'Agent 接口尚未开放，请检查后端 AGENT_ENABLED 和访问模式。',
    CLIENT_ABORTED: '本次运行已停止，可以重新运行同一任务。',
    APPROVAL_EXPIRED: '该审批单已超时失效，请重新发起任务。',
    APPROVAL_ALREADY_DECIDED: '该审批单已被处理，无需重复提交。',
    VERSION_CONFLICT: '工作簿在等待审批期间已被更新，请基于最新版本重试。',
    AGENT_SESSION_CONFLICT: '当前会话已有进行中或待审批任务，请先处理后再发起新任务。',
  }
  return messages[code] ?? (fallback || 'Agent 运行失败。')
}
</script>

<style scoped>
/* ─── 整体工作区容器 ───────────────────────────── */
.agent-workspace {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  color: var(--text-primary);
  background: var(--bg-canvas);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}

.agent-workspace:has(> .agent-notice) {
  grid-template-rows: auto auto minmax(0, 1fr);
}

/* ─── 顶部工具栏（轻量紧凑 56px） ──────────────── */
.agent-toolbar {
  min-width: 0;
  min-height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-topbar);
  backdrop-filter: blur(16px);
  z-index: 10;
}

.agent-heading {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

.agent-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.agent-title-row h1 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.agent-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-pill);
  padding: 3px 9px;
  color: var(--text-secondary);
  background: var(--bg-surface-2);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

.agent-status-dot {
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--text-faint);
  transition: all var(--motion-fast) ease;
}

.agent-status.is-running .agent-status-dot,
.agent-status.is-using_tool .agent-status-dot,
.agent-status.is-connecting .agent-status-dot,
.agent-status.is-queued .agent-status-dot,
.agent-status.is-cancelling .agent-status-dot {
  background: var(--warning);
  box-shadow: 0 0 8px var(--warning);
  animation: agent-pulse 1.4s ease-in-out infinite;
}

.agent-status.is-completed .agent-status-dot {
  background: var(--success);
  box-shadow: 0 0 6px var(--success-bg);
}

.agent-status.is-failed .agent-status-dot {
  background: var(--danger);
  box-shadow: 0 0 6px var(--danger-bg);
}

@keyframes agent-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.35); opacity: 0.65; }
}

/* ─── 顶栏控制器 ───────────────────────────────── */
.agent-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.agent-model-field,
.agent-key-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.agent-topbar-ui-select {
  max-width: 220px;
}

.agent-topbar-ui-select :deep(.ui-select-trigger) {
  height: 28px;
  max-width: 220px;
}

.field-label {
  font-size: 11px;
  color: var(--text-muted);
  font-weight: 500;
  white-space: nowrap;
}

/* 精致定制 Select 下拉框 */
.agent-select-wrapper {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.agent-select-wrapper select {
  appearance: none;
  -webkit-appearance: none;
  height: 28px;
  padding: 0 28px 0 12px;
  font-size: 11.5px;
  font-family: var(--font-mono);
  color: var(--text-secondary);
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-pill);
  cursor: pointer;
  outline: none;
  max-width: 220px;
  transition: all var(--motion-fast) ease;
}

.agent-select-wrapper select:hover:not(:disabled) {
  border-color: var(--accent-border);
  color: var(--accent-text);
  background: var(--accent-bg);
}

.agent-select-wrapper select:focus {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}

:global([data-theme="light"]) .agent-select-wrapper select {
  background: #f3f4f6;
  border-color: rgba(0, 0, 0, 0.08);
  color: #4b5563;
}

:global([data-theme="light"]) .agent-select-wrapper select:hover:not(:disabled) {
  background: #e5e7eb;
  border-color: var(--accent-border);
  color: var(--accent-text);
}

.select-chevron {
  position: absolute;
  right: 8px;
  pointer-events: none;
  color: var(--text-muted);
  transition: transform var(--motion-fast) ease;
}

/* 紧凑 Agent 密钥输入框 */
.agent-key-input {
  position: relative;
  width: 155px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 4px 0 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  background: var(--bg-surface-2);
  transition: width var(--motion-base) var(--ease-standard), border-color var(--motion-fast) ease;
}

.agent-key-input:hover {
  border-color: var(--border);
}

.agent-key-input:focus-within {
  width: 210px;
  border-color: var(--accent-border);
  box-shadow: var(--focus-ring);
  background: var(--bg-surface-3);
}

.agent-key-input .key-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.agent-key-input input {
  min-width: 0;
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 11.5px;
  font-family: var(--font-mono);
  color: var(--text-primary);
  padding: 0;
}

.key-toggle-btn {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--text-muted);
  border-radius: var(--radius-xs);
  cursor: pointer;
  flex-shrink: 0;
  transition: color var(--motion-fast) ease;
}

.key-toggle-btn:hover {
  color: var(--text-primary);
}

.agent-icon-button {
  position: relative;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  background: var(--bg-surface-2);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all var(--motion-fast) ease;
}

.agent-activity-toggle-btn {
  position: relative;
}

.agent-activity-badge {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning, #f59e0b);
  box-shadow: 0 0 6px var(--warning, #f59e0b);
  animation: agent-pulse 1.4s ease-in-out infinite;
}

.agent-icon-button:hover:not(:disabled) {
  border-color: var(--accent-border);
  color: var(--accent-text);
  background: var(--accent-bg);
  transform: translateY(-1px);
}

.agent-icon-button[aria-expanded="false"] {
  color: var(--text-muted);
  opacity: 0.7;
}

button:disabled,
select:disabled,
textarea:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

/* ─── 警告通知栏 ───────────────────────────────── */
.agent-notice {
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 18px;
  border-bottom: 1px solid var(--warning-border);
  color: var(--warning);
  background: var(--warning-bg);
  font-size: 12.5px;
}

.agent-notice span {
  flex: 1;
}

.agent-notice button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--warning-border);
  border-radius: var(--radius-xs);
  padding: 3px 8px;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font-size: 11.5px;
  transition: background var(--motion-fast) ease;
}

.agent-notice button:hover {
  background: rgba(251, 191, 36, 0.15);
}

/* ─── 主体三栏布局与双侧栏折叠 ────────────────── */
.agent-main {
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 420px;
  overflow: hidden;
  transition: grid-template-columns var(--motion-slow) var(--ease-standard);
}

/* 左侧历史折叠 */
.agent-main.is-history-collapsed {
  grid-template-columns: 0px minmax(0, 1fr) 420px;
}

.agent-main.is-history-collapsed .agent-history {
  display: none !important;
}

/* 右侧过程折叠 */
.agent-main.is-activity-collapsed {
  grid-template-columns: 240px minmax(0, 1fr) 0px;
}

.agent-main.is-activity-collapsed .agent-activity {
  display: none !important;
}

/* 双侧栏同时折叠（宽屏全屏画布） */
.agent-main.is-history-collapsed.is-activity-collapsed {
  grid-template-columns: minmax(0, 1fr);
}

.agent-conversation,
.agent-activity,
.agent-history {
  min-width: 0;
  min-height: 0;
}

/* ─── 会话历史侧栏 ─────────────────────────────── */
.agent-history {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  border-right: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  backdrop-filter: blur(20px);
}

.agent-history-header {
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.agent-history-header strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.agent-history-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.agent-history-actions button {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  color: var(--text-secondary);
  background: var(--bg-surface-2);
  cursor: pointer;
  transition: all var(--motion-fast) ease;
}

.agent-history-actions button:hover:not(:disabled) {
  border-color: var(--accent-border);
  color: var(--accent-text);
  background: var(--accent-bg);
}

.agent-drawer-close:hover {
  border-color: var(--danger-border) !important;
  color: var(--danger) !important;
  background: var(--danger-bg) !important;
}

.agent-history-list {
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
}

.agent-history-item {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 26px;
  align-items: center;
  margin-bottom: 3px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  transition: all var(--motion-fast) ease;
}

.agent-history-item:hover {
  border-color: var(--border-subtle);
  background: var(--bg-surface-2);
}

.agent-history-item.active {
  border-color: var(--accent-border);
  background: var(--accent-bg);
}

.agent-history-item.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 2px;
  background: var(--accent);
}

.agent-history-select {
  display: block;
  padding: 8px 6px 8px 10px;
  text-align: left;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  min-width: 0;
}

.agent-history-select strong,
.agent-history-select span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-history-select strong {
  font-size: 12px;
  font-weight: 550;
  color: var(--text-secondary);
}

.agent-history-item.active .agent-history-select strong {
  color: var(--text-primary);
}

.agent-history-select span {
  margin-top: 3px;
  font-size: 10.5px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.agent-history-delete {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: var(--radius-xs);
  color: var(--text-muted);
  background: transparent;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--motion-fast) ease, color var(--motion-fast) ease, background var(--motion-fast) ease;
}

.agent-history-item:hover .agent-history-delete,
.agent-history-item.active .agent-history-delete,
.agent-history-delete:focus-visible {
  opacity: 1;
}

.agent-history-delete:hover:not(:disabled) {
  color: var(--danger);
  background: var(--danger-bg);
}

.agent-history-item-spinner {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  color: var(--accent);
}

.agent-history-state {
  min-height: 140px;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  padding: 16px;
  color: var(--text-faint);
  font-size: 11px;
}

/* ─── 中间对话区域 ─────────────────────────────── */
.agent-conversation {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  background: rgba(7, 7, 15, 0.16);
}

.agent-message-feed {
  min-height: 0;
  overflow-y: auto;
  padding: 24px max(24px, calc((100% - 920px) / 2));
}

/* 空状态与引导卡片 */
.agent-empty {
  min-height: 380px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 12px;
}

.agent-empty-hero {
  text-align: center;
  margin-bottom: 22px;
}

.agent-empty-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-md);
  color: var(--accent);
  background: var(--accent-bg);
  box-shadow: var(--shadow-accent);
  margin: 0 auto 12px;
}

.agent-empty-title {
  font-size: 18px;
  font-weight: 650;
  color: var(--text-primary);
  margin: 0 0 6px;
}

.agent-empty-desc {
  font-size: 12.5px;
  color: var(--text-muted);
  margin: 0;
  max-width: 480px;
  line-height: 1.5;
}

.agent-empty-suggestions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  width: 100%;
  max-width: 660px;
}

.agent-suggestion-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 11px 13px;
  text-align: left;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  cursor: pointer;
  transition: border-color var(--motion-fast) ease, background var(--motion-fast) ease, transform var(--motion-fast) ease;
}

.agent-suggestion-card:hover {
  border-color: var(--accent-border);
  background: var(--bg-surface-2);
  transform: translateY(-2px);
  box-shadow: var(--shadow-sm);
}

.suggestion-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.suggestion-icon {
  color: var(--accent);
}

.suggestion-snippet {
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.45;
  margin: 0;
}

/* 消息行 */
.agent-message {
  max-width: 920px;
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin: 0 auto 22px;
}

.agent-message.is-user {
  flex-direction: row-reverse;
}

.agent-message-avatar {
  width: 32px;
  height: 32px;
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  background: var(--bg-surface-2);
}

.agent-message.is-user .agent-message-avatar {
  border: none;
  background: #7c3aed;
  color: #fff;
  box-shadow: 0 2px 10px rgba(124, 58, 237, 0.24);
}

.agent-message-content {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  max-width: min(88%, 840px);
}

.agent-message.is-user .agent-message-content {
  align-items: flex-end;
}

/* 用户气泡 */
.agent-user-bubble {
  margin: 0;
  padding: 12px 18px;
  border-radius: 14px 4px 14px 14px;
  color: #fff;
  background: #7c3aed;
  box-shadow: 0 4px 16px rgba(124, 58, 237, 0.22);
  max-width: 100%;
  font-size: 15px;
  line-height: 1.6;
  overflow-wrap: break-word;
  user-select: text;
}

/* 助手 Markdown 气泡 */
/* ─── 消息中 Execution 回溯状态胶囊 ──────────────── */
.agent-msg-execution-bar {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: fit-content;
  max-width: 100%;
  min-height: 32px;
  margin-bottom: 8px;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 1.2;
  background: rgba(148, 163, 184, 0.14);
  border: none;
  cursor: pointer;
  transition: background 0.18s ease, box-shadow 0.18s ease;
  user-select: none;
}

:global([data-theme="light"]) .agent-msg-execution-bar {
  background: #ebf0f7;
}

.agent-msg-execution-bar:hover {
  background: rgba(59, 130, 246, 0.16);
}

:global([data-theme="light"]) .agent-msg-execution-bar:hover {
  background: #e1e9f5;
}

.agent-msg-execution-bar.is-selected {
  background: rgba(59, 130, 246, 0.18);
  box-shadow: inset 0 0 0 1px rgba(59, 130, 246, 0.22);
}

:global([data-theme="light"]) .agent-msg-execution-bar.is-selected {
  background: #dce7f7;
  box-shadow: inset 0 0 0 1px rgba(59, 130, 246, 0.22);
}

.execution-bar-info {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-secondary);
}

.execution-bar-icon {
  color: var(--primary, #3b82f6);
  flex-shrink: 0;
}

.execution-bar-text {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.execution-bar-action {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  color: var(--text-tertiary, var(--text-muted));
  font-size: 11px;
}

.agent-msg-execution-bar:hover .execution-bar-action {
  color: var(--primary, #3b82f6);
}

.agent-step.is-live {
  border-color: rgba(59, 130, 246, 0.35);
  color: #3b82f6;
  background: rgba(59, 130, 246, 0.08);
}

.agent-step.is-completed {
  border-color: rgba(16, 185, 129, 0.35);
  color: #10b981;
  background: rgba(16, 185, 129, 0.08);
}

.agent-step.is-failed {
  border-color: rgba(239, 68, 68, 0.35);
  color: #ef4444;
  background: rgba(239, 68, 68, 0.08);
}

.agent-step.is-cancelled {
  border-color: rgba(156, 163, 175, 0.35);
  color: #9ca3af;
  background: rgba(156, 163, 175, 0.08);
}

.agent-markdown-bubble {
  width: 100%;
  margin: 0;
  padding: 18px 22px;
  border: 1px solid var(--bubble-ai-border, var(--border-subtle));
  border-radius: 14px;
  color: var(--text-primary);
  background: var(--bubble-ai-bg, var(--bg-surface));
  backdrop-filter: blur(14px);
  box-shadow: var(--shadow-sm);
  font-size: 15.5px;
  line-height: 1.75;
  letter-spacing: -0.005em;
  overflow-wrap: break-word;
  white-space: normal;
}

.agent-markdown-bubble h1,
.agent-markdown-bubble h2,
.agent-markdown-bubble h3 {
  color: var(--text-primary);
  font-weight: 650;
  margin-top: 1.2em;
  margin-bottom: 0.6em;
  line-height: 1.35;
}

.agent-markdown-bubble h2::before,
.agent-markdown-bubble h3::before {
  content: '';
  display: inline-block;
  width: 4px;
  height: 16px;
  background: var(--accent);
  border-radius: 2px;
  margin-right: 8px;
  vertical-align: -2px;
}

/* 消息底部快捷操作栏 */
.agent-msg-actions {
  width: 100%;
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  margin-top: 4px;
  padding-right: 0;
  opacity: 0.45;
  transition: opacity var(--motion-fast) ease;
}

.agent-msg-actions.is-user {
  width: auto;
  align-self: flex-end;
  justify-content: flex-end;
}

.agent-message:hover .agent-msg-actions,
.agent-msg-actions:focus-within {
  opacity: 1;
}

.agent-msg-action-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-xs);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: all var(--motion-fast) ease;
}

.agent-msg-action-btn:hover {
  color: var(--accent-text);
  background: var(--accent-bg);
  border-color: var(--accent-border);
  transform: translateY(-1px);
}

.agent-msg-action-btn.copied {
  color: var(--success);
  background: var(--success-bg);
  border-color: var(--success-border);
}

/* Tooltip 气泡提示 */
.agent-msg-action-btn[data-tooltip]::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(3px);
  padding: 4px 8px;
  font-size: 10.5px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--text-primary);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-md);
  backdrop-filter: blur(14px);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity var(--motion-fast) ease, transform var(--motion-fast) ease, visibility var(--motion-fast);
  z-index: 50;
}

.agent-msg-action-btn[data-tooltip]::before {
  content: '';
  position: absolute;
  bottom: calc(100% + 2px);
  left: 50%;
  transform: translateX(-50%) translateY(3px);
  border-width: 4px 4px 0 4px;
  border-style: solid;
  border-color: var(--border) transparent transparent transparent;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity var(--motion-fast) ease, transform var(--motion-fast) ease, visibility var(--motion-fast);
  z-index: 51;
}

.agent-msg-action-btn[data-tooltip]:hover::after,
.agent-msg-action-btn[data-tooltip]:hover::before {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}

.agent-msg-action-btn.copied[data-tooltip]::after {
  color: var(--success);
  border-color: var(--success-border);
}

/* 运行中骨架脉冲卡片 */
.agent-live-bubble {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--accent-border);
  background: var(--accent-bg);
  color: var(--accent-text);
  font-size: 13px;
}

.agent-live-bubble p {
  margin: 0;
}

.agent-pulse-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px var(--accent);
  animation: agent-pulse 1.4s ease-in-out infinite;
}

/* 失败/取消卡片 */
.agent-run-message {
  max-width: 920px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 0 auto 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  background: var(--bg-surface);
}

.agent-run-message.is-error {
  border-color: var(--danger-border);
  color: var(--danger);
  background: var(--danger-bg);
}

.agent-run-message.is-cancelled {
  border-color: var(--warning-border);
  color: var(--warning);
  background: var(--warning-bg);
}

.agent-run-message strong,
.agent-run-message p {
  margin: 0;
}

.agent-run-message p {
  margin-top: 3px;
  color: var(--text-secondary);
  font-size: 13px;
}

.agent-run-message > div {
  min-width: 0;
  flex: 1;
}

.agent-run-message > button {
  min-height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid currentColor;
  border-radius: var(--radius-xs);
  padding: 3px 8px;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  transition: all var(--motion-fast) ease;
}

.agent-run-message > button:hover {
  background: rgba(255, 255, 255, 0.1);
}

/* 报错归因摘要条与 Trace 一键复制 */
.agent-error-attribution {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--text-secondary);
}

.agent-error-attribution.is-history-panel {
  margin-top: 0;
  padding: 9px 14px;
  border-top: 1px solid var(--danger-border);
  background: var(--danger-bg);
}

.attribution-location {
  font-weight: 500;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.attribution-cause-code {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--danger-border);
  background: var(--bg-surface);
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.attribution-trace-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 7px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 10.5px;
  cursor: pointer;
  transition: all var(--motion-fast) ease;
}

.attribution-trace-btn:hover {
  border-color: var(--accent);
  color: var(--text-primary);
}

.attribution-trace-btn.copied {
  border-color: var(--accent);
  color: var(--accent);
}

/* ─── 任务输入框 (Composer) ────────────────────── */
.agent-composer {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding: 14px max(24px, calc((100% - 920px) / 2)) 16px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-topbar);
  backdrop-filter: blur(16px);
}

.agent-composer-input {
  position: relative;
  min-width: 0;
  flex: 1;
}

.agent-composer textarea {
  width: 100%;
  min-height: 68px;
  max-height: 180px;
  display: block;
  resize: vertical;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 10px 14px 22px;
  color: var(--text-primary);
  background: var(--bg-input);
  line-height: 1.5;
  font-size: 13.5px;
  outline: none;
  transition: border-color var(--motion-fast) ease, box-shadow var(--motion-fast) ease;
}

.agent-composer textarea:focus {
  border-color: var(--accent-border);
  box-shadow: var(--focus-ring);
}

.agent-char-count {
  position: absolute;
  right: 10px;
  bottom: 6px;
  color: var(--text-faint);
  font-size: 10px;
  font-family: var(--font-mono);
  pointer-events: none;
}

/* ─── 圆形流光运行 / 停止按钮 ─────────────────────── */
.agent-action-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  transition: all var(--motion-fast) ease;
}

.agent-action-btn.send-btn {
  background: var(--bg-surface-2);
  color: var(--text-muted);
}

.agent-action-btn.send-btn.ready {
  border: none;
  background: linear-gradient(135deg, var(--accent-deep, #7c3aed), var(--accent-deeper, #6d28d9));
  color: #ffffff;
  box-shadow: 0 0 16px var(--accent-glow, rgba(124, 58, 237, 0.35));
}

.agent-action-btn.send-btn.ready:hover {
  transform: scale(1.08);
  box-shadow: 0 0 24px var(--accent-glow, rgba(124, 58, 237, 0.5));
}

.agent-action-btn.send-btn:disabled:not(.ready) {
  cursor: not-allowed;
  opacity: 0.45;
}

.agent-action-btn.stop-btn {
  border: 1px solid rgba(248, 113, 113, 0.4);
  background: rgba(239, 68, 68, 0.12);
  color: var(--danger, #ef4444);
  animation: stop-btn-in 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.agent-action-btn.stop-btn:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.22);
  border-color: rgba(248, 113, 113, 0.7);
  box-shadow: 0 0 14px rgba(239, 68, 68, 0.35);
  transform: scale(1.06);
}

.agent-action-btn.stop-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

@keyframes stop-btn-in {
  from { opacity: 0; transform: scale(0.8); }
  to   { opacity: 1; transform: scale(1); }
}

/* ─── 右侧执行过程时间轴 (Activity Panel) ──────── */
.agent-activity {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  border-left: 1px solid var(--border-subtle);
  background: var(--bg-surface);
}

.agent-activity-header {
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.agent-activity-header strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.agent-activity-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.agent-step {
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-pill);
  padding: 3px 7px;
  color: var(--accent-text);
  background: var(--accent-bg);
  font-family: var(--font-mono);
  font-size: 10px;
  white-space: nowrap;
}

.agent-activity-toggle {
  width: 28px;
  height: 28px;
  display: none;
  place-items: center;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  color: var(--text-muted);
  background: var(--bg-surface-2);
  cursor: pointer;
}

.agent-activity-toggle svg {
  transition: transform var(--motion-fast) ease;
}

.agent-activity-toggle svg.rotated {
  transform: rotate(180deg);
}

.agent-activity-list {
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
}

.agent-activity-empty {
  height: 100%;
  min-height: 140px;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 6px;
  color: var(--text-faint);
  font-size: 11.5px;
}

.agent-event {
  position: relative;
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 9px;
  padding: 3px 0 16px;
}

.agent-event:not(:last-child)::before {
  position: absolute;
  top: 13px;
  bottom: -2px;
  left: 5px;
  width: 1px;
  background: var(--border-subtle);
  content: '';
}

.agent-event-dot {
  position: relative;
  z-index: 1;
  width: 11px;
  height: 11px;
  margin-top: 3px;
  border: 2px solid var(--bg-surface);
  border-radius: 50%;
  background: var(--text-faint);
  box-shadow: 0 0 0 1px var(--border);
  transition: all var(--motion-fast) ease;
}

.agent-event.is-active .agent-event-dot {
  background: var(--accent);
  box-shadow: 0 0 0 1px var(--accent-border);
  animation: agent-dot-glow 1.5s infinite;
}

@keyframes agent-dot-glow {
  0%, 100% { box-shadow: 0 0 0 1px var(--accent-border); }
  50% { box-shadow: 0 0 0 4px var(--accent-bg); }
}

.agent-event.is-success .agent-event-dot {
  background: var(--success);
  box-shadow: 0 0 0 1px var(--success-border);
}

.agent-event.is-error .agent-event-dot {
  background: var(--danger);
  box-shadow: 0 0 0 1px var(--danger-border);
}

/* 语义彩色节点 */
.agent-event.event-kind-web_search .agent-event-dot {
  background: var(--data-accent);
  box-shadow: 0 0 0 1px var(--data-accent-border);
}

.agent-event.event-kind-calculator .agent-event-dot {
  background: var(--warning);
  box-shadow: 0 0 0 1px var(--warning-border);
}

.agent-event.event-kind-mcp .agent-event-dot {
  background: var(--accent);
  box-shadow: 0 0 0 1px var(--accent-border);
}

.agent-event-body {
  min-width: 0;
}

.agent-event-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.agent-event-title strong {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-event-title time {
  flex: 0 0 auto;
  color: var(--text-faint);
  font-family: var(--font-mono);
  font-size: 9.5px;
}

.agent-event-body p {
  margin: 2px 0 0;
  overflow-wrap: anywhere;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.45;
}

.agent-tool-result {
  min-width: 0;
  margin-top: 6px;
}

/* 精致搜索结果卡片 */
.agent-search-results {
  display: grid;
  gap: 6px;
}

.agent-search-result {
  display: block;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  color: var(--text-secondary);
  background: var(--bg-surface-2);
  text-decoration: none;
  transition: all var(--motion-fast) ease;
}

.agent-search-result:hover {
  border-color: var(--data-accent-border);
  background: var(--data-accent-bg);
  transform: translateY(-1px);
}

.search-result-header {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 2px;
}

.search-result-icon {
  color: var(--data-accent);
  flex-shrink: 0;
}

.search-result-source {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--data-accent);
}

.agent-search-result strong {
  display: block;
  color: var(--text-primary);
  font-size: 11px;
  line-height: 1.35;
}

.agent-search-result p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.agent-mcp-result > strong {
  display: block;
  margin-bottom: 4px;
  color: var(--text-primary);
  font-size: 11px;
}

.agent-mcp-result pre {
  margin: 0;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border-subtle);
  background: var(--bg-input);
  font-family: var(--font-mono);
  font-size: 10px;
  max-height: 140px;
  overflow: auto;
}

/* 原始数据折叠 */
.agent-raw-details {
  margin-top: 4px;
}

.agent-raw-summary {
  cursor: pointer;
  font-size: 10.5px;
  color: var(--accent);
  padding: 2px 0;
  user-select: none;
  font-weight: 500;
}

.agent-raw-summary:hover {
  text-decoration: underline;
}

.agent-raw-details pre {
  max-height: 180px;
  margin: 4px 0 0;
  overflow: auto;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  padding: 6px 8px;
  color: var(--text-secondary);
  background: var(--bg-input);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* 底部指标卡片条 (2x2 Grid) */
.agent-run-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 10px 14px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-2);
}

.agent-meta-card {
  display: flex;
  flex-direction: column;
  padding: 5px 7px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  text-align: left;
  min-width: 0;
}

.agent-meta-card.is-copyable {
  cursor: pointer;
  transition: border-color var(--motion-fast) ease, background var(--motion-fast) ease;
}

.agent-meta-card.is-copyable:hover,
.agent-meta-card.is-copyable.copied {
  border-color: var(--accent);
}

.meta-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 2px;
}

.meta-label-row .meta-label {
  margin-bottom: 0;
}

.meta-copy-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.agent-meta-card.is-copyable:hover .meta-copy-icon,
.agent-meta-card.is-copyable.copied .meta-copy-icon {
  color: var(--accent);
}

.meta-label {
  font-size: 9px;
  color: var(--text-muted);
  text-transform: uppercase;
  margin-bottom: 2px;
}

.meta-val {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 550;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spinning {
  animation: agent-spin 1s linear infinite;
}

@keyframes agent-spin {
  to { transform: rotate(360deg); }
}

/* ─── 响应式断点 ───────────────────────────────── */
@media (max-width: 1360px) and (min-width: 1025px) {
  .agent-main {
    grid-template-columns: 216px minmax(0, 1fr) 340px;
  }
  .agent-main.is-history-collapsed {
    grid-template-columns: 0px minmax(0, 1fr) 340px;
  }
  .agent-main.is-activity-collapsed {
    grid-template-columns: 216px minmax(0, 1fr) 0px;
  }
}

@media (max-width: 1024px) {
  .agent-toolbar {
    flex-wrap: wrap;
    min-height: auto;
    gap: 8px;
  }

  .agent-main,
  .agent-main.is-history-collapsed,
  .agent-main.is-activity-collapsed,
  .agent-main.is-history-collapsed.is-activity-collapsed {
    grid-template-columns: minmax(0, 1fr) !important;
    position: relative;
  }

  /* 移动端/平板端侧滑抽屉：左侧历史面板 */
  .agent-history {
    position: fixed !important;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 90;
    width: min(310px, 86vw);
    background: var(--bg-surface);
    backdrop-filter: blur(20px);
    box-shadow: 12px 0 36px rgba(0, 0, 0, 0.35);
    transform: translateX(0);
    transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    display: grid !important;
  }

  .agent-main.is-history-collapsed .agent-history {
    display: grid !important;
    transform: translateX(-105%);
    pointer-events: none;
    box-shadow: none;
  }

  /* 移动端/平板端侧滑抽屉：右侧执行过程面板 */
  .agent-activity {
    position: fixed !important;
    top: 0;
    bottom: 0;
    right: 0;
    z-index: 90;
    width: min(420px, 92vw);
    background: var(--bg-surface);
    backdrop-filter: blur(20px);
    border-left: 1px solid var(--border-subtle);
    box-shadow: -12px 0 36px rgba(0, 0, 0, 0.35);
    transform: translateX(0);
    transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    display: grid !important;
  }

  .agent-main.is-activity-collapsed .agent-activity {
    display: grid !important;
    transform: translateX(105%);
    pointer-events: none;
    box-shadow: none;
  }

  /* 移动端遮罩层 */
  .agent-drawer-backdrop {
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-overlay, 80) - 1);
    background: var(--bg-overlay);
    backdrop-filter: blur(4px);
  }

  .drawer-fade-enter-active,
  .drawer-fade-leave-active {
    transition: opacity 0.2s ease;
  }

  .drawer-fade-enter-from,
  .drawer-fade-leave-to {
    opacity: 0;
  }

  .agent-activity-toggle {
    display: none !important;
  }
}

@media (max-width: 768px) {
  .agent-toolbar {
    padding: 8px 12px;
    gap: 8px;
  }

  .agent-controls {
    width: 100%;
    justify-content: flex-start;
    gap: 6px;
  }

  .agent-model-field,
  .agent-key-field {
    flex: 1 1 auto;
  }

  .agent-select-wrapper select {
    max-width: 100%;
    width: 100%;
    font-size: 11px;
    height: 30px;
  }

  .agent-key-input {
    width: 100%;
    max-width: 100%;
    height: 30px;
  }

  .agent-key-input:focus-within {
    width: 100%;
  }

  .agent-message-feed {
    padding: 14px 12px;
  }

  .agent-message {
    gap: 8px;
    margin-bottom: 16px;
  }

  .agent-message-content {
    max-width: calc(100% - 38px);
  }

  .agent-user-bubble {
    font-size: 14px;
    padding: 10px 14px;
  }

  .agent-markdown-bubble {
    font-size: 14.5px;
    padding: 14px 16px;
  }

  .agent-composer {
    padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
  }

  .agent-composer textarea {
    min-height: 56px;
    font-size: 13px;
  }

  .agent-empty-suggestions {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 767px) {
  .agent-history,
  .agent-activity,
  .agent-drawer-backdrop {
    bottom: calc(62px + env(safe-area-inset-bottom));
  }

  .agent-history,
  .agent-activity {
    z-index: var(--z-overlay, 80);
  }
}

@media (max-width: 480px) {
  .agent-title-row h1 {
    font-size: 14px;
  }

  .agent-status {
    padding: 2px 7px;
    font-size: 10px;
  }

  .field-label {
    display: none;
  }

  .agent-msg-action-btn[data-tooltip]::after,
  .agent-msg-action-btn[data-tooltip]::before {
    display: none !important;
  }
}

.agent-profile-warning-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  margin-bottom: 8px;
  border-radius: 8px;
  background: rgba(234, 179, 8, 0.12);
  border: 1px solid rgba(234, 179, 8, 0.35);
  color: #eab308;
  font-size: 12.5px;
  line-height: 1.4;
}

/* ─── Excel 工作簿绑定面板 ───────────────────────────── */
.agent-workbook-dock {
  margin-bottom: 8px;
  border-radius: 8px;
  border: 1px dashed var(--border-color, rgba(255, 255, 255, 0.15));
  background: var(--bg-surface-2, rgba(255, 255, 255, 0.03));
  transition: all 0.2s ease;
  overflow: hidden;
}

.agent-workbook-dock.is-drag-over {
  border-color: var(--accent, #10b981) !important;
  background: rgba(16, 185, 129, 0.1) !important;
  box-shadow: 0 0 12px rgba(16, 185, 129, 0.25);
}

.agent-workbook-dock.has-workbook {
  border: none;
  background: transparent;
  margin-bottom: 8px;
  overflow: visible;
}

.agent-workbook-capsule {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12px;
  transition: all 0.15s ease;
}

.agent-workbook-capsule.is-active {
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid rgba(16, 185, 129, 0.3);
  color: var(--text-primary);
}

.agent-workbook-capsule.is-inactive {
  background: rgba(148, 163, 184, 0.1);
  border: 1px solid rgba(148, 163, 184, 0.25);
  color: var(--text-muted);
}

.agent-source-workbooks {
  display: grid;
  gap: 5px;
  margin-top: 5px;
}

.agent-source-workbook,
.source-workbook-info,
.source-workbook-actions {
  display: flex;
  align-items: center;
  min-width: 0;
}

.agent-source-workbook {
  justify-content: space-between;
  gap: 8px;
  min-height: 34px;
  padding: 4px 8px;
  border: 1px solid var(--border-color, rgba(255, 255, 255, 0.12));
  border-radius: 6px;
  background: var(--bg-surface-2, rgba(255, 255, 255, 0.03));
  color: var(--text-secondary);
  font-size: 11px;
}

.source-workbook-info {
  gap: 7px;
  overflow: hidden;
}

.source-workbook-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-workbook-role {
  flex: none;
  color: var(--text-muted);
  white-space: nowrap;
}

.source-workbook-actions {
  flex: none;
  gap: 4px;
}

.source-workbook-add {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 6px;
  min-height: 30px;
  padding: 0 8px;
  border: 1px solid var(--border-color, rgba(255, 255, 255, 0.12));
  border-radius: 6px;
  color: var(--text-secondary);
  background: transparent;
  font-size: 11px;
  cursor: pointer;
}

.source-workbook-add:hover:not(:disabled) {
  border-color: var(--accent, #10b981);
  color: var(--text-primary);
}

.source-workbook-add:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.source-workbook-add span {
  color: var(--text-muted);
}

.capsule-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  font-size: 11px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--text-secondary, #cbd5e1);
  cursor: pointer;
  transition: all 0.15s ease;
}

.capsule-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  color: var(--text-primary);
}

.capsule-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.capsule-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s ease;
}

.capsule-remove-btn:hover:not(:disabled) {
  background: rgba(244, 63, 94, 0.15);
  color: #f43f5e;
}

.capsule-remove-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.workbook-hidden-file-input {
  display: none !important;
}

.workbook-upload-dropzone {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  cursor: pointer;
  user-select: none;
  transition: all 0.15s ease;
}

.workbook-upload-dropzone:hover {
  background: rgba(255, 255, 255, 0.05);
}

.upload-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.workbook-upload-dropzone:hover .upload-icon {
  color: var(--accent, #10b981);
}

.upload-text-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.upload-primary-text {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
}

.upload-subtext {
  font-size: 10.5px;
  color: var(--text-muted);
}

/* ─── 业务冲突决策卡片 (气泡内) ───────── */
.agent-msg-conflict-card {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-md, 10px);
  background: rgba(245, 158, 11, 0.06);
  border: 1px solid rgba(245, 158, 11, 0.35);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

[data-theme="light"] .agent-msg-conflict-card {
  background: #fffbeb;
  border-color: rgba(245, 158, 11, 0.4);
}

.conflict-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.conflict-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: #f59e0b;
}

[data-theme="light"] .conflict-card-title {
  color: #b45309;
}

.conflict-card-icon {
  color: #f59e0b;
  flex-shrink: 0;
}

.conflict-card-reopen-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  font-size: 11px;
  font-weight: 500;
  border-radius: 5px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.3);
  color: #f59e0b;
  cursor: pointer;
  transition: all 0.15s ease;
}

[data-theme="light"] .conflict-card-reopen-btn {
  background: #fef3c7;
  color: #92400e;
  border-color: #fcd34d;
}

.conflict-card-reopen-btn:hover {
  background: rgba(245, 158, 11, 0.22);
}

.conflict-card-options-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 8px;
}

.conflict-grid-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 7px;
  background: var(--bg-surface, #1e1b2e);
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.12));
}

[data-theme="light"] .conflict-grid-item {
  background: #ffffff;
  border-color: #e5e7eb;
}

.conflict-grid-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.conflict-grid-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 700;
  background: rgba(245, 158, 11, 0.2);
  color: #f59e0b;
  flex-shrink: 0;
}

.conflict-grid-text-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.conflict-grid-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-color, #e5e7eb);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-theme="light"] .conflict-grid-label {
  color: #1f2937;
}

.conflict-grid-prompt {
  font-size: 11px;
  color: var(--text-muted, #9ca3af);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.conflict-grid-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.conflict-item-btn-run {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 600;
  border-radius: 5px;
  background: #10b981;
  color: #ffffff;
  border: none;
  cursor: pointer;
  transition: all 0.15s ease;
}

.conflict-item-btn-run:hover:not(:disabled) {
  background: #059669;
  transform: translateY(-1px);
}

.conflict-item-btn-run:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.conflict-item-btn-fill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 6px;
  font-size: 11.5px;
  border-radius: 5px;
  background: transparent;
  color: var(--text-muted, #9ca3af);
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.15));
  cursor: pointer;
  transition: all 0.15s ease;
}

[data-theme="light"] .conflict-item-btn-fill {
  border-color: #d1d5db;
  color: #4b5563;
}

.conflict-item-btn-fill:hover:not(:disabled) {
  border-color: #10b981;
  color: #10b981;
}

/* ─── 业务冲突决策模态弹窗 (弹提示) ───────── */
.conflict-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(4px);
  padding: 16px;
  animation: fadeInModal 0.2s ease-out;
}

@keyframes fadeInModal {
  from { opacity: 0; }
  to { opacity: 1; }
}

.conflict-modal-card {
  width: 100%;
  max-width: 600px;
  border-radius: 14px;
  background: var(--bg-surface, #1e1b2e);
  border: 1px solid rgba(245, 158, 11, 0.35);
  box-shadow: 0 20px 45px rgba(0, 0, 0, 0.5), 0 0 25px rgba(245, 158, 11, 0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: scaleUpModal 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes scaleUpModal {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}

[data-theme="light"] .conflict-modal-card {
  background: #ffffff;
  border-color: rgba(245, 158, 11, 0.45);
  box-shadow: 0 20px 45px rgba(0, 0, 0, 0.15), 0 0 25px rgba(245, 158, 11, 0.1);
}

.conflict-modal-header {
  padding: 16px 20px 14px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
}

[data-theme="light"] .conflict-modal-header {
  border-color: #f3f4f6;
}

.conflict-modal-header-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.conflict-modal-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: #f59e0b;
  background: rgba(245, 158, 11, 0.12);
  padding: 2px 8px;
  border-radius: 12px;
  align-self: flex-start;
}

[data-theme="light"] .conflict-modal-badge {
  color: #b45309;
  background: #fef3c7;
}

.conflict-modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-color, #f3f4f6);
}

[data-theme="light"] .conflict-modal-title {
  color: #111827;
}

.conflict-modal-close {
  background: transparent;
  border: none;
  color: var(--text-muted, #9ca3af);
  cursor: pointer;
  padding: 4px;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.conflict-modal-close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: var(--text-color, #ffffff);
}

[data-theme="light"] .conflict-modal-close:hover {
  background: #f3f4f6;
  color: #111827;
}

.conflict-modal-body {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 70vh;
  overflow-y: auto;
}

.conflict-modal-reason-box {
  padding: 12px 14px;
  border-radius: 8px;
  background: rgba(245, 158, 11, 0.07);
  border: 1px solid rgba(245, 158, 11, 0.25);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-theme="light"] .conflict-modal-reason-box {
  background: #fffbeb;
  border-color: #fde68a;
}

.reason-box-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #f59e0b;
}

[data-theme="light"] .reason-box-title {
  color: #b45309;
}

.reason-box-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-color, #e5e7eb);
}

[data-theme="light"] .reason-box-desc {
  color: #374151;
}

.conflict-modal-prompt {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-color, #e5e7eb);
}

[data-theme="light"] .conflict-modal-prompt {
  color: #1f2937;
}

.conflict-modal-options-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.conflict-modal-option-card {
  padding: 12px 14px;
  border-radius: 9px;
  background: var(--bg-surface-2, rgba(255, 255, 255, 0.04));
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.1));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: all 0.15s ease;
}

[data-theme="light"] .conflict-modal-option-card {
  background: #f9fafb;
  border-color: #e5e7eb;
}

.conflict-modal-option-card:hover {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.04);
}

.option-card-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.option-card-index {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgba(16, 185, 129, 0.15);
  color: #10b981;
  font-weight: 700;
  font-size: 12px;
  flex-shrink: 0;
}

.option-card-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.option-card-label {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-color, #f3f4f6);
}

[data-theme="light"] .option-card-label {
  color: #111827;
}

.option-card-prompt {
  font-size: 11.5px;
  color: var(--text-muted, #9ca3af);
  line-height: 1.4;
}

.option-card-buttons {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.btn-option-execute {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 600;
  background: #10b981;
  color: #ffffff;
  border: none;
  cursor: pointer;
  transition: all 0.15s ease;
  box-shadow: 0 2px 6px rgba(16, 185, 129, 0.3);
}

.btn-option-execute:hover:not(:disabled) {
  background: #059669;
  transform: translateY(-1px);
  box-shadow: 0 4px 10px rgba(16, 185, 129, 0.4);
}

.btn-option-execute:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-option-fill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12px;
  background: transparent;
  color: var(--text-muted, #9ca3af);
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.15));
  cursor: pointer;
  transition: all 0.15s ease;
}

[data-theme="light"] .btn-option-fill {
  border-color: #d1d5db;
  color: #4b5563;
}

.btn-option-fill:hover:not(:disabled) {
  border-color: #10b981;
  color: #10b981;
}

.conflict-modal-footer {
  padding: 12px 20px 16px;
  border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

[data-theme="light"] .conflict-modal-footer {
  border-color: #f3f4f6;
}

.modal-footer-tip {
  font-size: 11.5px;
  color: var(--text-muted, #9ca3af);
}

.btn-modal-dismiss {
  padding: 6px 14px;
  border-radius: 6px;
  font-size: 12.5px;
  background: transparent;
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.16));
  color: var(--text-muted, #9ca3af);
  cursor: pointer;
  transition: all 0.15s ease;
}

[data-theme="light"] .btn-modal-dismiss {
  border-color: #d1d5db;
  color: #4b5563;
}

.btn-modal-dismiss:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-color, #ffffff);
}

[data-theme="light"] .btn-modal-dismiss:hover {
  background: #f3f4f6;
  color: #111827;
}

/* ─── Excel 成果产物卡片 (消息气泡下方持久化渲染) ───────── */
.agent-workbook-artifact-card {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.12));
  background: var(--bg-surface, #111019);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  transition: all var(--motion-fast, 150ms) ease;
  user-select: none;
}

[data-theme="light"] .agent-workbook-artifact-card {
  background: #ffffff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}

.agent-workbook-artifact-card.is-committed,
.agent-workbook-artifact-card.is-exported_unmodified {
  border-color: rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.06);
}

[data-theme="light"] .agent-workbook-artifact-card.is-committed,
[data-theme="light"] .agent-workbook-artifact-card.is-exported_unmodified {
  border-color: rgba(16, 185, 129, 0.3);
  background: #f0fdf4;
}

.agent-workbook-artifact-card.is-dry_run_discarded {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.06);
}

[data-theme="light"] .agent-workbook-artifact-card.is-dry_run_discarded {
  border-color: rgba(245, 158, 11, 0.3);
  background: #fffbeb;
}

.agent-workbook-artifact-card.is-error {
  border-color: rgba(244, 63, 94, 0.35);
  background: rgba(244, 63, 94, 0.06);
}

[data-theme="light"] .agent-workbook-artifact-card.is-error {
  border-color: rgba(244, 63, 94, 0.3);
  background: #fff1f2;
}

.artifact-card-main {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.artifact-icon-wrapper {
  width: 38px;
  height: 38px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: all var(--motion-fast, 150ms) ease;
}

.artifact-icon-wrapper.is-committed,
.artifact-icon-wrapper.is-exported_unmodified {
  background: rgba(16, 185, 129, 0.15);
  color: #10b981;
  border: 1px solid rgba(16, 185, 129, 0.25);
}

.artifact-icon-wrapper.is-dry_run_discarded {
  background: rgba(245, 158, 11, 0.15);
  color: #f59e0b;
  border: 1px solid rgba(245, 158, 11, 0.25);
}

.artifact-icon-wrapper.is-error {
  background: rgba(244, 63, 94, 0.15);
  color: #f43f5e;
  border: 1px solid rgba(244, 63, 94, 0.25);
}

.artifact-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.artifact-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.artifact-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artifact-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 550;
  flex-shrink: 0;
}

.artifact-status-pill .pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}

.artifact-status-pill.is-committed,
.artifact-status-pill.is-exported_unmodified {
  background: rgba(16, 185, 129, 0.15);
  color: #10b981;
  border: 1px solid rgba(16, 185, 129, 0.3);
}

.artifact-status-pill.is-committed .pill-dot,
.artifact-status-pill.is-exported_unmodified .pill-dot {
  background: #10b981;
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.5);
}

.artifact-status-pill.is-dry_run_discarded {
  background: rgba(245, 158, 11, 0.15);
  color: #f59e0b;
  border: 1px solid rgba(245, 158, 11, 0.3);
}

.artifact-status-pill.is-dry_run_discarded .pill-dot {
  background: #f59e0b;
}

.artifact-status-pill.is-error {
  background: rgba(244, 63, 94, 0.15);
  color: #f43f5e;
  border: 1px solid rgba(244, 63, 94, 0.3);
}

.artifact-status-pill.is-error .pill-dot {
  background: #f43f5e;
}

.artifact-desc {
  margin: 0;
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.45;
}

.artifact-action-row {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.artifact-download-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 550;
  color: #ffffff;
  background: linear-gradient(135deg, #10b981, #059669);
  border: 1px solid rgba(16, 185, 129, 0.4);
  cursor: pointer;
  transition: all var(--motion-fast, 150ms) ease;
  box-shadow: 0 2px 8px rgba(16, 185, 129, 0.25);
}

.artifact-download-action-btn:hover:not(:disabled) {
  filter: brightness(1.1);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.35);
}

.artifact-download-action-btn:active:not(:disabled) {
  transform: translateY(0);
}

.artifact-download-action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  box-shadow: none;
}

/* ─── Excel 工作簿绑定胶囊内部结构 ───────────────────────── */
.capsule-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.capsule-icon {
  flex-shrink: 0;
}

.capsule-icon.text-emerald {
  color: #10b981;
}

.capsule-icon.text-muted {
  color: var(--text-muted);
}

.capsule-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.capsule-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(16, 185, 129, 0.2);
  color: #10b981;
  flex-shrink: 0;
}

.capsule-dataset-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  border-radius: 10px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(59, 130, 246, 0.15);
  color: #2563eb;
  border: 1px solid rgba(59, 130, 246, 0.3);
  flex-shrink: 0;
  line-height: 1.4;
}

[data-theme='dark'] .capsule-dataset-pill {
  background: rgba(59, 130, 246, 0.25);
  color: #60a5fa;
  border-color: rgba(96, 165, 250, 0.4);
}

.dataset-pulse-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background-color: #2563eb;
  box-shadow: 0 0 6px #2563eb;
  display: inline-block;
}

[data-theme='dark'] .dataset-pulse-dot {
  background-color: #60a5fa;
  box-shadow: 0 0 6px #60a5fa;
}

.capsule-inactive-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  background: rgba(148, 163, 184, 0.15);
  color: var(--text-muted);
  flex-shrink: 0;
}

.capsule-switch-btn {
  font-size: 11px;
  font-weight: 500;
  color: #38bdf8;
  background: transparent;
  border: none;
  cursor: pointer;
  text-decoration: underline;
  padding: 0;
  flex-shrink: 0;
}

.capsule-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.agent-status.is-waiting_approval .agent-status-dot {
  background: var(--warning);
  box-shadow: 0 0 8px var(--warning);
}

.agent-hitl-card {
  max-width: 920px;
  margin: 0 auto 20px;
  border: 1px solid var(--warning-border);
  border-radius: var(--radius-md);
  padding: 16px 18px;
  background: var(--bg-surface);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
}

.hitl-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.hitl-card-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.hitl-risk-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: var(--radius-pill);
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 600;
}

.hitl-risk-badge.is-high {
  background: var(--danger-bg);
  color: var(--danger);
  border: 1px solid var(--danger-border);
}

.hitl-risk-badge.is-medium {
  background: var(--warning-bg);
  color: var(--warning);
  border: 1px solid var(--warning-border);
}

.hitl-tool-name {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--text-primary);
}

.hitl-step-tag,
.hitl-expires-tag {
  font-size: 11px;
  color: var(--text-muted);
}

.hitl-reason {
  margin: 10px 0 12px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-secondary);
}

.hitl-args-section {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-canvas);
  padding: 10px 12px;
}

.hitl-args-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.hitl-mode-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--accent-text);
  font-size: 11.5px;
  cursor: pointer;
  padding: 0;
}

.hitl-args-preview,
.hitl-args-editor {
  width: 100%;
  margin: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-primary);
}

.hitl-args-preview {
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow: auto;
}

.hitl-args-editor {
  resize: vertical;
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  padding: 8px;
  background: var(--bg-surface);
  outline: none;
}

.hitl-reject-box {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hitl-reject-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.hitl-reject-input {
  width: 100%;
  height: 34px;
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  padding: 0 10px;
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-size: 12.5px;
}

.hitl-error-text {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--danger);
}

.hitl-card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.hitl-btn {
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: var(--radius-xs);
  padding: 0 12px;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all var(--motion-fast) ease;
}

.hitl-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.hitl-btn.is-primary {
  background: var(--accent);
  color: #fff;
}

.hitl-btn.is-secondary {
  background: var(--bg-surface-2);
  border-color: var(--border);
  color: var(--text-primary);
}

.hitl-btn.is-danger {
  background: var(--danger);
  color: #fff;
}

.hitl-btn.is-danger-outline {
  background: transparent;
  border-color: var(--danger-border);
  color: var(--danger);
}

.hitl-btn.is-ghost {
  background: transparent;
  border-color: var(--border-subtle);
  color: var(--text-secondary);
}
</style>
