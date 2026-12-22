import { useState } from 'react'
import { API_BASE } from './config'

export default function SupernetPanel() {
  const [text, setText] = useState('192.168.0.0/24\n192.168.1.0/24\n192.168.2.0/24\n192.168.3.0/24')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  async function run(e) {
    e.preventDefault()
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/api/supernet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ networks: text.split(/[\n,]+/) }),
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
      <h2 className="section-title">Supernetting</h2>
      <form className="input-form" onSubmit={run}>
        <div className="field field-wide">
          <label htmlFor="sn-nets">Networks (one per line)</label>
          <textarea id="sn-nets" rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </div>
        <button type="submit">Summarize</button>
      </form>
      {error && <p className="error-banner">{error}</p>}
      {result && (
        <div className="conv-results">
          <div className="tree-node conv-card tree-allocated">
            <div className="tree-top">
              <strong className="tree-cidr">{result.supernet}</strong>
              <span className="tree-pill">{result.exact ? 'Exact summary' : 'Smallest covering supernet'}</span>
            </div>
            <div className="tree-meta">
              Common bits ({result.prefix}): <span className="bits-hl">{result.common_bits || '(none)'}</span>
            </div>
            <div className="tree-meta">
              Covers {result.covered_addresses} of {result.supernet_addresses} addresses
              {result.extra_addresses > 0 && ` · ${result.extra_addresses} extra addresses would be advertised`}
            </div>
          </div>
          <div className="tree-meta">
            Minimal route set: {result.minimal.join(', ')}
          </div>
        </div>
      )}
    </section>
  )
}