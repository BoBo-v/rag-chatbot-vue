<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import {
  Bot,
  CircleAlert,
  CircleCheck,
  Columns2,
  Database,
  KeyRound,
  LoaderCircle,
  LogIn,
  LogOut,
  MessageSquare,
  Settings2,
  ShieldCheck,
  Presentation,
  TriangleAlert,
} from 'lucide-vue-next'
import StyleChat from './views/StyleChat.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import LoginModal from './components/LoginModal.vue'
import ChangePasswordModal from './components/ChangePasswordModal.vue'
import WebPreviewModal from './components/WebPreviewModal.vue'
import { settings, type ThemeType } from './stores/settings'
import { useAuthStore } from './stores/auth'
import { useConversations } from './stores/conversations'
import { useConfirm } from './composables/useConfirm'
import { useToast } from './composables/useToast'

const CompareChat = defineAsyncComponent(() => import('./views/CompareChat.vue'))
const KnowledgeBase = defineAsyncComponent(() => import('./views/KnowledgeBase.vue'))
const AgentWorkspace = defineAsyncComponent(() => import('./views/AgentWorkspace.vue'))
const ShowcaseView = defineAsyncComponent(() => import('./views/ShowcaseView.vue'))
const DemoWorkspace = defineAsyncComponent(() => import('./demo/components/DemoWorkspace.vue'))

type AppMode = 'chat' | 'agent' | 'compare' | 'knowledge' | 'showcase'

const mode = ref<AppMode>('chat')
const hasVisitedCompare = ref(false)
const isDemoActive = ref(false)
const settingsOpen = ref(false)
const authStore = useAuthStore()
const { isAuthenticated, isChecking, user } = authStore
const { generatingConvIds } = useConversations()
const { confirm } = useConfirm()
const toast = useToast()

const accountMenuOpen = ref(false)
const isLoggingOut = ref(false)
const accountPopoverRef = ref<HTMLElement | null>(null)
const desktopAccountBtnRef = ref<HTMLElement | null>(null)
const mobileAccountBtnRef = ref<HTMLElement | null>(null)

const accountUsername = computed(() => user.value?.username || 'admin')
const accountInitial = computed(() => accountUsername.value.trim().slice(0, 1).toUpperCase() || 'A')

function handleOpenShowcase() {
  mode.value = 'showcase'
  isDemoActive.value = false
  if (window.location.hash !== '#/intro' && window.location.hash !== '#intro') {
    window.location.hash = '#/intro'
  }
}

