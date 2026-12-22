import { useState } from 'react'

const API_BASE = 'http://127.0.0.1:5000'

export default function ConverterPanel() {
  const [address, setAddress] = useState('192.168.1.1')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  async function convert(e) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/ipconvert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }),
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
    <section className="vlsm">
      <h2 className="section-title">IPv4 ↔ IPv6 converter</h2>

      <form className="input-form" onSubmit={convert}>
        <div className="field field-wide">
          <label htmlFor="conv-addr">IPv4 or IPv6 address</label>
          <input id="conv-addr" value={address} onChange={(e) => setAddress(e.target.value)} spellCheck={false} />
        </div>
        <button type="submit" disabled={loading}>Convert</button>
      </form>

      {error && <p className="error-banner">{error}</p>}

      {result?.version === 4 && (
        <div className="conv-results">
          <div className="tree-meta">Binary: {result.binary} · Hex: {result.hex}</div>
          {result.conversions.map((c) => (
            <div key={c.name} className="tree-node conv-card">
              <div className="tree-top">
                <strong className="tree-cidr">{c.compressed}</strong>
                <span className="tree-pill">{c.name}</span>
              </div>
              <div className="tree-meta">{c.expanded}</div>
              <div className="tree-hint">{c.note}</div>
            </div>
          ))}
        </div>
      )}

      {result?.version === 6 && (
        <div className="conv-results">
          <div className="tree-node conv-card">
            <div className="tree-top">
              <strong className="tree-cidr">{result.compressed}</strong>
              <span className="tree-pill">{result.type}</span>
            </div>
            <div className="tree-meta">Expanded: {result.expanded}</div>
            <div className="tree-meta">Binary: {result.binary}</div>
            {result.embedded_ipv4 && (
              <div className="tree-meta">Embedded IPv4: <strong>{result.embedded_ipv4}</strong></div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}