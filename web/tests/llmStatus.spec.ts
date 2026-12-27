import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 服务端大模型「探测状态机」的单测。
 *
 * 关注的是冷启动那 30–60 秒里界面到底看到了什么：
 *   - 探测中必须是「正在唤醒」，不能是「演示模式」（否则首个访客等于看到假数据）；
 *   - 探测失败（网络错误 / 网关 502）要在总预算内重试，持续探不通才算「不可用」；
 *   - 「不可用」之后允许显式 retry 重新探测（后端醒来后能切回真实模型）。
 *
 * 这里 mock 掉 '@/api/http'，不发任何真实请求。
 */
vi.mock('@/api/http', () => ({
  ApiError: class ApiError extends Error {
    status?: number
    errorCode?: string
  },
  get: vi.fn(),
  post: vi.fn()
}))

type GetMock = { mockResolvedValue: (v: unknown) => void } & Record<string, unknown>

/** 每次都拿一份全新的模块（llmStatus 是模块级 ref，必须重置） */
async function load() {
  vi.resetModules()
  // mock 的调用记录跨用例累积（工厂只跑一次），这里先清空，计数才是本用例自己的
  vi.clearAllMocks()
  const llm = await import('@/api/llm')
  const http = await import('@/api/http')
  return { llm, get: http.get as unknown as GetMock }
}

/** 造一个带 HTTP 状态码的错误，形状与 http.ts 抛出的 ApiError 一致 */
function httpError(status: number, message = `HTTP ${status}`) {
  return Object.assign(new Error(message), { status })
}

/** 探测总预算 75s + 余量：把这个时间走完，状态机一定能落到终态 */
const FULL_BUDGET_MS = 80_000

async function flush(ms = 2000) {
  await vi.advanceTimersByTimeAsync(ms)
}

describe('api/llm.ts 探测状态机', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('探测成功 → ready，useMockLlm() 为 false', async () => {
    const { llm, get } = await load()
    get.mockResolvedValue({ available: true })

    await llm.refreshLlmStatus()

    expect(llm.llmStatus.value).toBe('ready')
    expect(llm.useMockLlm()).toBe(false)
    expect(get).toHaveBeenCalledTimes(1)
    // 冷启动超时要放宽（默认 15s 会把「还在唤醒」误判成「没配 Key」）
    expect(get.mock.calls[0][2]).toEqual({ silent: true, timeout: 70_000 })
  })

  it('探测中 → llmChecking 为 true，且 useMockLlm() 仍为 false（不闪「演示模式」）', async () => {
    const { llm, get } = await load()
    // 永远不 resolve：模拟 Render 实例正在唤醒
    get.mockReturnValue(new Promise(() => {}))

    const pending = llm.refreshLlmStatus()

    expect(llm.llmStatus.value).toBe('checking')
    expect(llm.llmChecking.value).toBe(true)
    expect(llm.useMockLlm()).toBe(false)
    void pending
  })

  it('第一次失败自动重试一次，第二次成功 → ready（共请求 2 次）', async () => {
    const { llm, get } = await load()
    get.mockRejectedValueOnce(new Error('timeout of 70000ms exceeded'))
    get.mockResolvedValueOnce({ available: true })

    const p = llm.refreshLlmStatus()
    await flush()
    await p

    expect(get).toHaveBeenCalledTimes(2)
    expect(llm.llmStatus.value).toBe('ready')
    expect(llm.useMockLlm()).toBe(false)
  })

  it('网关快速返回 502 时仍在「正在唤醒」，不会当场判成 unavailable / 演示模式', async () => {
    const { llm, get } = await load()
    // Render 实例重启期间：反代立刻回 502 HTML 页（不是超时，是秒失败）
    get.mockRejectedValueOnce(httpError(502, 'Request failed with status code 502'))
    get.mockRejectedValueOnce(httpError(503))
    get.mockResolvedValueOnce({ available: true })

    const p = llm.refreshLlmStatus()
    // 还没走完重试：状态必须是 checking，而不是 unavailable
    expect(llm.llmStatus.value).toBe('checking')
    expect(llm.useMockLlm()).toBe(false)

    await flush(2000)
    expect(llm.llmStatus.value).toBe('checking')
    expect(llm.useMockLlm()).toBe(false)

    await flush(4000)
    await p

    expect(get).toHaveBeenCalledTimes(3)
    expect(llm.llmStatus.value).toBe('ready')
    expect(llm.useMockLlm()).toBe(false)
  })

  it('非瞬时错误（500）不浪费时间重试，一次就判 unavailable', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(httpError(500, '服务器开小差了'))

    const p = llm.refreshLlmStatus()
    await flush(2000)
    await p

    expect(get).toHaveBeenCalledTimes(1)
    expect(llm.llmStatus.value).toBe('unavailable')
    expect(llm.useMockLlm()).toBe(true)
  })

  it('一直探不通 → 到总预算耗尽才 unavailable（有限重试，不会无限循环）', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush(FULL_BUDGET_MS)
    await p

    const calls = (get as unknown as { mock: { calls: unknown[] } }).mock.calls.length
    expect(calls).toBeGreaterThan(2) // 以前是「失败两次就放弃」
    expect(llm.llmStatus.value).toBe('unavailable')
    expect(llm.useMockLlm()).toBe(true)
  })

  it('持续 502 也会在预算耗尽后落到 unavailable（不会永远停在 checking）', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(httpError(502))

    const p = llm.refreshLlmStatus()
    await flush(FULL_BUDGET_MS)
    await p

    expect(llm.llmStatus.value).toBe('unavailable')
    expect(llm.useMockLlm()).toBe(true)
  })

  it('缓存结果：unavailable 后再调 refreshLlmStatus() 不会重复打接口', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush(FULL_BUDGET_MS)
    await p
    const calls = (get as unknown as { mock: { calls: unknown[] } }).mock.calls.length
    expect(calls).toBeGreaterThan(2)

    await llm.refreshLlmStatus()
    expect(get).toHaveBeenCalledTimes(calls)
    expect(llm.llmStatus.value).toBe('unavailable')
  })

  it('显式 retry: true 才重新探测（后端醒来后能切回真实模型）', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush(FULL_BUDGET_MS)
    await p
    expect(llm.llmStatus.value).toBe('unavailable')

    get.mockResolvedValue({ available: true })
    await llm.refreshLlmStatus({ retry: true })

    expect(llm.llmStatus.value).toBe('ready')
    expect(llm.useMockLlm()).toBe(false)
  })
})
