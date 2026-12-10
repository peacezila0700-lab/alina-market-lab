import React, { useState } from 'react';
import D from './data.json';
import { 
  ShieldAlert, Activity, TrendingUp, AlertTriangle, CheckCircle2, 
  XCircle, Clock, Database, Terminal, Search, BarChart3, Lock, Sliders, Layers 
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'signals' | 'free_eas' | 'martingale' | 'experiments' | 'risk' | 'guide'>('dashboard');
  const [searchTerm, setSearchTerm] = useState('');
  const [assetClassFilter, setAssetClassFilter] = useState('ALL');

  const f = (x: number | null | undefined, n = 2) => x == null || isNaN(x) ? '—' : Number(x).toFixed(n);
  const cls = (x: number) => x > 0 ? 'text-[#2ecc71]' : (x < 0 ? 'text-[#ff5c5c]' : 'text-[#8b9bb0]');

  const filteredSnapshot = D.snapshot.filter(s => {
    const matchesSearch = s.symbol.toLowerCase().includes(searchTerm.toLowerCase()) || s.signals.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesClass = assetClassFilter === 'ALL' || s.class === assetClassFilter;
    return matchesSearch && matchesClass;
  });

  const assetClasses = ['ALL', ...Array.from(new Set(D.snapshot.map(s => s.class)))];

  return (
    <div className="min-h-screen bg-[#0b0f14] text-[#e6edf5] font-sans selection:bg-[#4da3ff]/30 selection:text-white">
      {/* Header */}
      <header className="border-b border-[#1e2a3a] bg-gradient-to-b from-[#111a26] to-[#0b0f14] px-6 py-5 sticky top-0 z-50 backdrop-blur-md bg-opacity-95">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                <Activity className="w-5 h-5 text-[#4da3ff]" />
                Alina Market Lab
              </h1>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#ff5c5c]/15 text-[#ff5c5c] border border-[#ff5c5c]/35 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" />
                {D.status}
              </span>
            </div>
            <p className="text-xs text-[#8b9bb0] mt-1">
              AI trade desk · ข้อมูลจริงจาก repo · อัปเดต {D.generated_utc}
            </p>
          </div>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-1.5 bg-[#0e1520] p-1.5 rounded-xl border border-[#1e2a3a]">
            {[
              { id: 'dashboard', label: 'ภาพรวม', icon: BarChart3 },
              { id: 'signals', label: '24 สินทรัพย์', icon: TrendingUp },
              { id: 'free_eas', label: 'ของฟรีจากเว็บ', icon: Database },
              { id: 'martingale', label: 'Martingale / Grid', icon: AlertTriangle },
              { id: 'experiments', label: 'ประวัติการทดลอง', icon: Layers },
              { id: 'risk', label: 'Risk Governor', icon: Lock },
              { id: 'guide', label: 'วิธีรัน EA', icon: Terminal },
            ].map(tab => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    activeTab === tab.id
                      ? 'bg-[#4da3ff] text-[#0b0f14] font-semibold shadow-md shadow-[#4da3ff]/20'
                      : 'text-[#8b9bb0] hover:text-white hover:bg-[#121924]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        {/* Warning Banner */}
        <div className="border-l-4 border-[#ff5c5c] bg-[#ff5c5c]/10 p-4 rounded-r-xl border border-[#1e2a3a] flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#ff5c5c] shrink-0 mt-0.5" />
          <div className="text-sm">
            <b className="text-white">อ่านก่อน:</b> ระบบนี้ยัง<span className="text-[#ff5c5c] font-semibold">ไม่มี edge ที่ผ่านการทดสอบ</span> ทุกกลยุทธ์ที่ทดสอบมา (168 เทสต์ + 6 การทดลอง pre-register) ล้มหรือไม่ผ่าน hold-out หน้านี้จึงเป็น <b className="text-white">กระดานข้อมูล + ตัวคุมความเสี่ยง</b> ไม่ใช่สัญญาณซื้อขาย ห้ามใช้เงินจริง
          </div>
        </div>

        {/* TAB 1: DASHBOARD OVERVIEW */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* 1. Market Snapshot Summary Cards */}
            <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg">
              <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider mb-4 flex items-center gap-2">
                <Activity className="w-4 h-4" /> 1. สถานะตลาดตอนนี้ (คำนวณสดจากข้อมูลในเครื่อง)
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg p-3.5">
                  <div className="text-xs text-[#8b9bb0]">สินทรัพย์ที่ติดตาม</div>
                  <div className="text-xl font-bold text-white mt-1">{D.snapshot.length} ตัว</div>
                </div>
                <div className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg p-3.5">
                  <div className="text-xs text-[#8b9bb0]">Vol เฉลี่ย (ann.)</div>
                  <div className="text-xl font-bold text-white mt-1">
                    {f(D.snapshot.reduce((a, s) => a + s.vol_ann_pct, 0) / D.snapshot.length, 1)}%
                  </div>
                </div>
                <div className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg p-3.5">
                  <div className="text-xs text-[#8b9bb0]">ตัวที่ breakout 55 วัน</div>
                  <div className="text-xl font-bold text-white mt-1">
                    {D.snapshot.filter(s => s.signals.includes('breakout')).length}
                  </div>
                </div>
                <div className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg p-3.5">
                  <div className="text-xs text-[#8b9bb0]">ตัวที่ z ≥ 2 (fade)</div>
                  <div className="text-xl font-bold text-white mt-1">
                    {D.snapshot.filter(s => Math.abs(s.z20) >= 2).length}
                  </div>
                </div>
                <div className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg p-3.5 col-span-2 md:col-span-1">
                  <div className="text-xs text-[#8b9bb0]">Experiments ที่ผ่าน</div>
                  <div className="text-xl font-bold text-[#ff5c5c] mt-1">0 / 6</div>
                </div>
              </div>
              <div className="text-xs text-[#8b9bb0] mt-3">
                risk weight = target vol 10% ÷ vol ของสินทรัพย์ (cap 3×) — เป็น <b className="text-white">ขนาดความเสี่ยง</b> ไม่ใช่คำแนะนำทิศทาง
              </div>
            </section>

            {/* Quick Preview Tables / Best Screen Tests */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg">
                <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider mb-4 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4" /> ทดสอบกลยุทธ์ที่ดีที่สุด (Screen Tests)
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#1e2a3a] text-[#8b9bb0]">
                        <th className="py-2 text-left">Instrument</th>
                        <th className="py-2 text-left">Rule</th>
                        <th className="py-2 text-right">Sharpe</th>
                        <th className="py-2 text-right">CAGR</th>
                        <th className="py-2 text-right">Null %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e2a3a]">
                      {D.best_screen_tests.slice(0, 6).map((t, i) => (
                        <tr key={i} className="hover:bg-[#4da3ff]/5">
                          <td className="py-2 font-bold text-white">{t.instrument}</td>
                          <td className="py-2 text-[#8b9bb0]"><code className="bg-[#0e1520] px-1.5 py-0.5 rounded">{t.rule}</code></td>
                          <td className="py-2 text-right font-mono font-semibold text-[#2ecc71]">{f(t.sharpe)}</td>
                          <td className="py-2 text-right font-mono">{f(t.cagr)}%</td>
                          <td className="py-2 text-right font-mono text-[#8b9bb0]">{t.null_pct != null ? `${t.null_pct}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg">
                <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Lock className="w-4 h-4" /> Risk Governor — พารามิเตอร์ควบคุม
                </h2>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="bg-[#0e1520] border border-[#1e2a3a] p-3 rounded-lg">
                    <div className="text-xs text-[#8b9bb0]">Target Vol (ต่อปี)</div>
                    <div className="text-lg font-bold text-white mt-1">{D.risk_governor.target_vol_ann_pct}%</div>
                  </div>
                  <div className="bg-[#0e1520] border border-[#1e2a3a] p-3 rounded-lg">
                    <div className="text-xs text-[#8b9bb0]">Max Risk ต่อไอเดีย</div>
                    <div className="text-lg font-bold text-white mt-1">{D.risk_governor.max_risk_per_idea_pct}%</div>
                  </div>
                  <div className="bg-[#0e1520] border border-[#1e2a3a] p-3 rounded-lg">
                    <div className="text-xs text-[#8b9bb0]">Max ขาดทุนต่อวัน</div>
                    <div className="text-lg font-bold text-white mt-1">{D.risk_governor.max_daily_loss_pct}%</div>
                  </div>
                  <div className="bg-[#0e1520] border border-[#1e2a3a] p-3 rounded-lg">
                    <div className="text-xs text-[#8b9bb0]">Stop เมื่อ Drawdown</div>
                    <div className="text-lg font-bold text-white mt-1">{D.risk_governor.max_total_drawdown_pct}%</div>
                  </div>
                </div>
                <div className="text-xs text-[#8b9bb0]">
                  <b>EA บล็อกตายตัว:</b> {D.risk_governor.never.map((x, i) => <code key={i} className="bg-[#0e1520] px-1 py-0.5 rounded mr-1 text-[#ff5c5c]">{x}</code>)}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: SIGNALS 24 ASSETS */}
        {activeTab === 'signals' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
                <TrendingUp className="w-4 h-4" /> 2. ตารางสัญญาณ 24 สินทรัพย์
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8b9bb0] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="ค้นหาสัญลักษณ์หรือสัญญาณ..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="bg-[#0e1520] border border-[#1e2a3a] rounded-lg pl-9 pr-4 py-1.5 text-xs text-white focus:outline-none focus:border-[#4da3ff]"
                  />
                </div>
                <div className="flex gap-1 bg-[#0e1520] p-1 rounded-lg border border-[#1e2a3a]">
                  {assetClasses.map(clsName => (
                    <button
                      key={clsName}
                      onClick={() => setAssetClassFilter(clsName)}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                        assetClassFilter === clsName ? 'bg-[#4da3ff] text-[#0b0f14]' : 'text-[#8b9bb0] hover:text-white'
                      }`}
                    >
                      {clsName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1e2a3a] text-[#8b9bb0]">
                    <th className="py-2.5 px-3 text-left">Symbol</th>
                    <th className="py-2.5 px-3 text-left">Class</th>
                    <th className="py-2.5 px-3 text-right">Close</th>
                    <th className="py-2.5 px-3 text-right">Vol %</th>
                    <th className="py-2.5 px-3 text-right">12m %</th>
                    <th className="py-2.5 px-3 text-right">z20</th>
                    <th className="py-2.5 px-3 text-right">Risk %</th>
                    <th className="py-2.5 px-3 text-left">สัญญาณ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2a3a]">
                  {filteredSnapshot.map((s, idx) => (
                    <tr key={idx} className="hover:bg-[#4da3ff]/5 transition-colors">
                      <td className="py-2.5 px-3 font-bold text-white">{s.symbol}</td>
                      <td className="py-2.5 px-3 text-[#8b9bb0]">{s.class}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{s.close}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{f(s.vol_ann_pct, 1)}%</td>
                      <td className={`py-2.5 px-3 text-right font-mono font-semibold ${cls(s.mom_12m_pct)}`}>
                        {f(s.mom_12m_pct, 1)}%
                      </td>
                      <td className={`py-2.5 px-3 text-right font-mono font-semibold ${cls(Math.abs(s.z20) >= 2 ? -s.z20 : 0)}`}>
                        {f(s.z20, 2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#4da3ff] font-bold">{f(s.risk_weight_pct, 0)}%</td>
                      <td className="py-2.5 px-3 text-[#8b9bb0]">{s.signals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 3: FREE EA FAMILIES */}
        {activeTab === 'free_eas' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-4">
            <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
              <Database className="w-4 h-4" /> 3. ของฟรีจากเว็บ (332 แหล่ง) — ทดสอบแล้วได้อะไร
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1e2a3a] text-[#8b9bb0]">
                    <th className="py-2.5 px-3 text-left">Family</th>
                    <th className="py-2.5 px-3 text-right">n</th>
                    <th className="py-2.5 px-3 text-right">Median Sharpe</th>
                    <th className="py-2.5 px-3 text-right">Best Sharpe</th>
                    <th className="py-2.5 px-3 text-right">% Positive</th>
                    <th className="py-2.5 px-3 text-right">ชนะ null (≥95)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2a3a]">
                  {D.free_ea_families.map((r, i) => (
                    <tr key={i} className="hover:bg-[#4da3ff]/5">
                      <td className="py-2.5 px-3 font-bold text-white">{r.family}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#8b9bb0]">{r.n}</td>
                      <td className={`py-2.5 px-3 text-right font-mono font-semibold ${cls(r.median_sharpe)}`}>
                        {f(r.median_sharpe)}
                      </td>
                      <td className={`py-2.5 px-3 text-right font-mono font-semibold ${cls(r.best_sharpe)}`}>
                        {f(r.best_sharpe)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{f(r.pct_positive, 1)}%</td>
                      <td className="py-2.5 px-3 text-right font-mono">{r.pass_null95}/{r.n}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-[#8b9bb0] bg-[#0e1520] p-3 rounded-lg border border-[#1e2a3a]">
              ทุกตระกูลมี median Sharpe ≈ 0 ยกเว้น Supertrend ที่ติดลบหนัก — &quot;ของฟรี&quot; ไม่ได้แย่เพราะโค้ดไม่ดี แต่เพราะ <b className="text-white">ไอเดียข้างในไม่มี edge</b>
            </div>
          </section>
        )}

        {/* TAB 4: MARTINGALE / GRID */}
        {activeTab === 'martingale' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-4">
            <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#ff5c5c]" /> 4. Martingale / Grid — สิ่งที่แจกฟรีเยอะที่สุด และมันทำอะไรกับบัญชี
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1e2a3a] text-[#8b9bb0]">
                    <th className="py-2.5 px-3 text-left">Symbol</th>
                    <th className="py-2.5 px-3 text-right">Final Equity (เริ่ม 1.00)</th>
                    <th className="py-2.5 px-3 text-left">ผลลัพธ์</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2a3a]">
                  {D.martingale.map((r, i) => (
                    <tr key={i} className="hover:bg-[#4da3ff]/5">
                      <td className="py-2.5 px-3 font-bold text-white">{r.instrument}</td>
                      <td className={`py-2.5 px-3 text-right font-mono font-semibold ${cls(r.final_equity - 1)}`}>
                        {f(r.final_equity, 3)}
                      </td>
                      <td className="py-2.5 px-3">
                        {r.wiped ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#ff5c5c]/15 text-[#ff5c5c] border border-[#ff5c5c]/35">
                            WIPED (index {r.wiped_date_index})
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#ffb020]/15 text-[#ffb020] border border-[#ffb020]/35">
                            รอด
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-[#ff5c5c] bg-[#ff5c5c]/10 p-3 rounded-lg border border-[#ff5c5c]/35">
              ทุกสินทรัพย์ที่ทดสอบ = <b className="text-white">บัญชีถูกกวาด (wiped)</b> ไม่ใช่เรื่องบังเอิญ — lot doubling ทำให้การขาดทุนครั้งเดียวมีขนาดเท่าทุกกำไรที่สะสมมา
            </div>
          </section>
        )}

        {/* TAB 5: EXPERIMENTS */}
        {activeTab === 'experiments' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-4">
            <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4" /> 5. ประวัติการทดลอง (ทั้งหมดถูกบันทึกและ push ขึ้น GitHub)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1e2a3a] text-[#8b9bb0]">
                    <th className="py-2.5 px-3 text-left">ID</th>
                    <th className="py-2.5 px-3 text-left">ทดสอบอะไร</th>
                    <th className="py-2.5 px-3 text-left">ผลลัพธ์</th>
                    <th className="py-2.5 px-3 text-left">รายละเอียด / ตัวเลข</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2a3a]">
                  {D.experiments.map((x, i) => {
                    const isRejected = x.result === 'REJECTED';
                    const isCond = x.result === 'CONDITIONAL';
                    return (
                      <tr key={i} className="hover:bg-[#4da3ff]/5">
                        <td className="py-2.5 px-3 font-mono font-bold text-white"><code>{x.id}</code></td>
                        <td className="py-2.5 px-3 text-white">{x.what}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold border ${
                            isRejected ? 'bg-[#ff5c5c]/15 text-[#ff5c5c] border-[#ff5c5c]/35' :
                            isCond ? 'bg-[#ffb020]/15 text-[#ffb020] border-[#ffb020]/35' :
                            'bg-[#2ecc71]/15 text-[#2ecc71] border-[#2ecc71]/35'
                          }`}>
                            {x.result}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#8b9bb0] font-mono">{x.detail}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 6: RISK GOVERNOR */}
        {activeTab === 'risk' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-6">
            <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
              <Lock className="w-4 h-4" /> 6. Risk Governor — ค่าที่ EA บังคับใช้
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-[#0e1520] border border-[#1e2a3a] p-4 rounded-xl">
                <div className="text-xs text-[#8b9bb0]">Target Vol ต่อปี</div>
                <div className="text-2xl font-bold text-white mt-1">{D.risk_governor.target_vol_ann_pct}%</div>
              </div>
              <div className="bg-[#0e1520] border border-[#1e2a3a] p-4 rounded-xl">
                <div className="text-xs text-[#8b9bb0]">เสี่ยงสูงสุดต่อไอเดีย</div>
                <div className="text-2xl font-bold text-white mt-1">{D.risk_governor.max_risk_per_idea_pct}%</div>
              </div>
              <div className="bg-[#0e1520] border border-[#1e2a3a] p-4 rounded-xl">
                <div className="text-xs text-[#8b9bb0]">ขาดทุนได้สูงสุดต่อวัน</div>
                <div className="text-2xl font-bold text-white mt-1">{D.risk_governor.max_daily_loss_pct}%</div>
              </div>
              <div className="bg-[#0e1520] border border-[#1e2a3a] p-4 rounded-xl">
                <div className="text-xs text-[#8b9bb0]">หยุดเมื่อ Drawdown</div>
                <div className="text-2xl font-bold text-white mt-1">{D.risk_governor.max_total_drawdown_pct}%</div>
              </div>
            </div>

            <div className="bg-[#0e1520] border border-[#1e2a3a] p-5 rounded-xl space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#ff5c5c]">กฎเหล็กที่ EA บล็อกตายตัว (Never Allow)</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {D.risk_governor.never.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-[#121924] border border-[#1e2a3a] p-3 rounded-lg text-xs text-white">
                    <XCircle className="w-4 h-4 text-[#ff5c5c] shrink-0" />
                    <code>{rule}</code>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 7: GUIDE / HOW TO RUN */}
        {activeTab === 'guide' && (
          <section className="bg-[#121924] border border-[#1e2a3a] rounded-xl p-5 shadow-lg space-y-4">
            <h2 className="text-sm font-semibold text-[#4da3ff] uppercase tracking-wider flex items-center gap-2">
              <Terminal className="w-4 h-4" /> 7. วิธีรัน
            </h2>
            <ul className="list-disc list-inside space-y-2 text-xs text-[#8b9bb0] leading-relaxed">
              <li>เปิด MT5 → <code>File ▸ Open Data Folder</code> → <code>MQL5/Experts/</code> → วาง <code>AlinaRiskGovernor.mq5</code></li>
              <li>F4 เปิด MetaEditor → กด <b className="text-white">F7</b> compile → กลับ MT5 กด Refresh ที่ Navigator</li>
              <li>ลาก EA ลงกราฟ <b className="text-white">บัญชี DEMO เท่านั้น</b> → ตั้ง <code>InpMode = PAPER</code> เพื่อทดสอบโดยไม่ส่งคำสั่งจริง</li>
              <li>เปลี่ยนเป็น <code>LIVE_SAFE</code> ได้เมื่อผ่าน demo ต่อเนื่อง ≥ 3 เดือน และมี log ครบ</li>
            </ul>
            <div className="bg-[#0e1520] p-4 rounded-xl border border-[#1e2a3a] text-xs text-[#8b9bb0]">
              EA นี้ไม่ใส่กลยุทธ์ที่ &quot;ชนะ&quot; เพราะยังไม่มี — มันใส่ <b className="text-white">วินัยความเสี่ยง</b> ที่ทดสอบแล้วว่าจำเป็น
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