function handleEnterWorkspace(targetMode: 'chat' | 'agent' | 'compare' | 'knowledge' = 'chat') {
  mode.value = targetMode
  isDemoActive.value = false
  if (window.location.hash === '#/intro' || window.location.hash === '#intro' || window.location.hash === '#/showcase') {
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
}

function syncRouteFromHash() {
  const hash = (window.location.hash || '').toLowerCase()
  const search = new URLSearchParams(window.location.search)
  if (hash === '#/intro' || hash === '#intro' || hash === '#/showcase' || search.get('view') === 'intro') {
    mode.value = 'showcase'
    isDemoActive.value = false
  } else if (mode.value === 'showcase') {
    mode.value = 'chat'
  }
}

function handleOpenDemo() {
  if (generatingConvIds.value.size > 0) {
    toast.show('当前工单正在生成中，请先等待完成或停止生成，再进入演示沙盒', 'warning')
    return
  }
  authStore.closeLoginModal()
  isDemoActive.value = true
}

function handleExitDemo() {
  isDemoActive.value = false
}

// 演示沙盒模式下拦截登录弹窗打扰，退出后恢复
watch(
  isDemoActive,
  (active) => {
    authStore.setLoginModalSuppressed(active)
  },
  { immediate: true }
)

// ── 开发与调试辅助 ────────────────────────────────────
if (typeof window !== 'undefined') {
  ;(window as any).__demo = {
    ...((window as any).__demo || {}),
    openSandbox: () => handleOpenDemo(),
    exitSandbox: () => handleExitDemo(),
  }
}

function handleSwitchMode(targetMode: string) {
  if (['chat', 'agent', 'compare', 'knowledge', 'showcase'].includes(targetMode)) {
    mode.value = targetMode as AppMode
    isDemoActive.value = false
  }
}
interface ModeItem {
  value: AppMode
  label: string
  subLabel?: string
  mobileLabel?: string
  tooltip?: string
  icon: Component
}

const modes: ModeItem[] = [
  { value: 'chat', label: '工单决策', mobileLabel: '工单', tooltip: '工单辅助决策', icon: MessageSquare },
  { value: 'agent', label: '排障 Agent', mobileLabel: 'Agent', tooltip: '排障 Agent', icon: Bot },
  { value: 'compare', label: '模型对比', mobileLabel: '对比', tooltip: '多模型对比', icon: Columns2 },
  { value: 'knowledge', label: '知识库', subLabel: '& 评测', mobileLabel: '知识库', tooltip: '技术知识库与评测', icon: Database },
]

let mediaQuery: MediaQueryList | null = null

function applyTheme(theme: ThemeType) {
  const resolved = theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme
  document.documentElement.setAttribute('data-theme', resolved)
  document.documentElement.setAttribute('data-theme-preference', theme)
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', resolved === 'dark' ? '#09080f' : '#f7f5fb')
}

function handleThemeMediaChange() {
  if (settings.theme === 'system') applyTheme('system')
}

function handleGlobalPointerDown(event: PointerEvent) {
  if (!accountMenuOpen.value) return
  const target = event.target as Node | null
  if (!target) return
  if (
    accountPopoverRef.value?.contains(target)
    || desktopAccountBtnRef.value?.contains(target)
    || mobileAccountBtnRef.value?.contains(target)
  ) {
    return
  }
  accountMenuOpen.value = false
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (accountMenuOpen.value && event.key === 'Escape') {
    accountMenuOpen.value = false
  }
}

onMounted(() => {
  authStore.checkAuth()
  applyTheme(settings.theme)
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  mediaQuery.addEventListener('change', handleThemeMediaChange)
  syncRouteFromHash()
  window.addEventListener('hashchange', syncRouteFromHash)
  window.addEventListener('pointerdown', handleGlobalPointerDown)
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener('change', handleThemeMediaChange)
  window.removeEventListener('hashchange', syncRouteFromHash)
  window.removeEventListener('pointerdown', handleGlobalPointerDown)
  window.removeEventListener('keydown', handleGlobalKeydown)
})

function handleAccountTriggerClick() {
  if (isChecking.value && !isAuthenticated.value) return
  if (!isAuthenticated.value) {
    accountMenuOpen.value = false
    authStore.openLoginModal()
    return
  }
  accountMenuOpen.value = !accountMenuOpen.value
}

function handleOpenChangePassword() {
  accountMenuOpen.value = false
  authStore.openChangePasswordModal()
}

async function handleLogout() {
  accountMenuOpen.value = false
  if (isLoggingOut.value) return

  const confirmed = await confirm({
    title: '退出管理员登录',
    message: `确定要退出当前账号「${accountUsername.value}」吗？退出后将无法访问受保护的后端知识库与管理员功能。`,
    confirmText: '退出登录',
    cancelText: '保持登录',
    danger: true,
  })
  if (!confirmed) return

  isLoggingOut.value = true
  try {
    const res = await authStore.logout()
    if (res.ok) {
      toast.show('已安全退出登录', 'success')
    } else {
      toast.show(res.error || '退出登录失败，服务端未能成功撤销会话。', 'error')
    }
  } finally {
    isLoggingOut.value = false
  }
}

watch([isAuthenticated, settingsOpen, isDemoActive, mode], ([authed, settingsVisible]) => {
  if (!authed || settingsVisible) {
    accountMenuOpen.value = false
  }
})

watch(
  mode,
  (nextMode) => {
    if (nextMode === 'compare') {
      hasVisitedCompare.value = true
    }
  },
  { immediate: true }
)

watch(() => settings.theme, applyTheme)
</script>

<template>
  <div class="app-shell" :class="{ 'is-showcase': mode === 'showcase' }">
    <aside class="app-rail" aria-label="主导航">
      <div class="brand-mark" title="技术支持工单辅助决策台 (点击查看产品介绍)" style="cursor: pointer;" @click="handleOpenShowcase">
        <img src="/favicon.svg" alt="技术支持工单辅助决策台" />
      </div>

      <nav class="rail-navigation" aria-label="工作区" data-tour="rail-nav">
        <button
          v-for="item in modes"
          :key="item.value"
          type="button"
          class="rail-button"
          :class="{ active: !isDemoActive && mode === item.value }"
          :aria-current="!isDemoActive && mode === item.value ? 'page' : undefined"
          :title="item.tooltip || (item.subLabel ? `${item.label} ${item.subLabel}` : item.label)"
          @click="mode = item.value; isDemoActive = false"
        >
          <component :is="item.icon" :size="20" :stroke-width="1.7" aria-hidden="true" />
          <div class="rail-label-box">
            <span class="rail-label-main">{{ item.label }}</span>
            <span v-if="item.subLabel" class="rail-label-sub">{{ item.subLabel }}</span>
          </div>
        </button>
      </nav>

      <div class="rail-footer">
        <span
          v-if="isDemoActive"
          class="demo-state-pill"
          title="演示沙盒模式（离线仿真）"
          aria-label="演示沙盒模式"
        >
          <span class="demo-state-dot" aria-hidden="true"></span>
          <span>沙盒</span>
        </span>
        <button
          ref="desktopAccountBtnRef"
          type="button"
          class="rail-button account-trigger"
          :class="{
            'is-authenticated': isAuthenticated,
            'is-checking': isChecking && !isAuthenticated,
            'is-guest': !isAuthenticated && !isChecking,
            'is-menu-open': isAuthenticated && accountMenuOpen,
          }"
          :title="
            isAuthenticated
              ? `已登录: ${accountUsername} (点击打开账号菜单)`
              : isChecking
                ? '正在校验登录状态...'
                : '当前未登录，点击登录管理员账号'
          "
          :aria-label="
            isAuthenticated
              ? `已登录账号 ${accountUsername}，打开账号菜单`
              : isChecking
                ? '正在校验登录状态'
                : '未登录，点击登录'
          "
          :aria-expanded="isAuthenticated ? accountMenuOpen : undefined"
          :aria-haspopup="isAuthenticated ? 'menu' : 'dialog'"
          @click="handleAccountTriggerClick"
        >
          <span v-if="isChecking && !isAuthenticated" class="account-icon-box is-checking" aria-hidden="true">
            <LoaderCircle :size="18" class="account-spin" />
          </span>
          <span v-else-if="isAuthenticated" class="account-avatar" aria-hidden="true">
            <span class="account-avatar-letter">{{ accountInitial }}</span>
            <span class="account-status-dot is-online"></span>
          </span>
          <span v-else class="account-icon-box is-guest" aria-hidden="true">
            <LogIn :size="17" :stroke-width="1.9" />
            <span class="account-status-dot is-guest"></span>
          </span>

          <div class="rail-label-box">
            <span class="rail-label-main">
              {{ isChecking && !isAuthenticated ? '校验中' : isAuthenticated ? accountUsername : '未登录' }}
            </span>
            <span
              class="rail-label-sub account-sub-tag"
              :class="{
                'is-online': isAuthenticated,
                'is-guest': !isAuthenticated && !isChecking,
              }"
            >
              {{ isChecking && !isAuthenticated ? '请稍候' : isAuthenticated ? '已登录' : '点击登录' }}
            </span>
          </div>
        </button>
        <button
          type="button"
          class="rail-button"
          aria-label="打开设置"
          title="全局设置"
          @click="settingsOpen = true"
        >
          <Settings2 :size="20" :stroke-width="1.7" aria-hidden="true" />
          <div class="rail-label-box">
            <span class="rail-label-main">设置</span>
          </div>
        </button>
      </div>
    </aside>

    <main class="app-stage">
      <section v-if="isDemoActive" class="mode-page demo-stage" aria-label="工单演示沙盒工作区">
        <DemoWorkspace @exit="handleExitDemo" />
      </section>
      <section v-show="!isDemoActive && mode === 'chat'" class="mode-page" aria-label="工单决策工作区">
        <StyleChat @open-demo="handleOpenDemo" @switch-mode="handleSwitchMode" @open-showcase="handleOpenShowcase" />
      </section>
      <section v-if="!isDemoActive && mode === 'agent'" class="mode-page" aria-label="排障 Agent 工作区">
        <AgentWorkspace />
      </section>
      <section v-if="hasVisitedCompare" v-show="!isDemoActive && mode === 'compare'" class="mode-page" aria-label="模型对比工作区">
        <CompareChat />
      </section>
      <section v-if="!isDemoActive && mode === 'knowledge'" class="mode-page" aria-label="知识库与评测工作区">
        <KnowledgeBase />
      </section>
      <section v-if="!isDemoActive && mode === 'showcase'" class="mode-page showcase-stage" aria-label="产品介绍与展示">
        <ShowcaseView @enter-workspace="handleEnterWorkspace" />
      </section>
    </main>

    <nav class="mobile-navigation" aria-label="移动端主导航" data-tour="mobile-nav">
      <button
        v-for="item in modes"
        :key="item.value"
        type="button"
        :class="{ active: !isDemoActive && mode === item.value }"
        :aria-current="!isDemoActive && mode === item.value ? 'page' : undefined"
        @click="mode = item.value; isDemoActive = false"
      >
        <component :is="item.icon" :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span>{{ item.mobileLabel || item.label }}</span>
      </button>
      <button
        type="button"
        :class="{ active: !isDemoActive && mode === 'showcase' }"
        aria-label="产品介绍"
        @click="handleOpenShowcase"
      >
        <Presentation :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span>介绍</span>
      </button>
      <button
        ref="mobileAccountBtnRef"
        type="button"
        class="mobile-account-btn"
        :class="{
          'is-authenticated': isAuthenticated,
          'is-guest': !isAuthenticated && !isChecking,
          'is-menu-open': isAuthenticated && accountMenuOpen,
        }"
        :aria-label="isAuthenticated ? `已登录 ${accountUsername}，账号菜单` : '未登录，点击登录'"
        :aria-expanded="isAuthenticated ? accountMenuOpen : undefined"
        @click="handleAccountTriggerClick"
      >
        <span class="mobile-account-icon-wrap" aria-hidden="true">
          <LoaderCircle v-if="isChecking && !isAuthenticated" :size="18" class="account-spin" />
          <span v-else-if="isAuthenticated" class="mobile-account-avatar">{{ accountInitial }}</span>
          <LogIn v-else :size="18" :stroke-width="1.8" />
          <span
            v-if="!(isChecking && !isAuthenticated)"
            class="mobile-account-dot"
            :class="isAuthenticated ? 'is-online' : 'is-guest'"
          ></span>
        </span>
        <span>{{ isChecking && !isAuthenticated ? '校验' : isAuthenticated ? accountUsername : '登录' }}</span>
      </button>
      <button
        type="button"
        aria-label="打开设置"
        data-tour="mobile-settings"
        @click="settingsOpen = true"
      >
        <Settings2 :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span>设置</span>
      </button>
    </nav>

    <Transition name="account-popover">
      <div
        v-if="isAuthenticated && accountMenuOpen && mode !== 'showcase'"
        ref="accountPopoverRef"
        class="account-popover"
        role="menu"
        aria-label="账号管理菜单"
      >
        <div class="account-popover-header">
          <span class="account-avatar account-avatar-lg" aria-hidden="true">
            <span class="account-avatar-letter">{{ accountInitial }}</span>
            <span class="account-status-dot is-online"></span>
          </span>
          <div class="account-popover-meta">
            <div class="account-popover-name">{{ accountUsername }}</div>
            <div class="account-popover-badge">
              <ShieldCheck :size="12" aria-hidden="true" />
              <span>管理员已登录</span>
            </div>
          </div>
        </div>
        <div class="account-popover-divider"></div>
        <div class="account-popover-actions">
          <button
            type="button"
            class="account-popover-item"
            role="menuitem"
            @click="handleOpenChangePassword"
          >
            <KeyRound :size="15" aria-hidden="true" />
            <span>修改密码</span>
          </button>
          <button
            type="button"
            class="account-popover-item is-danger"
            role="menuitem"
            :disabled="isLoggingOut"
            @click="handleLogout"
          >
            <LogOut :size="15" aria-hidden="true" />
            <span>{{ isLoggingOut ? '正在退出...' : '退出登录' }}</span>
          </button>
        </div>
      </div>
    </Transition>

    <SettingsPanel v-if="settingsOpen" @close="settingsOpen = false" />
    <ConfirmDialog />
    <LoginModal />
    <ChangePasswordModal />
    <WebPreviewModal />

    <!-- 全局 Toast 容器：确保沙盒、工单、知识库等所有视图反馈均统一呈现 -->
    <transition-group name="toast-slide" tag="div" class="toast-container">
      <div
        v-for="t in toast.toasts.value"
        :key="t.id"
        class="toast-item"
        :class="t.type"
        :role="t.type === 'error' ? 'alert' : 'status'"
        aria-live="polite"
        @click="toast.dismiss(t.id)"
      >
        <span class="toast-icon" aria-hidden="true">
          <CircleAlert v-if="t.type === 'error'" :size="16" />
          <TriangleAlert v-else-if="t.type === 'warning'" :size="16" />
          <CircleCheck v-else :size="16" />
        </span>
        <span class="toast-msg">{{ t.message }}</span>
      </div>
    </transition-group>
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  width: 100%;
  height: 100dvh;
  min-height: 0;
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr);
  overflow: hidden;
  color: var(--text-primary);
  background: var(--bg-canvas);
}

