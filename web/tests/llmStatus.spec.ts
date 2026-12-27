import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 服务端大模型「探测状态机」的单测。
 *
 * 关注的是冷启动那 30–60 秒里界面到底看到了什么：
 *   - 探测中必须是「正在唤醒」，不能是「演示模式」（否则首个访客等于看到假数据）；
 *   - 探测失败要自动重试一次，两次都不通才算「不可用」；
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

  it('两次都失败 → unavailable，此时才允许回落 Mock', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush()
    await p

    expect(get).toHaveBeenCalledTimes(2)
    expect(llm.llmStatus.value).toBe('unavailable')
    expect(llm.useMockLlm()).toBe(true)
  })

  it('缓存结果：unavailable 后再调 refreshLlmStatus() 不会重复打接口', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush()
    await p
    expect(get).toHaveBeenCalledTimes(2)

    await llm.refreshLlmStatus()
    expect(get).toHaveBeenCalledTimes(2)
    expect(llm.llmStatus.value).toBe('unavailable')
  })

  it('显式 retry: true 才重新探测（后端醒来后能切回真实模型）', async () => {
    const { llm, get } = await load()
    get.mockRejectedValue(new Error('Network Error'))

    const p = llm.refreshLlmStatus()
    await flush()
    await p
    expect(llm.llmStatus.value).toBe('unavailable')

    get.mockResolvedValue({ available: true })
    await llm.refreshLlmStatus({ retry: true })

    expect(llm.llmStatus.value).toBe('ready')
    expect(llm.useMockLlm()).toBe(false)
  })
})
