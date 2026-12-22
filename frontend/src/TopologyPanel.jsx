import { useMemo, useState } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { API_BASE } from './config'

/* ---------------- helpers ---------------- */

function ipNum(ip) {
  return ip.split('.').reduce((acc, o) => ((acc << 8) | parseInt(o, 10)) >>> 0, 0)
}
const letter = (i) => String.fromCharCode(65 + i)
const hostName = (name) => name.replace(/[^A-Za-z0-9-]/g, '-')

/* ---------------- node components ---------------- */

function CardNode({ data, cls }) {
  return (
    <div className={`net-node ${cls}`}>
      <Handle type="target" position={Position.Left} />
      <div className="net-head">
        <span>{data.title}</span>
        <span className="net-tag">{data.tag}</span>
      </div>
      {data.rows.map(([k, v]) => (
        <div className="net-row" key={k}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
const LanNode = (p) => <CardNode {...p} cls="net-lan" />
const RouterNode = (p) => <CardNode {...p} cls="net-router" />

// outside the component so React Flow doesn't re-register them on every render
const nodeTypes = { lan: LanNode, router: RouterNode }

const LAN_H = 160
const GAP = 40

/* ---------------- parsing ---------------- */

// "HQ: 60, 30" -> { name: 'HQ', lans: [60, 30] }
function parseRouters(text) {
  const routers = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const [name, rest = ''] = line.split(':')
    if (!name.trim()) throw new Error('Every line needs a router name before the colon')
    const lans = rest.split(/[\s,]+/).filter(Boolean).map(Number)
    if (lans.some((h) => !Number.isInteger(h) || h < 1)) {
      throw new Error(`${name.trim()}: host counts must be whole numbers of 1 or more`)
    }
    routers.push({ name: name.trim(), lans })
  }
  if (routers.length === 0) throw new Error('Enter at least one router, one per line')
  return routers
}

/* ---------------- 1. hand allocations back to LANs and links ---------------- */

function assign(routers, allocations) {
  const reqs = []
  routers.forEach((r, ri) => {
    r.lans.forEach((h) => reqs.push({ kind: 'lan', ri, hosts: h }))
    if (ri > 0) reqs.push({ kind: 'link', ri, hosts: 2 })
  })

  const pool = [...allocations].sort((a, b) => ipNum(a.network) - ipNum(b.network))
  const plan = routers.map(() => ({ lans: [], link: null }))
  for (const q of reqs) {
    const idx = pool.findIndex((a) => a.requested_hosts === q.hosts)
    if (idx === -1) throw new Error('Could not match the allocation to the plan')
    const [a] = pool.splice(idx, 1)
    if (q.kind === 'lan') plan[q.ri].lans.push(a)
    else plan[q.ri].link = a
  }
  return plan
}

/* ---------------- 2. device model: interfaces + routing tables ---------------- */

// mode: 'default' (branches use a default route) or 'specific' (a route per remote LAN)
function buildDevices(routers, plan, mode) {
  const devices = routers.map((r, ri) => ({ ri, name: r.name, interfaces: [], routes: [] }))

  const addIf = (ri, label, desc, a, ip, kind) => {
    const d = devices[ri]
    const n = d.interfaces.length
    const itf = {
      name: `GigabitEthernet0/${n}`,
      short: `Gi0/${n}`,
      label,
      desc,
      ip,
      mask: a.mask,
      prefix: a.prefix,
      network: a.network,
      kind,
    }
    d.interfaces.push(itf)
    return itf
  }

  // LAN interfaces: the router takes the first usable address as the gateway
  routers.forEach((r, ri) => {
    plan[ri].lans.forEach((a, li) => {
      addIf(ri, `LAN ${letter(li)}`, `LAN ${letter(li)} - ${a.requested_hosts} hosts`, a, a.first_host, 'lan')
    })
  })

  // link interfaces: hub takes the first usable address, branch takes the last
  const hubIf = {}
  const branchIf = {}
  routers.forEach((r, ri) => {
    if (ri === 0) return
    const link = plan[ri].link
    hubIf[ri] = addIf(0, `to ${r.name}`, `Link to ${r.name}`, link, link.first_host, 'link')
    branchIf[ri] = addIf(ri, `to ${routers[0].name}`, `Link to ${routers[0].name}`, link, link.last_host, 'link')
  })

  // directly connected routes
  devices.forEach((d) => {
    d.interfaces.forEach((i) =>
      d.routes.push({ type: 'C', network: i.network, mask: i.mask, prefix: i.prefix, via: null, iface: i.short })
    )
  })

  // static routes
  const hub = devices[0]
  routers.forEach((r, ri) => {
    if (ri === 0) return
    // hub -> every LAN behind this branch, next hop is the branch end of the link
    plan[ri].lans.forEach((a) => {
      hub.routes.push({
        type: 'S', network: a.network, mask: a.mask, prefix: a.prefix,
        via: plan[ri].link.last_host, iface: hubIf[ri].short,
      })
    })

    const hubSide = plan[ri].link.first_host
    const up = branchIf[ri].short
    if (mode === 'default') {
      devices[ri].routes.push({ type: 'S*', network: '0.0.0.0', mask: '0.0.0.0', prefix: 0, via: hubSide, iface: up })
    } else {
      // every LAN that is not on this branch, reached through the hub
      routers.forEach((_, rj) => {
        if (rj === ri) return
        plan[rj].lans.forEach((a) => {
          devices[ri].routes.push({ type: 'S', network: a.network, mask: a.mask, prefix: a.prefix, via: hubSide, iface: up })
        })
      })
    }
  })

  devices.forEach((d) => {
    const order = { C: 0, S: 1, 'S*': 2 }
    d.routes.sort((a, b) => order[a.type] - order[b.type] || ipNum(a.network) - ipNum(b.network))
  })
  return devices
}

/* ---------------- 3. Cisco IOS config text ---------------- */

function configText(d) {
  const out = ['enable', 'configure terminal', `hostname ${hostName(d.name)}`, '!']
  d.interfaces.forEach((i) => {
    out.push(`interface ${i.name}`)
    out.push(` description ${i.desc}`)
    out.push(` ip address ${i.ip} ${i.mask}`)
    out.push(' no shutdown')
    out.push('!')
  })
  const statics = d.routes.filter((r) => r.type !== 'C')
  statics.forEach((r) => out.push(`ip route ${r.network} ${r.mask} ${r.via}`))
  if (statics.length) out.push('!')
  out.push('end', 'write memory')
  return out.join('\n')
}

/* ---------------- 4. React Flow graph ---------------- */

function buildGraph(routers, plan, devices) {
  const nodes = []
  const edges = []

  const rows = (d) => d.interfaces.map((i) => [i.label, `${i.ip}/${i.prefix}`])

  const lanNode = (id, a, ri, li, x, y) => ({
    id,
    type: 'lan',
    position: { x, y },
    data: {
      title: `${a.network}/${a.prefix}`,
      tag: `${routers[ri].name} · LAN ${letter(li)}`,
      rows: [
        ['needs', a.requested_hosts],
        ['gateway', a.first_host],
        ['range', `${a.first_host.split('.').pop()} – ${a.last_host.split('.').pop()}`],
        ['usable', a.usable_hosts],
        ['wasted', a.usable_hosts - a.requested_hosts],
      ],
    },
  })

  // branch routers stacked on the right, each with its LANs beside it
  let y = 0
  routers.forEach((r, ri) => {
    if (ri === 0) return
    const n = Math.max(1, r.lans.length)
    const blockTop = y
    const link = plan[ri].link

    nodes.push({
      id: `r${ri}`,
      type: 'router',
      position: { x: 420, y: blockTop + (n * LAN_H) / 2 - 70 },
      data: { title: r.name, tag: 'router', rows: rows(devices[ri]) },
    })

    plan[ri].lans.forEach((a, li) => {
      const id = `r${ri}-l${li}`
      nodes.push(lanNode(id, a, ri, li, 780, blockTop + li * LAN_H))
      edges.push({ id: `e-${id}`, source: `r${ri}`, target: id, type: 'smoothstep', style: { stroke: '#0b0b0b', strokeWidth: 1.2 } })
    })

    edges.push({
      id: `link-${ri}`,
      source: 'r0',
      target: `r${ri}`,
      type: 'smoothstep',
      label: `${link.network}/${link.prefix}   .${link.first_host.split('.').pop()} ↔ .${link.last_host.split('.').pop()}`,
      labelStyle: { fontFamily: 'JetBrains Mono, monospace', fontSize: 11 },
      labelBgStyle: { fill: '#f6f6f5' },
      style: { stroke: '#ff6a13', strokeWidth: 2.5 },
    })

    y += n * LAN_H + GAP
  })

  // hub in the middle, its own LANs on the left
  const hubLans = plan[0].lans
  const totalH = Math.max(y - GAP, Math.max(1, hubLans.length) * LAN_H)
  const mid = totalH / 2

  nodes.push({
    id: 'r0',
    type: 'router',
    position: { x: 0, y: mid - 70 },
    data: { title: routers[0].name, tag: 'hub', rows: rows(devices[0]) },
  })

  hubLans.forEach((a, li) => {
    const id = `r0-l${li}`
    nodes.push(lanNode(id, a, 0, li, -360, mid - (hubLans.length * LAN_H) / 2 + li * LAN_H))
    edges.push({ id: `e-${id}`, source: id, target: 'r0', type: 'smoothstep', style: { stroke: '#0b0b0b', strokeWidth: 1.2 } })
  })

  return { nodes, edges }
}

/* ---------------- 5. config + routes viewer ---------------- */

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function ConfigViewer({ devices }) {
  const [sel, setSel] = useState(0)
  const [mode, setMode] = useState('default')
  const [copied, setCopied] = useState(false)

  return { sel, setSel, mode, setMode, copied, setCopied, devices }
}

/* ---------------- main panel ---------------- */

export default function TopologyPanel() {
  const [baseIp, setBaseIp] = useState('192.168.1.0')
  const [basePrefix, setBasePrefix] = useState('24')
  const [routerText, setRouterText] = useState('HQ: 60, 30\nBranch1: 20, 10\nBranch2: 12')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [built, setBuilt] = useState(null) // { routers, plan }
  const [routeMode, setRouteMode] = useState('default')
  const [sel, setSel] = useState(0)
  const [copied, setCopied] = useState(false)
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])

  const devices = useMemo(
    () => (built ? buildDevices(built.routers, built.plan, routeMode) : []),
    [built, routeMode]
  )
  const dev = devices[Math.min(sel, devices.length - 1)]
  const cfg = dev ? configText(dev) : ''

  async function run(e) {
    e.preventDefault()
    setError(null)
    const prefix = Number(basePrefix.trim().replace('/', ''))
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return setError('Base prefix must be a whole number from 0 to 32')
    }

    setLoading(true)
    try {
      const routers = parseRouters(routerText)
      const hosts = routers.flatMap((r, ri) => [...r.lans, ...(ri > 0 ? [2] : [])])
      if (hosts.length === 0) throw new Error('Give at least one router some LAN host counts')

      const res = await fetch(`${API_BASE}/api/vlsm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_ip: baseIp.trim(), base_prefix: prefix, hosts }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Something went wrong')

      const plan = assign(routers, body.allocations)
      const devs = buildDevices(routers, plan, routeMode)
      const g = buildGraph(routers, plan, devs)
      setBuilt({ routers, plan })
      setSel(0)
      setNodes(g.nodes)
      setEdges(g.edges)
    } catch (err) {
      setError(err.message)
      setBuilt(null)
      setNodes([])
      setEdges([])
    } finally {
      setLoading(false)
    }
  }

  async function copyConfig() {
    try {
      await navigator.clipboard.writeText(cfg)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setError('Could not copy. Select the text and copy it manually.')
    }
  }

  function downloadAll() {
    const text = devices
      .map((d) => `! ===== ${d.name} =====\n${configText(d)}`)
      .join('\n\n')
    download('router-configs.txt', text)
  }

  return (
    <section className="vlsm">
      <h2 className="section-title">Network design</h2>
      <form className="input-form" onSubmit={run}>
        <div className="field">
          <label htmlFor="tp-ip">Base network</label>
          <input id="tp-ip" value={baseIp} onChange={(e) => setBaseIp(e.target.value)} spellCheck={false} />
        </div>
        <div className="field field-narrow">
          <label htmlFor="tp-prefix">Prefix</label>
          <input id="tp-prefix" value={basePrefix} onChange={(e) => setBasePrefix(e.target.value)} spellCheck={false} />
        </div>
        <div className="field field-wide">
          <label htmlFor="tp-routers">Routers: name, then hosts per LAN (first router is the hub)</label>
          <textarea id="tp-routers" rows={4} value={routerText} onChange={(e) => setRouterText(e.target.value)} spellCheck={false} />
        </div>
        <button type="submit" disabled={loading}>{loading ? 'Designing…' : 'Build design'}</button>
      </form>

      {error && <p className="error-banner">{error}</p>}

      <div className="flow-wrap">
        {nodes.length === 0 ? (
          <p className="flow-empty">Press “Build design”. Each router-to-hub link gets its own /30.</p>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.25}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} size={1} color="#cfcec9" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor="#ff6a13" maskColor="rgba(246,246,245,0.7)" />
          </ReactFlow>
        )}
      </div>

      {dev && (
        <div className="cfg-section">
          <div className="section-head">
            <h3 className="compare-title">Router configuration</h3>
            <div className="seg-toggle" role="tablist" aria-label="Router">
              {devices.map((d, i) => (
                <button
                  key={d.ri}
                  type="button"
                  role="tab"
                  aria-selected={dev.ri === i}
                  className={dev.ri === i ? 'seg active' : 'seg'}
                  onClick={() => setSel(i)}
                >
                  {d.name}
                </button>
              ))}
            </div>
          </div>

          <div className="cfg-grid">
            <div className="cfg-col">
              <div className="cfg-bar">
                <span className="cfg-title">{hostName(dev.name)} · IOS commands</span>
                <span className="cfg-actions">
                  <button type="button" className="btn-secondary" onClick={copyConfig}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={downloadAll}>
                    Download all
                  </button>
                </span>
              </div>
              <pre className="cfg-code">{cfg}</pre>
            </div>

            <div className="cfg-col">
              <div className="cfg-bar">
                <span className="cfg-title">Routing table · {dev.name}</span>
                {dev.ri > 0 && (
                  <div className="seg-toggle" role="tablist" aria-label="Route style">
                    {[['default', 'default route'], ['specific', 'specific routes']].map(([v, t]) => (
                      <button
                        key={v}
                        type="button"
                        role="tab"
                        aria-selected={routeMode === v}
                        className={routeMode === v ? 'seg active' : 'seg'}
                        onClick={() => setRouteMode(v)}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="vlsm-table-wrap">
                <table className="vlsm-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Network</th>
                      <th>Next hop</th>
                      <th>Interface</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dev.routes.map((r, i) => (
                      <tr key={`${r.network}-${r.prefix}-${i}`}>
                        <td>{r.type}</td>
                        <td>{r.network}/{r.prefix}</td>
                        <td>{r.via ?? 'directly connected'}</td>
                        <td>{r.iface}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="vlsm-summary">
                C = connected, S = static, S* = default route. The hub needs a route to every branch LAN,
                and each branch needs a way back through the hub, so every LAN can reach every other LAN.
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}