.app-rail {
  position: relative;
  z-index: var(--z-navigation);
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border-right: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  box-shadow: 8px 0 28px rgba(0, 0, 0, 0.08);
}

.brand-mark {
  width: 42px;
  height: 42px;
  margin: 18px auto 22px;
  display: grid;
  place-items: center;
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-md);
  background: var(--accent-bg);
  box-shadow: var(--shadow-accent);
}

.brand-mark img {
  width: 32px;
  height: 32px;
  display: block;
  object-fit: contain;
}

.rail-navigation,
.rail-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 6px;
}

.rail-footer {
  margin-top: auto;
  padding-bottom: 14px;
}

.rail-button {
  position: relative;
  width: 100%;
  min-height: 60px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 8px 4px 6px;
  gap: 4px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  color: var(--text-muted);
  background: transparent;
  cursor: pointer;
  transition:
    color var(--motion-fast) ease,
    border-color var(--motion-fast) ease,
    background var(--motion-fast) ease,
    box-shadow var(--motion-fast) ease;
}

.rail-label-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.5px;
  width: 100%;
  min-width: 0;
}

.rail-label-main {
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  letter-spacing: 0.2px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rail-label-sub {
  font-size: 9px;
  font-weight: 500;
  line-height: 1.1;
  white-space: nowrap;
  letter-spacing: 0.2px;
  padding: 0.5px 4px;
  border-radius: 4px;
  background: var(--accent-bg);
  color: var(--text-muted);
  transition:
    color var(--motion-fast) ease,
    background var(--motion-fast) ease;
}

.rail-button:hover {
  color: var(--text-primary);
  background: var(--bg-surface-2);
}

.rail-button:hover .rail-label-sub {
  color: var(--text-primary);
  background: var(--accent-soft);
}

.rail-button.active {
  border-color: var(--accent-border);
  color: var(--accent-text);
  background: var(--accent-bg);
  box-shadow: 0 2px 10px rgba(99, 102, 241, 0.10), inset 2px 0 0 var(--accent);
}

.rail-button.active .rail-label-main {
  font-weight: 600;
  color: var(--accent-text);
}

.rail-button.active .rail-label-sub {
  background: var(--accent-soft);
  color: var(--accent-text);
  font-weight: 600;
}

.rail-button:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.demo-state-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin: 0 auto 2px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  border: 1px solid rgba(168, 85, 247, 0.35);
  background: rgba(168, 85, 247, 0.14);
  color: #c084fc;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.2;
}

