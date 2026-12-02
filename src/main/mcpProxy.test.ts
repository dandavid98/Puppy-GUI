import { describe, expect, it } from 'vitest'
import type { ReachResult } from '@shared/mcpStatus'
import { fakeCatalog, setup } from './mcpTestKit'
import { proxyEnvironment } from './proxyRoutes'

// Walmart's network sends some addresses through a proxy (what the system's proxy rules, its PAC file, say), and Code Puppy,
// which only uses a proxy when its environment names one, needs to be told. These are the servers that go that way.
const THROUGH = 'http://proxy-intlho.wal-mart.com:8080'
const mine = { name: 'AITrace Datasets', url: 'https://aitrace.example.com/api/mcp', key: 'at_super-secret-key-456' }
const second = { name: 'Second', url: 'https://second.example.com/mcp', key: '' }

/** The system's rules, as a test double: these hosts through a proxy, everything else direct. */
const rules = (byHost: Record<string, string>) => async (url: string) => byHost[new URL(url).hostname] ?? 'DIRECT'
const sendsThrough = (proxy = 'proxy-intlho.wal-mart.com:8080') => rules({ 'aitrace.example.com': `PROXY ${proxy}; DIRECT` })

describe('McpService: a server that has to go through a proxy', () => {
  it('is checked with that proxy, exactly as Code Puppy will be started: a check that passes means a chat will too', async () => {
    const { catalog, environments } = fakeCatalog()
    const { service } = setup({ catalog, route: sendsThrough() })
    await service.addCustom(mine)
    expect(environments).toEqual([proxyEnvironment(THROUGH, ['aitrace.example.com'], {})])
  })

  it('is checked as it stands when it goes direct, and when the person has a proxy of their own', async () => {
    const direct = fakeCatalog()
    await setup({ catalog: direct.catalog }).service.addCustom(mine)
    const theirs = fakeCatalog()
    await setup({ catalog: theirs.catalog, route: sendsThrough(), env: { HTTPS_PROXY: 'http://theirs.example.com:3128' } }).service.addCustom(mine)
    expect(direct.environments).toEqual([undefined])
    expect(theirs.environments).toEqual([undefined]) // that is their choice: nothing is added
  })

  it('goes direct to an address Code Puppy always keeps direct, however the rules send it: a check must not use a proxy a chat never will', async () => {
    const { catalog, environments } = fakeCatalog()
    const { service } = setup({ catalog, route: async () => 'PROXY proxy-intlho.wal-mart.com:8080' }) // everything "through a proxy"
    await service.addCustom({ name: 'Internal', url: 'https://tools.walmart.com/mcp', key: '' })
    await service.addCustom({ name: 'Local', url: 'http://localhost:8123/mcp', key: '' })
    expect(environments).toEqual([undefined, undefined])
    expect(await service.proxyEnvironment()).toEqual({})
    expect((await service.check()).map((check) => check.via)).toEqual([undefined, undefined])
  })

  it('goes direct when the system rules cannot be read: a lookup that fails must not stop a server being added', async () => {
    const { catalog, environments } = fakeCatalog()
    const { service } = setup({
      catalog,
      route: async () => {
        throw new Error('no proxy resolver')
      },
    })
    await service.addCustom(mine)
    expect(environments).toEqual([undefined])
    expect(service.state.servers).toHaveLength(1)
  })

  it('says it went through the proxy when the check fails, so a failure is not read as the proxy being skipped', async () => {
    const { service } = setup({ catalog: fakeCatalog('Client failed to connect: [Errno 8] nodename nor servname provided, or not known').catalog, route: sendsThrough() })
    await expect(service.addCustom(mine)).rejects.toThrow('Tried through the proxy proxy-intlho.wal-mart.com:8080.')
    // ...and says nothing of a proxy for a server that went direct.
    const direct = setup({ catalog: fakeCatalog('refused').catalog })
    await expect(direct.service.addCustom(mine)).rejects.not.toThrow('proxy')
  })

  it('does not keep the proxy: it is looked up again each time, since it changes with the network', async () => {
    const { service, onDisk, make } = setup({ route: sendsThrough() })
    await service.addCustom(mine)
    expect(onDisk()).not.toContain('proxy-intlho')
    const elsewhere = make()
    expect(await elsewhere.proxyEnvironment()).toEqual(proxyEnvironment(THROUGH, ['aitrace.example.com'], {}))
  })

  it('refuses a second one that needs a different proxy: Code Puppy can use only one, and a quiet failure later is worse', async () => {
    const { catalog, checked } = fakeCatalog()
    const { service } = setup({ catalog, route: rules({ 'aitrace.example.com': 'PROXY proxy-intlho.wal-mart.com:8080', 'second.example.com': 'PROXY other-proxy.example.com:3128' }) })
    await service.addCustom(mine)
    await expect(service.addCustom(second)).rejects.toThrow('one proxy at a time')
    expect(checked).toHaveLength(1)
    expect(service.state.servers).toHaveLength(1)
  })

  it('takes a second one through the same proxy, or one that goes direct, without trouble', async () => {
    const { service } = setup({ route: rules({ 'aitrace.example.com': `PROXY ${THROUGH.slice(7)}`, 'second.example.com': `PROXY ${THROUGH.slice(7)}` }) })
    await service.addCustom(mine)
    await service.addCustom(second)
    await service.addCustom({ name: 'Third', url: 'https://third.example.com/mcp', key: '' }) // goes direct
    expect(service.state.servers).toHaveLength(3)
    expect(Object.values(await service.proxyEnvironment())).toContain(THROUGH)
  })
})

