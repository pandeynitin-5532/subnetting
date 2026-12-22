import { useState } from 'react'
import { API_BASE } from './config'

function updateAt(node, path, fn) {
  if (path.length === 0) return fn(node)
  const [i, ...rest] = path
  return {
    ...node,
    children: node.children.map((c, idx) => (idx === i ? updateAt(c, rest, fn) : c)),
  }
}

const STATUS_TEXT = { allocated: 'Allocated', free: 'Free', split: 'Split' }

function TreeNode({ node, path, onNodeClick }) {
  const hasKids = node.children.length > 0
  const canSplit = node.prefix < 32 && node.status !== 'allocated'
  const clickable = hasKids || canSplit

  let hint = ''
  if (hasKids) hint = node.collapsed ? '▸ expand' : '▾ collapse'
  else if (canSplit) hint = '✂ click to split'

  return (
    <li className="tree-item">
      <div
        className={`tree-node tree-${node.status || 'plain'} ${clickable ? 'tree-clickable' : ''}`}
        onClick={() => clickable && onNodeClick(path, node)}
        role={clickable ? 'button' : undefined}
      >
        <div className="tree-top">
          <strong className="tree-cidr">{node.cidr}</strong>
          {node.status && node.status !== 'split' && (
            <span className="tree-pill">{STATUS_TEXT[node.status]}</span>
          )}
          {node.label && <span className="tree-label">{node.label}</span>}
        </div>
        <div className="tree-meta">
          {node.first_host} – {node.last_host} · {node.usable_hosts} usable
        </div>
        {node.status === 'allocated' && node.requested_hosts != null && (
          <div className="tree-meta">
            needs {node.requested_hosts} · wasted {node.wasted_hosts}
          </div>
        )}
        {hint && <div className="tree-hint">{hint}</div>}
      </div>

      {hasKids && !node.collapsed && (
        <ul className="tree-children">
          {node.children.map((c, i) => (
            <TreeNode key={c.cidr} node={c} path={[...path, i]} onNodeClick={onNodeClick} />
          ))}
        </ul>
      )}
    </li>
  )
}

// baseIp, basePrefix and hostsText come from the VLSM tab's shared form
export default function TreePanel({ baseIp, basePrefix, hostsText }) {
  const [labelsText, setLabelsText] = useState('Sales, HR, IT, Lab')
  const [root, setRoot] = useState(null)
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  function readPrefix() {
    const text = basePrefix.trim().replace('/', '')
    const p = Number(text)
    if (text === '' || !Number.isInteger(p) || p < 0 || p > 32) {
      setError('Prefix must be a whole number from 0 to 32')
      return null
    }
    return p
  }

  async function post(path, payload) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Something went wrong')
    return body
  }

  async function startSplitting(e) {
    e.preventDefault()
    setError(null)
    const prefix = readPrefix()
    if (prefix === null) return
    setLoading(true)
    try {
      const b = await post('/api/subnet', { ip: baseIp.trim(), mask: `/${prefix}` })
      setRoot({
        cidr: `${b.network}/${b.prefix}`,
        network: b.network,
        prefix: b.prefix,
        first_host: b.first_host,
        last_host: b.last_host,
        usable_hosts: b.usable_hosts,
        children: [],
      })
      setSummary(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function showVlsm() {
    setError(null)
    const prefix = readPrefix()
    if (prefix === null) return
    const hosts = hostsText.split(/[\s,]+/).filter(Boolean).map(Number)
    if (hosts.length === 0 || hosts.some((h) => !Number.isInteger(h) || h < 1)) {
      setError('Host counts must be whole numbers of 1 or more, separated by commas')
      return
    }
    const labels = labelsText.split(',').map((s) => s.trim())
    setLoading(true)
    try {
      const b = await post('/api/tree/allocate', {
        base_ip: baseIp.trim(),
        base_prefix: prefix,
        hosts,
        labels,
      })
      setRoot(b.tree)
      setSummary(b.summary)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function handleNodeClick(path, node) {
    if (node.children.length > 0) {
      setRoot((r) => updateAt(r, path, (n) => ({ ...n, collapsed: !n.collapsed })))
      return
    }
    setError(null)
    try {
      const b = await post('/api/tree/split', { ip: node.network, prefix: node.prefix })
      const kids = b.children.map((c) => ({
        ...c,
        children: [],
        status: node.status === 'free' ? 'free' : undefined,
      }))
      setRoot((r) => updateAt(r, path, (n) => ({ ...n, children: kids, collapsed: false })))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="vlsm">
      <form className="input-form" onSubmit={startSplitting}>
        <div className="field field-wide">
          <label htmlFor="tree-labels">Names for each subnet (optional, same order as hosts)</label>
          <input id="tree-labels" value={labelsText} onChange={(e) => setLabelsText(e.target.value)} spellCheck={false} />
        </div>
        <button type="submit" disabled={loading}>Start splitting</button>
        <button type="button" className="btn-secondary" onClick={showVlsm} disabled={loading}>
          Show VLSM on tree
        </button>
      </form>

      {error && <p className="error-banner">{error}</p>}

      {root && (
        <>
          <div className="tree-legend">
            <span><i className="swatch tree-swatch-allocated" /> Allocated</span>
            <span><i className="swatch tree-swatch-free" /> Free</span>
            <span><i className="swatch tree-swatch-plain" /> Split or unassigned</span>
            <span className="tree-legend-tip">Click any block to split it into two halves. Click again to collapse.</span>
          </div>

          <ul className="tree-root">
            <TreeNode node={root} path={[]} onNodeClick={handleNodeClick} />
          </ul>

          {summary && (
            <p className="vlsm-summary">
              {summary.allocated_addresses} of {summary.total_addresses} addresses allocated,{' '}
              {summary.free_addresses} free. {summary.requested_hosts} hosts requested,{' '}
              {summary.wasted_hosts} unused inside the allocated blocks ({summary.utilization_percent}% of the
              base network actually needed).
            </p>
          )}
        </>
      )}
    </div>
  )
}