.demo-state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #a855f7;
  box-shadow: 0 0 8px rgba(168, 85, 247, 0.7);
}

.account-trigger {
  min-height: 64px;
  padding: 7px 4px 6px;
  gap: 5px;
}

.account-trigger.is-authenticated {
  border-color: var(--success-border);
  background: var(--success-bg);
  color: var(--text-primary);
}

.account-trigger.is-authenticated:hover,
.account-trigger.is-authenticated.is-menu-open {
  border-color: var(--success);
  background: color-mix(in srgb, var(--success) 16%, transparent);
  box-shadow: 0 2px 12px color-mix(in srgb, var(--success) 18%, transparent);
}

.account-trigger.is-guest {
  border: 1px dashed var(--warning-border);
  background: var(--warning-bg);
  color: var(--text-secondary);
}

.account-trigger.is-guest:hover {
  border-color: var(--warning);
  color: var(--text-primary);
  background: color-mix(in srgb, var(--warning) 16%, transparent);
}

.account-trigger.is-checking {
  border: 1px dashed var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-muted);
  cursor: wait;
}

.account-avatar,
.account-icon-box {
  position: relative;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.account-avatar {
  border: 1px solid var(--success-border);
  background: color-mix(in srgb, var(--success) 18%, var(--bg-surface));
  color: var(--success);
  font-size: 12px;
  font-weight: 700;
}

.account-avatar-letter {
  line-height: 1;
  transform: translateY(-0.5px);
}

.account-icon-box.is-guest {
  border: 1px dashed var(--warning-border);
  background: color-mix(in srgb, var(--warning) 12%, var(--bg-surface));
  color: var(--warning);
}

.account-icon-box.is-checking {
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-2);
  color: var(--text-muted);
}