describe('McpService.proxyEnvironment: what Code Puppy is started with', () => {
  it('is nothing when no server of the person\u2019s own needs a proxy, however the rules send the others', async () => {
    const { service } = setup({ route: async () => 'PROXY proxy-intlho.wal-mart.com:8080' }) // everything "through a proxy"
    expect(await service.proxyEnvironment()).toEqual({})
    await service.add('a') // a marketplace server works as it is: not touched
    expect(await service.proxyEnvironment()).toEqual({})
  })

  it('names the proxy for the person\u2019s own servers, and keeps counting one that is switched off (it can be switched on again)', async () => {
    const { service } = setup({ route: sendsThrough() })
    await service.addCustom(mine)
    service.setEnabled('custom:aitrace-datasets', false)
    expect(await service.proxyEnvironment()).toEqual(proxyEnvironment(THROUGH, ['aitrace.example.com'], {}))
  })

  it('is nothing again once the last such server is removed', async () => {
    const { service } = setup({ route: sendsThrough() })
    await service.addCustom(mine)
    service.remove('custom:aitrace-datasets')
    expect(await service.proxyEnvironment()).toEqual({})
  })
})

describe('McpService.check: how a server behind a proxy stands', () => {
  const asked: [string, string | null][] = []
  const answering = (result: ReachResult) => async (url: string, proxy: string | null) => {
    asked.push([url, proxy])
    return result
  }

  it('asks the address through the proxy, so a name only the proxy knows is not called a wrong address', async () => {
    asked.length = 0
    const { service } = setup({ route: sendsThrough(), reach: answering('answers') })
    await service.addCustom(mine)
    await service.add('a')
    const checks = await service.check()
    expect(asked).toEqual([
      [mine.url, THROUGH],
      ['https://a.walmart.com/mcp', null],
    ])
    expect(checks[0]?.status).toBe('reachable') // not 'wrong-address': the name is known to the proxy
  })

  it('says through which proxy, for the one that goes through it, and nothing for the others', async () => {
    const { service } = setup({ route: sendsThrough() })
    await service.addCustom(mine)
    await service.addCustom(second)
    const [proxied, direct] = await service.check()
    expect(proxied?.via).toBe('proxy-intlho.wal-mart.com')
    expect(direct).not.toHaveProperty('via')
  })

  it('still says unreachable when even the proxy gets no answer', async () => {
    const { service } = setup({ route: sendsThrough(), reach: answering('no-answer') })
    await service.addCustom(mine)
    expect((await service.check()).map(({ status }) => status)).toEqual(['unreachable'])
  })
})
