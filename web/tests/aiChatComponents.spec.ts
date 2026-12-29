// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AiSessionSidebar from '@/components/ai/AiSessionSidebar.vue'
import AiChatThread from '@/components/ai/AiChatThread.vue'
import AiChartPreview from '@/components/ai/AiChartPreview.vue'
import type { ChartConfig, ChatSession, ExampleGroup } from '@/types'

/**
 * 从 AiChatView 拆出来的三块界面组件。
 * 拆完之后它们是「props 进 / 事件出」的受控组件 —— 也就是可以被这样单独测，
 * 不需要起 Pinia、不需要真的请求模型。
 */

const session = (id: string, title: string): ChatSession => ({
  id,
  title,
  createdAt: 1,
  updatedAt: 1,
  messages: [],
  chartConfig: null
})

const lineConfig: ChartConfig = {
  type: 'line',
  title: '近半年 GDP',
  xAxis: ['1月', '2月'],
  series: [1, 2]
}

describe('AiSessionSidebar.vue（会话列表）', () => {
  const sessions = [session('a', '对话 A'), session('b', '对话 B')]

  it('渲染全部会话并高亮当前会话', () => {
    const w = mount(AiSessionSidebar, { props: { sessions, activeId: 'b' } })
    const items = w.findAll('.session-item')
    expect(items).toHaveLength(2)
    expect(items[1].classes()).toContain('active')
    expect(w.text()).toContain('对话 A')
    expect(w.text()).toContain('共 2 个对话')
  })

  it('点击会话 / 新建 / 删除分别抛出 select / create / remove', async () => {
    const w = mount(AiSessionSidebar, { props: { sessions, activeId: 'a' } })
    await w.findAll('.session-item')[1].trigger('click')
    expect(w.emitted('select')?.[0]).toEqual(['b'])

    await w.find('.new-btn').trigger('click')
    expect(w.emitted('create')).toHaveLength(1)

    await w.findAll('.icon-btn')[1].trigger('click')
    expect(w.emitted('remove')?.[0]).toEqual(['a'])
  })

  it('重命名：点铅笔出输入框，回车提交 rename(id, 新标题)', async () => {
    const w = mount(AiSessionSidebar, { props: { sessions, activeId: 'a' } })
    await w.find('.session-item .icon-btn').trigger('click')
    const input = w.find('.rename-input')
    expect(input.exists()).toBe(true)

    await input.setValue('我的新名字')
    await input.trigger('keyup.enter')
    expect(w.emitted('rename')?.[0]).toEqual(['a', '我的新名字'])
    // 提交后输入框收起
    expect(w.find('.rename-input').exists()).toBe(false)
  })

  it('重命名按 Esc 取消：不抛 rename，输入框收起', async () => {
    const w = mount(AiSessionSidebar, { props: { sessions, activeId: 'a' } })
    await w.find('.session-item .icon-btn').trigger('click')
    await w.find('.rename-input').trigger('keyup.esc')
    expect(w.emitted('rename')).toBeUndefined()
    expect(w.find('.rename-input').exists()).toBe(false)
  })
})

describe('AiChatThread.vue（对话列）', () => {
  const examples: ExampleGroup[] = [{ name: '趋势', items: ['用折线图看 GDP'] }]
  const base = {
    title: '对话 A',
    messages: [],
    loading: false,
    isStreaming: false,
    mockMode: false,
    mockForced: false,
    waking: false,
    exampleGroups: examples
  }

  it('空会话时展示示例库，点示例直接把这句话发出去', async () => {
    const w = mount(AiChatThread, { props: base })
    await w.find('.chip').trigger('click')
    expect(w.emitted('send')?.[0]).toEqual(['用折线图看 GDP'])
  })

  it('输入回车发送，并清空输入框；空白输入不发送', async () => {
    const w = mount(AiChatThread, { props: base })
    const input = w.find('.input-bar input')
    await input.setValue('   ')
    await input.trigger('keyup.enter')
    expect(w.emitted('send')).toBeUndefined()

    await input.setValue('看下产业结构')
    await input.trigger('keyup.enter')
    expect(w.emitted('send')?.[0]).toEqual(['看下产业结构'])
    expect((input.element as HTMLInputElement).value).toBe('')
  })

  it('loading 时禁止重复发送（防止一个会话里并发两轮出图）', async () => {
    const w = mount(AiChatThread, { props: { ...base, loading: true } })
    await w.find('.input-bar input').setValue('再问一次')
    await w.find('.input-bar input').trigger('keyup.enter')
    expect(w.emitted('send')).toBeUndefined()
  })

  it('流式进行中主按钮变「停止」，点击抛 stop', async () => {
    const w = mount(AiChatThread, { props: { ...base, isStreaming: true } })
    const btns = w.findAll('.input-bar button')
    expect(btns).toHaveLength(1)
    expect(btns[0].text()).toBe('停止')
    await btns[0].trigger('click')
    expect(w.emitted('stop')).toHaveLength(1)
  })

  it('助手消息走 Markdown 渲染，中断的消息带「已中断」标记', () => {
    const w = mount(AiChatThread, {
      props: {
        ...base,
        messages: [
          { role: 'user', content: '看 GDP' },
          { role: 'assistant', content: '**结论**：上升', interrupted: true }
        ]
      }
    })
    expect(w.find('.msg.assistant strong').text()).toBe('结论')
    expect(w.find('.interrupted').text()).toContain('已中断')
    // 用户消息保持原样（不能被当成 Markdown 解析）
    expect(w.find('.msg.user strong').exists()).toBe(false)
  })

  it('mockMode 时给出「演示模式」提示', () => {
    const w = mount(AiChatThread, { props: { ...base, mockMode: true } })
    expect(w.find('.tip').text()).toContain('演示模式')
  })

  it('waking 时显示「正在唤醒 AI 服务」，而不是「演示模式」（冷启动不能误报）', () => {
    const w = mount(AiChatThread, { props: { ...base, waking: true } })
    expect(w.find('.tip.waking').text()).toContain('正在唤醒 AI 服务')
    expect(w.text()).not.toContain('演示模式')
  })

  it('演示模式区分原因：后端没响应 ≠ 没配 Key', () => {
    const down = mount(AiChatThread, { props: { ...base, mockMode: true, mockForced: false } })
    expect(down.find('.tip').text()).toContain('没有响应')
    expect(down.find('.tip').text()).not.toContain('未检测到有效 API Key')
  })

  // 回归：这条路径原先没有 error、也就没有「重试」按钮，提示文案却写着「点重试」，
  // 用户只能刷新页面。现在横幅自带「重新连接」，点了抛 reconnect。
  it('后端没响应的演示模式里有「重新连接」按钮，点击抛 reconnect', async () => {
    const w = mount(AiChatThread, { props: { ...base, mockMode: true, mockForced: false } })
    const btn = w.find('.tip .tip-btn')
    expect(btn.exists()).toBe(true)
    expect(btn.text()).toBe('重新连接')
    await btn.trigger('click')
    expect(w.emitted('reconnect')).toHaveLength(1)
  })

  it('重新连接进行中：按钮置灰并显示「正在连接…」', () => {
    const w = mount(AiChatThread, {
      props: { ...base, mockMode: true, mockForced: false, reconnecting: true }
    })
    const btn = w.find('.tip-btn')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.text()).toBe('正在连接…')
  })

  it('静态部署强制 Mock（没配 Key）不给「重新连接」：重探也没用', () => {
    const w = mount(AiChatThread, { props: { ...base, mockMode: true, mockForced: true } })
    expect(w.find('.tip-btn').exists()).toBe(false)
  })
})