.account-status-dot {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 2px solid var(--bg-sidebar);
}

.account-status-dot.is-online {
  background: var(--success);
  box-shadow: 0 0 6px color-mix(in srgb, var(--success) 65%, transparent);
}

.account-status-dot.is-guest {
  background: var(--warning);
}

.account-trigger.is-authenticated .rail-label-main {
  font-weight: 600;
  color: var(--text-primary);
}

.account-trigger.is-guest .rail-label-main {
  font-weight: 600;
  color: var(--text-primary);
}

.account-sub-tag.is-online {
  background: color-mix(in srgb, var(--success) 18%, transparent);
  color: var(--success);
  font-weight: 600;
}

.account-sub-tag.is-guest {
  background: color-mix(in srgb, var(--warning) 18%, transparent);
  color: var(--warning);
  font-weight: 600;
}

.account-trigger:hover .account-sub-tag.is-online {
  background: color-mix(in srgb, var(--success) 24%, transparent);
  color: var(--success);
}

.account-trigger:hover .account-sub-tag.is-guest {
  background: color-mix(in srgb, var(--warning) 24%, transparent);
  color: var(--warning);
}

.account-spin {
  animation: account-spin 1s linear infinite;
}

@keyframes account-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.account-popover {
  position: absolute;
  left: 88px;
  bottom: 82px;
  z-index: var(--z-overlay);
  width: 216px;
  padding: 8px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  box-shadow: var(--shadow-md);
  backdrop-filter: blur(14px);
}

