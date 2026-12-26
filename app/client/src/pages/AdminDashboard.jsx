import { useState } from 'react';
import { api, formatDay, inr, num } from '../api.js';
import { useDistricts, useLoad } from '../hooks.js';

const count = (obj, key) => obj?.[key] ?? 0;

function Targets() {
  const { data, error, loading, reload } = useLoad(() => api.get('/admin/targets'), []);
  const districts = useDistricts();
  const [edit, setEdit] = useState({});
  const [newDistrict, setNewDistrict] = useState('');
  const [newTonnes, setNewTonnes] = useState('');
  const [msg, setMsg] = useState({ ok: '', err: '' });

  const save = async (district, value) => {
    setMsg({ ok: '', err: '' });
    try {
      await api.put(`/admin/targets/${encodeURIComponent(district)}`, { targetTonnes: Number(value) });
      setMsg({ ok: `Saved the target for ${district}.`, err: '' });
      setEdit((e) => { const { [district]: _drop, ...rest } = e; return rest; });
      reload();
    } catch (e) { setMsg({ ok: '', err: e.message }); }
  };

  const targets = data?.targets ?? [];
  const free = districts.filter((d) => !targets.some((t) => t.district === d.name));

  return (
    <section className="card stack" aria-labelledby="targets-h">
      <h2 id="targets-h">District collection targets</h2>
      <p className="muted small">Tonnes sold through the platform per calendar year. Reaching it unlocks the community profit share for that district.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {msg.err && <p className="alert" role="alert">{msg.err}</p>}
      {msg.ok && <p className="success" role="status">{msg.ok}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      {targets.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>District</th><th>State</th><th>Target (tonnes)</th><th><span className="sr-only">Save</span></th></tr></thead>
            <tbody>
              {targets.map((t) => {
                const v = edit[t.district] ?? t.targetTonnes;
                return (
                  <tr key={t.district}>
                    <td>{t.district}</td><td>{t.state}</td>
                    <td>
                      <label className="sr-only" htmlFor={`t-${t.district}`}>Target tonnes for {t.district}</label>
                      <input id={`t-${t.district}`} type="number" min="1" step="any" style={{ maxWidth: '9rem' }} value={v} onChange={(e) => setEdit({ ...edit, [t.district]: e.target.value })} />
                    </td>
                    <td><button className="btn btn-outline btn-sm" disabled={edit[t.district] == null || !(Number(v) > 0)} onClick={() => save(t.district, v)}>Save</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <form className="row gap wrap" onSubmit={(e) => { e.preventDefault(); save(newDistrict, newTonnes).then(() => { setNewDistrict(''); setNewTonnes(''); }); }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="nd">Add a district</label>
          <select id="nd" value={newDistrict} onChange={(e) => setNewDistrict(e.target.value)}>
            <option value="">Choose…</option>
            {free.map((d) => <option key={d.name} value={d.name}>{d.name}, {d.state}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="nt">Target (tonnes)</label>
          <input id="nt" type="number" min="1" step="any" value={newTonnes} onChange={(e) => setNewTonnes(e.target.value)} />
        </div>
        <button className="btn btn-primary" style={{ alignSelf: 'end' }} disabled={!newDistrict || !(Number(newTonnes) > 0)}>Add target</button>
      </form>
    </section>
  );
}

export default function AdminDashboard() {
  const { data: s, error, loading } = useLoad(() => api.get('/admin/summary'), []);
  return (
    <div className="stack">
      {error && <p className="alert" role="alert">{error}</p>}
      {loading && !s && <p className="muted">Loading…</p>}
      {s && (
        <>
          <div className="tiles">
            <div className="tile"><div className="big">{count(s.users, 'farmer')}</div><div className="label">farmers</div></div>
            <div className="tile"><div className="big">{count(s.users, 'buyer')}</div><div className="label">buyers</div></div>
            <div className="tile"><div className="big">{num(s.traded.tonnes)} t</div><div className="label">traded · {inr(s.traded.revenue)}</div></div>
          </div>
          <div className="steps">
            <section className="card">
              <h3>Listings</h3>
              <p>{count(s.listings, 'open')} open · {count(s.listings, 'sold_out')} sold out · {count(s.listings, 'closed')} closed</p>
            </section>
            <section className="card">
              <h3>Offers</h3>
              <p>{count(s.offers, 'pending')} pending · {count(s.offers, 'accepted')} accepted · {count(s.offers, 'rejected')} rejected · {count(s.offers, 'withdrawn')} withdrawn</p>
            </section>
            <section className="card">
              <h3>Fire data</h3>
              {s.detections.length === 0 && <p className="muted">No detections stored.</p>}
              {s.detections.map((d) => (
                <p key={d.source}>{d.source === 'firms' ? 'NASA FIRMS' : 'Sample'}: {num(d.n, 0)} detections, latest {formatDay(d.latest)}</p>
              ))}
              <p className="small muted">
                {s.firmsConfigured ? 'FIRMS_MAP_KEY is configured: real detections sync automatically.' : 'FIRMS_MAP_KEY is not set, so the map shows sample data.'}
              </p>
            </section>
          </div>
        </>
      )}
      <Targets />
    </div>
  );
}