describe('AiChartPreview.vue（预览 + 微调 + 错误）', () => {
  const stubs = { ConfigChart: true, PanelState: true }
  const base = {
    chartConfig: lineConfig,
    loading: false,
    waking: false,
    usedFallback: false,
    canRetry: false,
    error: null
  }

  it('没有配置时显示空态，且有配置才出现微调栏', () => {
    const empty = mount(AiChartPreview, {
      props: { ...base, chartConfig: null },
      global: { stubs }
    })
    expect(empty.find('.refine-bar').exists()).toBe(false)
    expect(empty.find('.waking-box').exists()).toBe(false)

    const ready = mount(AiChartPreview, { props: base, global: { stubs } })
    expect(ready.find('.refine-bar').exists()).toBe(true)
  })

  it('waking 时铺骨架屏并给出唤醒文案（空配置也不显示空态）', () => {
    const w = mount(AiChartPreview, {
      props: { ...base, chartConfig: null, waking: true },
      global: { stubs }
    })
    expect(w.find('.waking-box .skeleton').exists()).toBe(true)
    expect(w.find('.waking-text').text()).toContain('正在唤醒 AI 服务')
  })

  it('改标题：输入后回车抛 refine(setTitle)', async () => {
    const w = mount(AiChartPreview, { props: base, global: { stubs } })
    await w.find('.title-input').setValue('新标题')
    await w.find('.title-input').trigger('keyup.enter')
    expect(w.emitted('refine')?.[0]).toEqual([{ kind: 'setTitle', title: '新标题' }])
  })

  it('空标题不提交（避免把图表标题改成空串）', async () => {
    const w = mount(AiChartPreview, { props: base, global: { stubs } })
    await w.find('.title-input').setValue('   ')
    await w.find('.title-input').trigger('keyup.enter')
    expect(w.emitted('refine')).toBeUndefined()
  })

  it('换类型 / 加数据 / 删末项各自抛出对应的 RefineAction', async () => {
    const w = mount(AiChartPreview, { props: base, global: { stubs } })
    await w.find('.type-select').setValue('pie')
    await w.findAll('.mini')[1].trigger('click')
    await w.findAll('.mini')[2].trigger('click')
    expect(w.emitted('refine')).toEqual([
      [{ kind: 'changeType', type: 'pie' }],
      [{ kind: 'appendPoint' }],
      [{ kind: 'removeLast' }]
    ])
  })

  it('降级兜底时提示「已降级」，可重试才给重试按钮', async () => {
    const w = mount(AiChartPreview, {
      props: { ...base, usedFallback: true, canRetry: true, error: '模型服务异常' },
      global: { stubs }
    })
    expect(w.find('.warn').text()).toContain('已降级')
    expect(w.find('.error-box').exists()).toBe(true)

    await w.find('.error-box .retry-btn').trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
  })

  it('不可重试的错误只展示文案，不给重试按钮', () => {
    const w = mount(AiChartPreview, {
      props: { ...base, canRetry: false, error: 'API Key 无效' },
      global: { stubs }
    })
    expect(w.find('.error-box').exists()).toBe(false)
    expect(w.find('.err').text()).toContain('API Key 无效')
  })

  it('配置 JSON 默认收起，点击后才渲染内容', async () => {
    const w = mount(AiChartPreview, { props: base, global: { stubs } })
    expect(w.find('pre.json').exists()).toBe(false)

    await w.find('.json-toggle').trigger('click')
    expect(w.find('pre.json').text()).toContain('"type": "line"')
  })
})