.account-popover-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 6px 8px;
}

.account-avatar-lg {
  width: 34px;
  height: 34px;
  font-size: 14px;
}

.account-popover-meta {
  min-width: 0;
  flex: 1;
}

.account-popover-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-popover-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  font-size: 11px;
  font-weight: 500;
  color: var(--success);
}

.account-popover-divider {
  height: 1px;
  margin: 4px 2px 6px;
  background: var(--border-subtle);
}

.account-popover-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.account-popover-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--motion-fast) ease,
    color var(--motion-fast) ease;
}

.account-popover-item:hover:not(:disabled) {
  background: var(--bg-surface-2);
  color: var(--text-primary);
}

.account-popover-item.is-danger {
  color: var(--danger);
}

.account-popover-item.is-danger:hover:not(:disabled) {
  background: var(--danger-bg);
  color: var(--danger);
}

.account-popover-item:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.account-popover-item:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.account-popover-enter-active,
.account-popover-leave-active {
  transition: opacity var(--motion-fast) ease, transform var(--motion-fast) var(--ease-standard);
}

.account-popover-enter-from,
.account-popover-leave-to {
  opacity: 0;
  transform: translateX(-6px) scale(0.97);
}

.app-shell.is-showcase {
  grid-template-columns: minmax(0, 1fr) !important;
  grid-template-rows: 1fr !important;
}

