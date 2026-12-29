// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { get } from '@/api/http'
import { useAiStore } from '@/stores/ai'
import { STORAGE_KEY } from '@/utils/chatSession'

/**
 * 这里的用例只关心 store 的状态流转，不关心服务端是否在线。
 *
 * `send()` 会先探测 GET /api/chat/status，而探测在「连不上」时会在 75 秒预算内反复重试
 * （冷启动唤醒策略）。测试里没有后端，如果不 mock，http 请求直接抛网络错误就会被当成
 * 「还在唤醒」一直重试到超时。所以这里让接口立刻返回 500（非瞬时错误 → 探测一轮即判定不可用），
 * store 随之走 Mock 出图，状态断言不受影响。
 */
vi.mock('@/api/http', () => ({
  ApiError: class ApiError extends Error {
    status?: number
    errorCode?: string
  },
  get: vi.fn().mockRejectedValue(Object.assign(new Error('server error'), { status: 500 })),
  post: vi.fn().mockRejectedValue(Object.assign(new Error('server error'), { status: 500 }))
}))

/**
 * 回归：空会话时第一次出图，视图里的 chartConfig 计算属性必须跟着变。
 *
 * 曾经的 bug：ensureActive() 新建会话后返回 createSession() 的原始对象，
 * 往它上面写 chartConfig 不触发响应式 → 预览区永远停在空态（E2E 才抓出来）。
 */
describe('ai store · 出图状态', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('空 store 首次 send 后 chartConfig 可见，且不是降级结果', async () => {
    const store = useAiStore()
    expect(store.chartConfig).toBeNull()

    await store.send('用饼图展示产业结构占比')

    expect(store.chartConfig).not.toBeNull()
    expect(store.chartConfig?.type).toBe('pie')
    expect(store.usedFallback).toBe(false)
    expect(store.error).toBeNull()
    expect(store.messages.length).toBeGreaterThanOrEqual(2)
  })

  it('首轮出图后本地微调能同步到 chartConfig', async () => {
    const store = useAiStore()
    await store.send('用饼图展示产业结构占比')

    store.refine({ kind: 'setTitle', title: '产业结构（2026）' })
    expect(store.chartConfig?.title).toBe('产业结构（2026）')

    const before = store.chartConfig?.data?.length ?? 0
    store.refine({ kind: 'appendPoint' })
    expect(store.chartConfig?.data?.length).toBe(before + 1)
  })

  it('新会话不串味：新建后 chartConfig 为空，切回原会话恢复', async () => {
    const store = useAiStore()
    await store.send('用饼图展示产业结构占比')
    const first = store.activeId
    expect(store.chartConfig).not.toBeNull()

    store.newSession()
    expect(store.activeId).not.toBe(first)
    expect(store.chartConfig).toBeNull()

    store.switchSession(first)
    expect(store.chartConfig?.type).toBe('pie')
  })

  it('会话写入 localStorage（持久化）', async () => {
    const store = useAiStore()
    await store.send('用饼图展示产业结构占比')
    await Promise.resolve()

    const raw = localStorage.getItem(STORAGE_KEY)
    expect(raw).toBeTruthy()
    const saved = JSON.parse(raw as string) as { chartConfig: { type: string } | null }[]
    expect(saved[0].chartConfig?.type).toBe('pie')
  })

  // 回归：演示模式没有 error 对象 → 右侧的「重试」按钮不渲染；
  // 补的 reconnect() 必须真的再探一次 /api/chat/status，探不通才留在演示模式。
  it('reconnect() 重新探测状态接口；探不通就留在演示模式', async () => {
    const store = useAiStore()
    await store.send('用饼图展示产业结构占比')
    expect(store.mockMode).toBe(true)

    const getMock = vi.mocked(get)
    const before = getMock.mock.calls.length
    await store.reconnect()

    expect(getMock.mock.calls.length).toBeGreaterThan(before)
    expect(store.reconnecting).toBe(false)
    expect(store.mockMode).toBe(true)
  })

  // 放在最后：这一次探测成功会把模块级 llmStatus 切成 ready，影响后面的用例
  it('探通了就切回真实模型（mockMode 变 false）', async () => {
    const store = useAiStore()
    await store.send('用饼图展示产业结构占比')
    expect(store.mockMode).toBe(true)

    // 状态接口这次答 200 available:true；/chat 仍是 500，所以不会真打模型
    vi.mocked(get).mockResolvedValueOnce({ available: true } as never)
    await store.reconnect()

    expect(store.mockMode).toBe(false)
    expect(store.reconnecting).toBe(false)
  })
})
