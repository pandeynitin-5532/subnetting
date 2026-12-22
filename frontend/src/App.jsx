import { useState } from 'react'
import './App.css'
import { API_BASE } from './config'
import HeaderPanel from './HeaderPanel'
import TreePanel from './TreePanel'
import ConverterPanel from './ConverterPanel'
import SupernetPanel from './SupernetPanel'
import Ipv6Panel from './Ipv6Panel'
import TopologyPanel from './TopologyPanel'

const TABS = [
  ['calc', 'subnet-calc'],
  ['vlsm', 'vlsm'],
  ['map', 'topology'],
  ['super', 'supernet'],
  ['v6', 'ipv6'],
  ['conv', 'convert'],
  ['hdr', 'header'],
]

function ipToBits(ip) {
  return ip
    .split('.')
    .map((octet) => parseInt(octet, 10).toString(2).padStart(8, '0'))
    .join('')
}

function ipToInt(ip) {
  return ip.split('.').reduce((acc, o) => ((acc << 8) | parseInt(o, 10)) >>> 0, 0)
}

function intToIp(n) {
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.')
}

function maskFromPrefix(p) {
  return p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0
}

function BitDiagram({ ip, prefix }) {
  const bits = ipToBits(ip)
  const octets = [0, 1, 2, 3].map((n) => bits.slice(n * 8, n * 8 + 8))
  return (
    <div className="bit-diagram" role="img" aria-label={`32-bit breakdown of ${ip}`}>
      <div className="octets">
        {octets.map((octet, o) => (
          <div className="octet" key={o}>
            {octet.split('').map((bit, j) => {
              const i = o * 8 + j
              return (
                <div key={i} className={`bit ${i < prefix ? 'bit-network' : 'bit-host'}`}>
                  <span className="bit-value">{bit}</span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className="bit-diagram-legend">
        <span><i className="swatch swatch-network" /> Network bits ({prefix})</span>
        <span><i className="swatch swatch-host" /> Host bits ({32 - prefix})</span>
      </div>
    </div>
  )
}

function ResultGrid({ data }) {
  const rows = [
    ['Network address', data.network],
    ['Broadcast address', data.broadcast],
    ['Subnet mask', data.mask],
    ['Wildcard mask', data.wildcard],
    ['First usable host', data.first_host],
    ['Last usable host', data.last_host],
    ['Usable hosts', data.usable_hosts],
    ['Total addresses', data.total_addresses],
    ['Class (legacy)', `${data.classful.class} — default /${data.classful.default_prefix ?? '—'}`],
  ]
  return (
    <dl className="result-grid">
      {rows.map(([label, value]) => (
        <div className="result-row" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ClassComparison({ data }) {
  const { prefix, classful } = data
  const def = classful.default_prefix

  if (def == null) {
    return (
      <div className="compare">
        <h2 className="compare-title">Classful vs classless</h2>
        <p className="compare-note">
          Class {classful.class} addresses have no default mask, so there is nothing to compare against.
        </p>
      </div>
    )
  }

  const classfulNet = intToIp((ipToInt(data.ip) & maskFromPrefix(def)) >>> 0)
  const classfulHosts = 2 ** (32 - def) - 2
  const diff = prefix - def

  let note
  if (diff > 0) {
    note = `Classless /${prefix} borrows ${diff} bit${diff > 1 ? 's' : ''} from the host part of the Class ${classful.class} network, splitting it into ${2 ** diff} subnets.`
  } else if (diff === 0) {
    note = 'The prefix equals the classful default, so both views give the same network.'
  } else {
    note = `Classless /${prefix} is shorter than the classful default, so this is a supernet (CIDR aggregation) covering ${2 ** -diff} classful networks.`
  }

  const rows = [
    ['Prefix', `/${def}`, `/${prefix}`],
    ['Network address', classfulNet, data.network],
    ['Usable hosts', classfulHosts, data.usable_hosts],
  ]

  return (
    <div className="compare">
      <h2 className="compare-title">Classful vs classless</h2>
      <div className="compare-grid">
        <span />
        <span className="compare-head">Classful (Class {classful.class})</span>
        <span className="compare-head">Classless (CIDR)</span>
        {rows.map(([label, a, b]) => (
          <div className="compare-row" key={label}>
            <span className="compare-label">{label}</span>
            <span className="compare-val">{a}</span>
            <span className="compare-val">{b}</span>
          </div>
        ))}
      </div>
      <p className="compare-note">{note}</p>
    </div>
  )
}

function VlsmPanel() {
  const [view, setView] = useState('table')
  const [baseIp, setBaseIp] = useState('192.168.1.0')
  const [basePrefix, setBasePrefix] = useState('24')
  const [hostsText, setHostsText] = useState('100, 50, 20, 10')
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (view !== 'table') return
    setError(null)

    const prefixText = basePrefix.trim().replace('/', '')
    const prefix = Number(prefixText)
    const hosts = hostsText.split(/[\s,]+/).filter(Boolean).map(Number)

    if (prefixText === '' || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      setError('Base prefix must be a whole number from 0 to 32')
      setPlan(null)
      return
    }
    if (hosts.length === 0 || hosts.some((h) => !Number.isInteger(h) || h < 1)) {
      setError('Host counts must be whole numbers of 1 or more, separated by commas')
      setPlan(null)
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/vlsm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_ip: baseIp.trim(), base_prefix: prefix, hosts }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Something went wrong')

      const baseTotal = 2 ** (32 - prefix)
      const baseNet = (ipToInt(baseIp.trim()) & maskFromPrefix(prefix)) >>> 0
      const allocations = [...body.allocations].sort(
        (a, b) => ipToInt(a.network) - ipToInt(b.network)
      )
      setPlan({ allocations, baseTotal, baseNet, prefix })
    } catch (err) {
      setError(err.message)
      setPlan(null)
    } finally {
      setLoading(false)
    }
  }

  const used = plan ? plan.allocations.reduce((sum, a) => sum + a.total_addresses, 0) : 0

  return (
    <section className="vlsm">
      <div className="section-head">
        <h2 className="section-title">VLSM allocation</h2>
        <div className="seg-toggle" role="tablist" aria-label="View">
          {['table', 'tree'].map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={view === v ? 'seg active' : 'seg'}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <form className="input-form" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="vlsm-ip">Base network</label>
          <input
            id="vlsm-ip"
            value={baseIp}
            onChange={(e) => setBaseIp(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="field field-narrow">
          <label htmlFor="vlsm-prefix">Prefix</label>
          <input
            id="vlsm-prefix"
            value={basePrefix}
            onChange={(e) => setBasePrefix(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="field field-wide">
          <label htmlFor="vlsm-hosts">Hosts needed per subnet (comma separated)</label>
          <input
            id="vlsm-hosts"
            value={hostsText}
            onChange={(e) => setHostsText(e.target.value)}
            placeholder="100, 50, 20, 10"
            spellCheck={false}
          />
        </div>
        {view === 'table' && (
          <button type="submit" disabled={loading}>
            {loading ? 'Allocating…' : 'Allocate'}
          </button>
        )}
      </form>

      {/* table view */}
      <div hidden={view !== 'table'} className="vlsm">
        {error && <p className="error-banner">{error}</p>}

        {plan && (
          <>
            <div className="compare">
              <h3 className="compare-title">Address space usage</h3>
              <div className="vlsm-strip">
                {plan.allocations.map((a, i) => {
                  const left = ((ipToInt(a.network) - plan.baseNet) / plan.baseTotal) * 100
                  const width = (a.total_addresses / plan.baseTotal) * 100
                  return (
                    <div
                      key={`${a.network}-${i}`}
                      className={`vlsm-seg vlsm-c${i % 5}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${a.network}/${a.prefix} (needs ${a.requested_hosts} hosts)`}
                    >
                      {width >= 10 ? `/${a.prefix}` : ''}
                    </div>
                  )
                })}
              </div>
              <p className="vlsm-summary">
                Using {used} of {plan.baseTotal} addresses in the base /{plan.prefix} (
                {((used / plan.baseTotal) * 100).toFixed(1)}%). The empty part of the bar is free space.
              </p>
            </div>

            <div className="vlsm-table-wrap">
              <table className="vlsm-table">
                <thead>
                  <tr>
                    <th>Needs</th>
                    <th>Subnet</th>
                    <th>Mask</th>
                    <th>Usable range</th>
                    <th>Usable</th>
                    <th>Wasted</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.allocations.map((a, i) => (
                    <tr key={`${a.network}-${i}`}>
                      <td>
                        <i className={`swatch vlsm-c${i % 5}`} />
                        {a.requested_hosts}
                      </td>
                      <td>{a.network}/{a.prefix}</td>
                      <td>{a.mask}</td>
                      <td>{a.first_host} – {a.last_host}</td>
                      <td>{a.usable_hosts}</td>
                      <td>{a.usable_hosts - a.requested_hosts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* tree view: hidden, not unmounted, so your splits survive a toggle */}
      <div hidden={view !== 'tree'}>
        <TreePanel baseIp={baseIp} basePrefix={basePrefix} hostsText={hostsText} />
      </div>
    </section>
  )
}

function App() {
  const [tab, setTab] = useState('calc')
  const [ip, setIp] = useState('192.168.10.130')
  const [mask, setMask] = useState('26')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/api/subnet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, mask: mask.startsWith('/') ? mask : `/${mask}` }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Something went wrong')
      setResult(body)
    } catch (err) {
      setError(err.message)
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

    return (
    <div className="shell">
      <div className="main">
        <div className="topbar">
          <div className="brand">
            <span className="brand-mark">S</span>
            <span className="brand-name">SUBNET</span>
          </div>
          <span className="topbar-tag">IPv4 / IPv6 toolkit</span>
        </div>

        <div className="page">
          <header className="hero">
            <p className="kicker">Subnetting visualizer</p>
            <h1>See the mask, not just the math.</h1>
            <p className="subtitle">
              Enter an IPv4 address and prefix. Every bit gets colored by what it decides.
            </p>
          </header>

          <div hidden={tab !== 'calc'}>
            <form className="input-form" onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="ip">IP address</label>
                <input
                  id="ip"
                  value={ip}
                  onChange={(e) => setIp(e.target.value)}
                  placeholder="192.168.10.130"
                  spellCheck={false}
                />
              </div>
              <div className="field field-narrow">
                <label htmlFor="mask">Prefix / mask</label>
                <input
                  id="mask"
                  value={mask}
                  onChange={(e) => setMask(e.target.value)}
                  placeholder="26 or 255.255.255.192"
                  spellCheck={false}
                />
              </div>
              <button type="submit" disabled={loading}>
                {loading ? 'Calculating…' : 'Calculate'}
              </button>
            </form>

            {error && <p className="error-banner">{error}</p>}

            {result && (
              <section className="results">
                <BitDiagram ip={result.ip} prefix={result.prefix} />
                <ResultGrid data={result} />
                <ClassComparison data={result} />
              </section>
            )}
          </div>

          <div hidden={tab !== 'vlsm'}><VlsmPanel /></div>
          <div hidden={tab !== 'super'}><SupernetPanel /></div>
          <div hidden={tab !== 'v6'}><Ipv6Panel /></div>
          <div hidden={tab !== 'conv'}><ConverterPanel /></div>
          <div hidden={tab !== 'hdr'}><HeaderPanel /></div>
          <div hidden={tab !== 'map'}><TopologyPanel /></div>
        </div>
      </div>

      <nav className="rail">
        <span className="rail-title">NAVIGATE</span>
        {TABS.map(([id, label], i) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'rail-item active' : 'rail-item'}
            onClick={() => setTab(id)}
          >
            <span className="rail-num">{String(i + 1).padStart(2, '0')}</span>
            <span className="rail-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export default App