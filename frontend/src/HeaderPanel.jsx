import { useState } from 'react'

const API_BASE = 'http://127.0.0.1:5000'

export default function HeaderPanel() {
  const [hex, setHex] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  async function loadSample() {
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/api/header/sample`)
      const body = await res.json()
      setHex(body.hex)
      setResult(null)
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${API_BASE}/api/header`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hex }),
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
      <h2 className="section-title">IPv4 header analyzer</h2>

      <form className="input-form" onSubmit={handleSubmit}>
        <div className="field field-wide">
          <label htmlFor="hdr-hex">Header bytes in hex (spaces allowed)</label>
          <input
            id="hdr-hex"
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            placeholder="45 00 00 14 d4 31 40 00 40 06 ..."
            spellCheck={false}
          />
        </div>
        <button type="submit" disabled={loading}>
          {loading ? 'Parsing…' : 'Analyze'}
        </button>
        <button type="button" className="btn-secondary" onClick={loadSample}>
          Load sample
        </button>
      </form>

      {error && <p className="error-banner">{error}</p>}

      {result && (
        <>
          <div className={`checksum-badge ${result.checksum_valid ? 'ok' : 'bad'}`}>
            {result.checksum_valid
              ? 'Checksum valid: header is intact'
              : 'Checksum INVALID: header was corrupted or edited'}
          </div>

          <div className="header-bar">
            {result.fields.map((f) => (
              <div
                key={f.name}
                className="header-cell"
                style={{ flexGrow: f.bits }}
                title={`${f.name}: ${f.bits} bits`}
              >
                <span className="header-cell-name">{f.name}</span>
                <span className="header-cell-value">{String(f.value)}</span>
              </div>
            ))}
          </div>

          <div className="vlsm-table-wrap">
            <table className="vlsm-table">
              <thead>
                <tr><th>Field</th><th>Bits</th><th>Value</th><th>Meaning</th></tr>
              </thead>
              <tbody>
                {result.fields.map((f) => (
                  <tr key={f.name}>
                    <td>{f.name}</td>
                    <td>{f.bits}</td>
                    <td>{String(f.value)}</td>
                    <td>{f.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}