.app-shell.is-showcase .app-rail,
.app-shell.is-showcase .mobile-navigation {
  display: none !important;
}

.showcase-stage {
  overflow-y: auto !important;
  height: 100vh !important;
  background: var(--bg-canvas) !important;
}

.showcase-rail-btn {
  color: #818cf8 !important;
  margin-top: 4px;
}

.showcase-rail-btn:hover {
  background: rgba(99, 102, 241, 0.12) !important;
  color: #a5b4fc !important;
}

.app-stage,
.mode-page {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.mobile-navigation {
  display: none;
}

@media (max-width: 767px) {
  .app-shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) calc(62px + env(safe-area-inset-bottom));
  }

  .app-rail {
    display: none;
  }

  .mobile-navigation {
    position: relative;
    z-index: var(--z-navigation);
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    padding: 5px 4px calc(5px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border-subtle);
    background: var(--bg-sidebar);
    box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.12);
  }

  .mobile-navigation button {
    min-width: 0;
    min-height: 50px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    border: 0;
    border-radius: var(--radius-sm);
    padding: 4px 2px;
    color: var(--text-muted);
    background: transparent;
  }

  .mobile-navigation button > span:last-child {
    max-width: 100%;
    overflow: hidden;
    font-size: 10px;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mobile-navigation button.active {
    color: var(--accent-text);
    background: var(--accent-bg);
  }

  .mobile-account-btn.is-authenticated {
    color: var(--success);
    background: var(--success-bg);
  }

  .mobile-account-btn.is-guest {
    color: var(--warning);
  }

  .mobile-account-icon-wrap {
    position: relative;
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
  }

  .mobile-account-avatar {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 10px;
    font-weight: 700;
    color: var(--success);
    background: color-mix(in srgb, var(--success) 18%, var(--bg-surface));
    border: 1px solid var(--success-border);
  }

  .mobile-account-dot {
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    border: 1.5px solid var(--bg-sidebar);
  }

  .mobile-account-dot.is-online {
    background: var(--success);
  }

  .mobile-account-dot.is-guest {
    background: var(--warning);
  }

  .account-popover {
    left: auto;
    right: 10px;
    bottom: calc(70px + env(safe-area-inset-bottom));
  }

  .account-popover-enter-from,
  .account-popover-leave-to {
    opacity: 0;
    transform: translateY(6px) scale(0.97);
  }

  .mobile-navigation button:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }
}
</style>
