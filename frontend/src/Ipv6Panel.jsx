import { useState } from 'react'
import { API_BASE } from './config'

export default function Ipv6Panel() {
  const [network, setNetwork] = useState('2001:db8::/48')
  const [newPrefix, setNewPrefix] = useState('64')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  async function run(e) {
    e.preventDefault()
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/api/ipv6/subnet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ network: network.trim(), new_prefix: newPrefix.trim().replace('/', '') }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Something went wrong')
      setResult(body)
    } catch (err) {
      setError(err.message)
      setResult(null)
    }
  }

  return (
    <section className="vlsm">
      <h2 className="section-title">IPv6 subnetting</h2>
      <form className="input-form" onSubmit={run}>
        <div className="field field-wide">
          <label htmlFor="v6-net">IPv6 network</label>
          <input id="v6-net" value={network} onChange={(e) => setNetwork(e.target.value)} spellCheck={false} />
        </div>
        <div className="field field-narrow">
          <label htmlFor="v6-prefix">Split into /</label>
          <input id="v6-prefix" value={newPrefix} onChange={(e) => setNewPrefix(e.target.value)} spellCheck={false} />
        </div>
        <button type="submit">Split</button>
      </form>
      {error && <p className="error-banner">{error}</p>}
      {result && (
        <div className="conv-results">
          <div className="tree-meta">
            {result.network} → {Number(result.total_subnets).toLocaleString('en-US') === 'NaN' ? result.total_subnets : result.total_subnets} subnets of /{result.new_prefix},
            each with {result.addresses_per_subnet} addresses. Showing first {result.subnets.length}.
          </div>
          {result.subnets.map((s) => (
            <div key={s.cidr} className="tree-node conv-card">
              <strong className="tree-cidr">{s.cidr}</strong>
              <div className="tree-meta">{s.first} – {s.last}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}