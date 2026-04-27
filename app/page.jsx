'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Gauge,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Target,
  Timer,
  Sun,
  TrendingDown,
  Wifi,
  WifiOff
} from 'lucide-react';
import { buildDefaultCricketContext, calculateCricketProjection, SAFE_THRESHOLD } from './lib/cricketModel';

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor }
];

const TIME_WINDOW_OPTIONS = [
  { value: '1', label: 'Next 24h' },
  { value: '3', label: 'Next 3 days' },
  { value: '7', label: 'Next 7 days' },
  { value: '14', label: 'Next 14 days' }
];

function getSystemTheme() {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function ThemeSwitcher({ preference, resolvedTheme, onChange }) {
  return (
    <div className="themeSwitcher" aria-label="Theme selector">
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            className={`themeBtn ${active ? 'active' : ''}`}
            onClick={() => onChange(option.value)}
            title={option.value === 'system' ? `Sync with browser theme (${resolvedTheme})` : `Use ${option.label.toLowerCase()} theme`}
          >
            <Icon size={15} />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}


const demoMatches = [
  {
    id: 'demo-cricket-1',
    sport: 'Cricket',
    league: 'Women ODI',
    match: 'South Africa Women vs West Indies Women',
    status: 'Demo',
    startTime: 'Today, 2:30 PM',
    venue: 'Basin Reserve, Wellington',
    source: 'Demo model data',
    research: [
      'Seam-friendly venue profile makes first innings totals more controlled.',
      'Current scoring tempo and wickets in hand favour totals/unders over win-line markets.',
      'Model only recommends the market if calibrated probability stays at or above 70%.'
    ],
    markets: [
      { market: 'Total Runs', outcome: 'Under 277.5', point: 277.5, probability: 74, bestOdds: '1.62', safe: true, status: 'Still Safe', reasoning: 'Projected score remains below line; required acceleration is high for the remaining overs.' },
      { market: 'Match Winner', outcome: 'South Africa Women', probability: 66, bestOdds: '1.51', safe: false, status: 'No Safe Bet', reasoning: 'Team is favoured but not enough to clear the 70% discipline threshold.' }
    ],
    cricketContext: {
      score: 184,
      wickets: 4,
      overs: '36.0',
      line: 277.5,
      outcomeType: 'Under',
      format: 'ODI',
      maxOvers: 50,
      venue: 'Basin Reserve, Wellington'
    }
  },
  {
    id: 'demo-cricket-2',
    sport: 'Cricket',
    league: 'T20 International',
    match: 'Pakistan vs New Zealand',
    status: 'Demo',
    startTime: 'Friday, 6:00 PM',
    venue: 'Gaddafi Stadium, Lahore',
    source: 'Demo model data',
    research: [
      'Batting-friendly venue and dew can push totals upward after sunset.',
      'Powerplay and first-over markets are high variance and usually skipped.',
      'Totals require live score, wickets, and phase context before being called safe.'
    ],
    markets: [
      { market: 'Total Runs', outcome: 'Over 164.5', point: 164.5, probability: 67, bestOdds: '1.88', safe: false, status: 'Borderline', reasoning: 'Venue supports runs, but pre-toss uncertainty keeps this below the 70% safe rule.' },
      { market: 'Powerplay Runs', outcome: 'Over 47.5', point: 47.5, probability: 56, bestOdds: '1.83', safe: false, status: 'No Safe Bet', reasoning: 'Early-over variance is too high for safe classification.' }
    ],
    cricketContext: {
      score: 82,
      wickets: 3,
      overs: '10.0',
      line: 164.5,
      outcomeType: 'Over',
      format: 'T20',
      maxOvers: 20,
      venue: 'Gaddafi Stadium, Lahore'
    }
  },
  {
    id: 'demo-tennis-1',
    sport: 'Tennis',
    league: 'ATP',
    match: 'Casper Ruud vs Roberto Bautista Agut',
    status: 'Demo',
    startTime: 'Today, 7:00 PM',
    venue: 'Outdoor Clay Court',
    source: 'Demo model data',
    research: [
      'Clay-court profile and rally tolerance favour Ruud.',
      'Totals are more uncertain because Bautista Agut can stretch sets.',
      'Match winner crosses 70%, while set betting stays under the model threshold.'
    ],
    markets: [
      { market: 'Match Winner', outcome: 'Casper Ruud', probability: 72, bestOdds: '1.42', safe: true, status: 'Still Safe', reasoning: 'Surface fit and matchup style keep Ruud narrowly above the safe threshold.' },
      { market: 'Total Games', outcome: 'Under 22.5', probability: 64, bestOdds: '1.88', safe: false, status: 'No Safe Bet', reasoning: 'Potential long rallies and one tight set keep this below 70%.' }
    ]
  }
];

function probabilityClass(probability) {
  if (probability >= SAFE_THRESHOLD) return 'prob safe';
  if (probability >= 65) return 'prob mid';
  return 'prob low';
}

function statusClass(status) {
  if (status === 'Still Safe') return 'statusGood';
  if (status === 'Borderline') return 'statusWarn';
  if (status === 'Getting Dangerous' || status === 'Likely Loss') return 'statusBad';
  return 'statusNeutral';
}

function bestMarket(match) {
  return [...(match.markets || [])].sort((a, b) => b.probability - a.probability)[0] || null;
}

function safeMarketCount(match) {
  return (match.markets || []).filter((m) => m.probability >= SAFE_THRESHOLD).length;
}

function MatchCard({ match, active, onClick }) {
  const best = bestMarket(match);
  const safeCount = safeMarketCount(match);

  return (
    <button onClick={() => onClick(match)} className={`card ${active ? 'active' : ''}`}>
      <div className="cardTop">
        <div>
          <div className="tags">
            <span className="tag">{match.sport}</span>
            <span className={`tag ${match.status === 'Live' ? 'liveTag' : ''}`}>{match.status}</span>
          </div>
          <h3>{match.match}</h3>
          <div className="muted">{match.league} • {match.startTime}</div>
        </div>
        {best && <div className={probabilityClass(best.probability)}>{best.probability}%</div>}
      </div>

      {best && (
        <div className="bestBox">
          <small>Best market</small>
          <b>{best.market}: {best.outcome}</b>
          <div className="muted">Best odds: {best.bestOdds || 'N/A'}</div>
          <span className={`miniStatus ${statusClass(best.status)}`}>{best.status}</span>
        </div>
      )}

      <div className={`safeLine ${safeCount > 0 ? 'safe' : 'skip'}`}>
        {safeCount > 0 ? <ShieldCheck size={17} /> : <AlertTriangle size={17} />}
        {safeCount > 0 ? `${safeCount} safe market${safeCount > 1 ? 's' : ''}` : 'No safe bet recommended'}
      </div>
    </button>
  );
}

function Metric({ icon, label, value, sub }) {
  return (
    <div className="metric">
      <div className="metricIcon">{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

function CricketLiveLab({ match, onApply }) {
  const [inputs, setInputs] = useState(() => match.cricketContext || buildDefaultCricketContext(match));

  useEffect(() => {
    setInputs(match.cricketContext || buildDefaultCricketContext(match));
  }, [match?.id]);

  const projection = useMemo(() => calculateCricketProjection({ ...inputs, venue: inputs.venue || match.venue, league: match.league, match: match.match }), [inputs, match]);

  function update(name, value) {
    setInputs((prev) => ({ ...prev, [name]: value }));
  }

  return (
    <div className="cricketLab">
      <div className="labHeader">
        <div>
          <h3><BarChart3 size={20} /> Cricket Live Model Lab</h3>
          <p>Enter live score data to recalculate totals/unders probability, milestones, and safety status.</p>
        </div>
        <span className={`bigStatus ${statusClass(projection.status)}`}>{projection.status}</span>
      </div>

      <div className="labGrid">
        <label>Score<input type="number" value={inputs.score} onChange={(e) => update('score', e.target.value)} /></label>
        <label>Overs<input value={inputs.overs} onChange={(e) => update('overs', e.target.value)} placeholder="36.0" /></label>
        <label>Wickets<input type="number" min="0" max="10" value={inputs.wickets} onChange={(e) => update('wickets', e.target.value)} /></label>
        <label>Total Line<input type="number" step="0.5" value={inputs.line} onChange={(e) => update('line', e.target.value)} /></label>
        <label>Outcome<select value={inputs.outcomeType} onChange={(e) => update('outcomeType', e.target.value)}><option>Under</option><option>Over</option></select></label>
        <label>Max Overs<select value={inputs.maxOvers} onChange={(e) => update('maxOvers', e.target.value)}><option value="20">20 - T20</option><option value="50">50 - ODI</option></select></label>
        <label>Recent RPO optional<input type="number" step="0.1" value={inputs.recentRpo || ''} onChange={(e) => update('recentRpo', e.target.value)} placeholder="Last 5 overs RPO" /></label>
        <label>Venue<input value={inputs.venue || match.venue || ''} onChange={(e) => update('venue', e.target.value)} /></label>
      </div>

      <div className="metricsGrid">
        <Metric icon={<Target size={18} />} label="Projection" value={projection.projectedScore} sub={`${projection.outcomeType} ${projection.line}`} />
        <Metric icon={<ShieldCheck size={18} />} label="Live Probability" value={`${projection.probability}%`} sub={projection.safe ? 'Safe ≥70%' : 'Below threshold'} />
        <Metric icon={<Gauge size={18} />} label="Req. Rate To Beat Line" value={`${projection.requiredRateToBeatLine} RPO`} sub={`Model remaining: ${projection.adjustedRemainingRpo} RPO`} />
        <Metric icon={<Timer size={18} />} label="Overs Left" value={projection.oversLeft} sub={`Line crossed around ${projection.projectedLineCrossOver}`} />
      </div>

      <div className="labColumns">
        <div className="miniPanel">
          <h4>Dynamic milestones</h4>
          {projection.milestones.length ? projection.milestones.map((item) => (
            <div className="milestone" key={item.over}><span>{item.over} overs</span><b>~{item.projectedScore}</b></div>
          )) : <p className="muted">No future milestones left.</p>}
        </div>
        <div className="miniPanel">
          <h4>Pitch / venue profile</h4>
          <p><b>{projection.venueProfile.label}</b></p>
          <p className="muted">{projection.venueProfile.scoring}</p>
          <p className="reason">{projection.venueProfile.notes}</p>
        </div>
        <div className="miniPanel">
          <h4>Danger signals</h4>
          {projection.dangerSignals.length ? projection.dangerSignals.map((item, index) => (
            <div className="dangerSignal" key={index}><TrendingDown size={15} /> {item}</div>
          )) : <p className="muted">No major danger signal from current inputs.</p>}
        </div>
      </div>

      <div className="labReason"><b>Live reasoning:</b> {projection.reasoning}</div>
      <button className="applyBtn" onClick={() => onApply(projection, inputs)}><RefreshCw size={16} /> Apply this live cricket projection to probability table</button>
    </div>
  );
}

export default function Home() {
  const [matches, setMatches] = useState(demoMatches);
  const [selected, setSelected] = useState(demoMatches[0]);
  const [query, setQuery] = useState('');
  const [sport, setSport] = useState('All');
  const [safeOnly, setSafeOnly] = useState(true);
  const [timeWindow, setTimeWindow] = useState('7');
  const [loading, setLoading] = useState(false);
  const [liveStatus, setLiveStatus] = useState('Demo mode');
  const [error, setError] = useState('');
  const [themePreference, setThemePreference] = useState('system');
  const [resolvedTheme, setResolvedTheme] = useState('light');

  useEffect(() => {
    const savedPreference = window.localStorage.getItem('safebet-theme-preference') || 'system';
    setThemePreference(savedPreference);
  }, []);

  useEffect(() => {
    const applyTheme = () => {
      const nextTheme = themePreference === 'system' ? getSystemTheme() : themePreference;
      document.documentElement.dataset.theme = nextTheme;
      document.documentElement.style.colorScheme = nextTheme;
      setResolvedTheme(nextTheme);
      window.localStorage.setItem('safebet-theme-preference', themePreference);
    };

    applyTheme();

    if (themePreference !== 'system') return undefined;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [themePreference]);

  async function fetchLiveMatches() {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`/api/matches?daysAhead=${encodeURIComponent(timeWindow)}`, { cache: 'no-store' });
      const data = await response.json();

      if (!response.ok) throw new Error(data?.error || 'Live API route failed');
      if (!Array.isArray(data.matches) || data.matches.length === 0) {
        const diagnosticText = data?.diagnostics
          ? ` Scanned ${data.diagnostics.selectedSportsCount || 0} sports in the selected window. ${data.diagnostics.hint || ''}`
          : '';
        throw new Error(`No live matches returned.${diagnosticText}`);
      }

      setMatches(data.matches);
      setSelected(data.matches[0]);
      setLiveStatus(data.source || 'Live odds API connected');
    } catch (err) {
      setMatches(demoMatches);
      setSelected(demoMatches[0]);
      setLiveStatus('Demo mode');
      setError(`${err.message}. The app is showing demo data until your API key is added or live sports are available.`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchLiveMatches();
  }, [timeWindow]);

  function applyCricketProjection(projection, inputs) {
    const liveMarket = {
      market: 'Cricket Live Total Model',
      outcome: `${projection.outcomeType} ${projection.line}`,
      point: projection.line,
      probability: projection.probability,
      bestOdds: 'N/A',
      safe: projection.safe,
      status: projection.status,
      reasoning: projection.reasoning
    };

    setMatches((prev) => prev.map((match) => {
      if (match.id !== selected.id) return match;
      const existingMarkets = (match.markets || []).filter((market) => market.market !== 'Cricket Live Total Model');
      return { ...match, cricketContext: inputs, markets: [liveMarket, ...existingMarkets] };
    }));

    setSelected((prev) => {
      const existingMarkets = (prev.markets || []).filter((market) => market.market !== 'Cricket Live Total Model');
      return { ...prev, cricketContext: inputs, markets: [liveMarket, ...existingMarkets] };
    });
  }

  const sports = ['All', ...Array.from(new Set(matches.map((m) => m.sport)))];

  const filtered = useMemo(() => {
    return matches
      .filter((m) => {
        const queryMatch = `${m.match} ${m.sport} ${m.league} ${m.venue}`.toLowerCase().includes(query.toLowerCase());
        const sportMatch = sport === 'All' || m.sport === sport;
        const safeMatch = !safeOnly || safeMarketCount(m) > 0;
        return queryMatch && sportMatch && safeMatch;
      })
      .sort((a, b) => {
        const aTime = new Date(a.commenceTimeUtc || 0).getTime();
        const bTime = new Date(b.commenceTimeUtc || 0).getTime();
        if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return aTime - bTime;
        return (bestMarket(b)?.probability || 0) - (bestMarket(a)?.probability || 0);
      });
  }, [matches, query, sport, safeOnly]);

  const totalSafeMarkets = matches.flatMap((m) => m.markets || []).filter((m) => m.probability >= SAFE_THRESHOLD).length;
  const skippedMatches = matches.filter((m) => safeMarketCount(m) === 0).length;
  const isLive = liveStatus !== 'Demo mode';
  const selectedSafe = safeMarketCount(selected) > 0;

  return (
    <main className="app">
      <div className="shell">
        <section className="hero">
          <div>
            <div className="badge"><ShieldCheck size={16} /> 70%+ disciplined prediction model</div>
            <h1>SafeBet IQ Live</h1>
            <p>
              Educational prediction dashboard that fetches only near-term upcoming/live odds, converts market consensus into probability, and adds a cricket live-analysis engine for totals, unders, overs, milestones, and danger status.
            </p>
            <div className="heroActions">
              <button className="primaryBtn" onClick={fetchLiveMatches}>
                <RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh live feed
              </button>
              <span className={`statusPill ${isLive ? 'statusLive' : 'statusDemo'}`}>
                {isLive ? <Wifi size={16} /> : <WifiOff size={16} />}
                {liveStatus}
              </span>
              <ThemeSwitcher preference={themePreference} resolvedTheme={resolvedTheme} onChange={setThemePreference} />
            </div>
          </div>
          <div className="stats">
            <div className="stat"><span>Safe Markets</span><strong className="green">{totalSafeMarkets}</strong></div>
            <div className="stat"><span>Skipped Matches</span><strong className="amber">{skippedMatches}</strong></div>
            <div className="stat"><span>Threshold</span><strong>70%</strong></div>
            <div className="stat"><span>Match Window</span><strong>{TIME_WINDOW_OPTIONS.find((item) => item.value === timeWindow)?.label.replace('Next ', '') || '7 days'}</strong></div>
          </div>
        </section>

        {error && <div className="warning"><AlertTriangle size={16} /> {error}</div>}

        <section className="grid">
          <aside>
            <div className="panel">
              <div className="panelTitle"><Database size={17} /> Scanner Controls</div>
              <div className="search">
                <Search size={17} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search match, sport, venue..." />
              </div>
              <div className="controls">
                <select value={sport} onChange={(e) => setSport(e.target.value)}>
                  {sports.map((item) => <option key={item}>{item}</option>)}
                </select>
                <select value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} title="Only fetch matches inside this upcoming window">
                  {TIME_WINDOW_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
                <button className={`toggleBtn ${safeOnly ? 'active' : ''}`} onClick={() => setSafeOnly(!safeOnly)}>
                  {safeOnly ? 'Safe Only' : 'All Matches'}
                </button>
              </div>
              <p className="windowNote">API fetch is restricted to this date range, so far-future matches like September will not appear unless you choose a longer window.</p>
            </div>

            <div className="list">
              {filtered.map((match) => (
                <MatchCard key={match.id} match={match} active={selected?.id === match.id} onClick={setSelected} />
              ))}
              {filtered.length === 0 && (
                <div className="empty">
                  <AlertTriangle size={34} color="#d97706" />
                  <h3>No safe markets found</h3>
                  <p className="muted">This is correct behaviour. The model should skip weak spots.</p>
                </div>
              )}
            </div>
          </aside>

          <section className="details">
            <div className="detailTop">
              <div>
                <div className="muted"><b>{selected?.sport}</b> • {selected?.league}</div>
                <h2>{selected?.match}</h2>
                <div className="muted">{selected?.venue} • {selected?.startTime}</div>
                <div className="muted">Source: {selected?.source || liveStatus}</div>
              </div>
              <div className="reco">
                <small>Recommendation</small>
                <strong>{selectedSafe ? <ShieldCheck size={19} color="#34d399" /> : <AlertTriangle size={19} color="#fbbf24" />} {selectedSafe ? 'Safe market found' : 'No safe bet recommended'}</strong>
              </div>
            </div>

            <div className="summary">
              <h3><Activity size={20} /> Research / Model Summary</h3>
              {(selected?.research || ['Live odds connected. Add sport-specific stats APIs for deeper pitch, form, weather, and H2H modelling.']).map((item, index) => (
                <div className="summaryItem" key={index}><CheckCircle2 size={17} /> {item}</div>
              ))}
            </div>

            {selected?.sport === 'Cricket' && <CricketLiveLab match={selected} onApply={applyCricketProjection} />}

            <h3 className="tableTitle"><ShieldCheck size={20} /> Calibrated Probability Table</h3>
            <div className="tableWrap">
              <table>
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Outcome</th>
                    <th>Probability</th>
                    <th>Best Odds</th>
                    <th>Status</th>
                    <th>Safe Bet?</th>
                    <th>Reasoning</th>
                  </tr>
                </thead>
                <tbody>
                  {(selected?.markets || []).map((market, index) => {
                    const safe = market.probability >= SAFE_THRESHOLD;
                    return (
                      <tr key={`${market.market}-${market.outcome}-${index}`}>
                        <td><b>{market.market}</b></td>
                        <td>{market.outcome}</td>
                        <td><b className={safe ? 'green' : market.probability >= 65 ? 'amber' : ''}>{market.probability}%</b></td>
                        <td><b>{market.bestOdds || 'N/A'}</b></td>
                        <td><span className={`miniStatus ${statusClass(market.status)}`}>{market.status}</span></td>
                        <td><span className={safe ? 'safePill' : 'skipPill'}>{safe ? 'Yes ≥70%' : 'Skip'}</span></td>
                        <td className="reason">{market.reasoning}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="footerNote">
              <b>Important:</b> This app does not place bets. The odds feed gives market consensus. The cricket lab adds educational live-state modelling using score, overs, wickets, line, venue profile, required rate, and projection. For production-level calibration, connect a paid ball-by-ball cricket data provider.
            </div>
          </section>
        </section>
      </div>
    </main>
  );
}
