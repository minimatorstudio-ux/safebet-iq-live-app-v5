import { NextResponse } from 'next/server';
import { buildDefaultCricketContext, calculateCricketProjection, getVenueProfile } from '../../lib/cricketModel';

export const dynamic = 'force-dynamic';

const BASE_URL = 'https://api.the-odds-api.com/v4';
const SAFE_THRESHOLD = 70;

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

function buildTimeWindow(searchParams) {
  const daysAhead = clampNumber(searchParams.get('daysAhead') || process.env.ODDS_DAYS_AHEAD || 7, 1, 30);
  const hoursBack = clampNumber(searchParams.get('hoursBack') || process.env.ODDS_HOURS_BACK || 12, 0, 48);
  const now = new Date();
  const from = new Date(now.getTime() - hoursBack * 60 * 60 * 1000);
  const to = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  return { daysAhead, hoursBack, now, from, to };
}

function formatOddsApiDate(date) {
  // The Odds API requires YYYY-MM-DDTHH:MM:SSZ. Native toISOString() includes milliseconds,
  // which can trigger INVALID_COMMENCE_TIME_FROM / INVALID_COMMENCE_TIME_TO.
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isEventInsideWindow(event, from, to) {
  const commence = new Date(event?.commence_time);
  if (Number.isNaN(commence.getTime())) return false;
  return commence >= from && commence <= to;
}

function detectSport(sportObject) {
  const text = `${sportObject.key} ${sportObject.group} ${sportObject.title}`.toLowerCase();
  if (text.includes('cricket')) return 'Cricket';
  if (text.includes('tennis')) return 'Tennis';
  if (text.includes('soccer')) return 'Football';
  if (text.includes('americanfootball') || text.includes('american football')) return 'American Football';
  if (text.includes('basketball')) return 'Basketball';
  if (text.includes('baseball')) return 'Baseball';
  if (text.includes('icehockey') || text.includes('ice hockey')) return 'Ice Hockey';
  if (text.includes('rugby')) return 'Rugby';
  return sportObject.group || 'Sport';
}

function marketLabel(key, sport) {
  if (key === 'h2h') return sport === 'Football' ? 'Match Winner / 1X2' : 'Match Winner';
  if (key === 'totals') {
    if (sport === 'Cricket') return 'Total Runs';
    if (sport === 'Football') return 'Total Goals';
    if (sport === 'Tennis') return 'Total Games';
    return 'Total';
  }
  if (key === 'spreads') return sport === 'Football' ? 'Handicap' : 'Spread / Handicap';
  return key;
}

function statusForProbability(probability) {
  if (probability >= SAFE_THRESHOLD) return 'Still Safe';
  if (probability >= 65) return 'Borderline';
  return 'No Safe Bet';
}

function explainMarket(marketKey, probability, bookmakerCount, sport) {
  const base = `Market-implied probability after normalising bookmaker margin across ${bookmakerCount} bookmaker${bookmakerCount === 1 ? '' : 's'}.`;
  if (sport === 'Cricket' && marketKey === 'totals') {
    if (probability >= SAFE_THRESHOLD) return `${base} It clears the 70% threshold from odds consensus. Use the cricket live lab to re-check score, overs, wickets, venue, required rate, and projected total before treating it as locked.`;
    return `${base} Cricket totals need live context. This is below 70%, so the model skips unless live score inputs later improve the projection.`;
  }
  if (probability >= SAFE_THRESHOLD) return `${base} It clears the 70% discipline threshold, but should still be checked against team/player news, venue, and live context.`;
  if (probability >= 65) return `${base} It is close, but the model skips it because it is below 70%.`;
  if (marketKey === 'totals') return `${base} Totals are useful markets, but this line does not show enough consensus strength.`;
  return `${base} This outcome is not strong enough for a safe recommendation.`;
}

function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function normaliseMarkets(event, sport) {
  const groups = new Map();

  for (const bookmaker of event.bookmakers || []) {
    for (const market of bookmaker.markets || []) {
      for (const outcome of market.outcomes || []) {
        if (!outcome.price || Number(outcome.price) <= 1) continue;
        const pointText = outcome.point !== undefined ? ` ${outcome.point > 0 ? '+' : ''}${outcome.point}` : '';
        const groupKey = market.key === 'h2h' ? 'h2h' : `${market.key}:${outcome.point ?? 'main'}`;
        const outcomeName = `${outcome.name}${pointText}`;

        if (!groups.has(groupKey)) {
          groups.set(groupKey, {
            key: market.key,
            point: outcome.point,
            outcomes: new Map(),
            bookmakers: new Set()
          });
        }

        const group = groups.get(groupKey);
        group.bookmakers.add(bookmaker.title || bookmaker.key);

        if (!group.outcomes.has(outcomeName)) {
          group.outcomes.set(outcomeName, {
            name: outcomeName,
            prices: [],
            bestPrice: Number(outcome.price)
          });
        }

        const item = group.outcomes.get(outcomeName);
        item.prices.push(Number(outcome.price));
        item.bestPrice = Math.max(item.bestPrice, Number(outcome.price));
      }
    }
  }

  const results = [];

  for (const group of groups.values()) {
    const outcomes = [...group.outcomes.values()].map((outcome) => {
      const avgPrice = average(outcome.prices);
      return {
        ...outcome,
        avgPrice,
        rawImplied: avgPrice ? 1 / avgPrice : 0
      };
    });

    if (outcomes.length < 2) continue;

    const totalRaw = outcomes.reduce((sum, outcome) => sum + outcome.rawImplied, 0);
    if (!totalRaw) continue;

    for (const outcome of outcomes) {
      const probability = Math.round((outcome.rawImplied / totalRaw) * 100);
      results.push({
        market: marketLabel(group.key, sport),
        outcome: outcome.name,
        point: group.point,
        probability,
        bestOdds: outcome.bestPrice?.toFixed(2),
        safe: probability >= SAFE_THRESHOLD,
        status: statusForProbability(probability),
        reasoning: explainMarket(group.key, probability, group.bookmakers.size, sport)
      });
    }
  }

  return results
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 12);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`The Odds API error ${response.status}: ${text.slice(0, 240)}`);
  }

  return JSON.parse(text);
}

function sportMatchesRequested(sportObject, requestedSports) {
  if (requestedSports.includes('all')) return true;

  const key = String(sportObject.key || '').toLowerCase();
  const group = String(sportObject.group || '').toLowerCase();
  const title = String(sportObject.title || '').toLowerCase();
  const text = `${key} ${group} ${title}`;

  return requestedSports.some((requested) => {
    if (requested === 'football' || requested === 'soccer') return key.startsWith('soccer_') || group === 'soccer' || title.includes('soccer');
    if (requested === 'americanfootball' || requested === 'nfl' || requested === 'ncaaf') return key.startsWith('americanfootball_') || group === 'american football';
    if (requested === 'basketball' || requested === 'nba' || requested === 'ncaab') return key.startsWith('basketball_') || group === 'basketball';
    if (requested === 'baseball' || requested === 'mlb') return key.startsWith('baseball_') || group === 'baseball';
    if (requested === 'icehockey' || requested === 'nhl') return key.startsWith('icehockey_') || group === 'ice hockey';
    if (requested === 'cricket') return key.startsWith('cricket_') || group === 'cricket' || title.includes('cricket');
    if (requested === 'tennis') return key.startsWith('tennis_') || group === 'tennis' || title.includes('tennis');
    return text.includes(requested);
  });
}

function sportPriority(sportObject) {
  const key = String(sportObject.key || '').toLowerCase();
  const title = String(sportObject.title || '').toLowerCase();
  const group = String(sportObject.group || '').toLowerCase();

  if (key.startsWith('cricket_') || group === 'cricket') return 1;
  if (key.startsWith('tennis_') || group === 'tennis') return 2;

  const soccerPriority = [
    'soccer_epl',
    'soccer_uefa_champs_league',
    'soccer_uefa_europa_league',
    'soccer_spain_la_liga',
    'soccer_italy_serie_a',
    'soccer_germany_bundesliga',
    'soccer_france_ligue_one',
    'soccer_usa_mls',
    'soccer_england_championship',
    'soccer_brazil_campeonato',
    'soccer_argentina_primera_division',
    'soccer_mexico_ligamx',
    'soccer_turkey_super_league',
    'soccer_netherlands_eredivisie',
    'soccer_portugal_primeira_liga'
  ];
  const soccerIndex = soccerPriority.indexOf(key);
  if (soccerIndex !== -1) return 10 + soccerIndex;
  if (key.startsWith('soccer_') || group === 'soccer' || title.includes('soccer')) return 40;

  if (key.startsWith('basketball_') || group === 'basketball') return 50;
  if (key.startsWith('baseball_') || group === 'baseball') return 55;
  if (key.startsWith('icehockey_') || group === 'ice hockey') return 60;
  if (key.startsWith('americanfootball_') || group === 'american football') return 70;
  return 99;
}

function selectSports(sports, requestedSports, maxSports) {
  return sports
    .filter((sport) => sport.active)
    .filter((sport) => !String(sport.key).includes('winner'))
    .filter((sport) => sportMatchesRequested(sport, requestedSports))
    .sort((a, b) => sportPriority(a) - sportPriority(b))
    .slice(0, maxSports);
}

function buildMatchPayload({ event, sport, sportName, timeWindow }) {
  const marketsList = normaliseMarkets(event, sportName);
  if (!marketsList.length) return null;

  const commence = new Date(event.commence_time);
  const now = new Date();
  const isLive = commence <= now;

  const matchPayload = {
    id: event.id,
    sport: sportName,
    league: sport.title || sport.group || sport.key,
    match: `${event.away_team || 'Away'} vs ${event.home_team || 'Home'}`,
    status: isLive ? 'Live' : 'Upcoming',
    startTime: commence.toLocaleString('en-PK', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Karachi'
    }),
    commenceTimeUtc: event.commence_time,
    venue: 'Venue not included in odds feed',
    source: `The Odds API live odds feed • next ${timeWindow.daysAhead} day${timeWindow.daysAhead === 1 ? '' : 's'}`,
    research: [
      'Live odds have been fetched from the API and converted into margin-normalised market probability.',
      sportName === 'Cricket'
        ? 'Cricket mode is enabled: open the match and enter score, overs, wickets, line, format, and venue to run live totals projection.'
        : 'This is a market-consensus layer. Add sport-specific stats APIs for deeper calibration.',
      'The model still skips every market below 70% calibrated probability.'
    ],
    markets: marketsList
  };

  if (sportName === 'Cricket') {
    const cricketContext = buildDefaultCricketContext(matchPayload);
    const cricketProjection = calculateCricketProjection(cricketContext);
    matchPayload.cricketContext = cricketContext;
    matchPayload.cricketProjection = cricketProjection;
    matchPayload.venueProfile = getVenueProfile(matchPayload.venue);
  }

  return matchPayload;
}

async function fetchOddsForSelectedSports({ selectedSports, apiKey, regions, markets, timeWindow }) {
  const commenceTimeFrom = formatOddsApiDate(timeWindow.from);
  const commenceTimeTo = formatOddsApiDate(timeWindow.to);
  const requestConcurrency = clampNumber(process.env.ODDS_REQUEST_CONCURRENCY || 2, 1, 4);
  const requestDelayMs = clampNumber(process.env.ODDS_REQUEST_DELAY_MS || 450, 0, 1500);

  const oddsResponses = [];

  for (let index = 0; index < selectedSports.length; index += requestConcurrency) {
    const batch = selectedSports.slice(index, index + requestConcurrency);
    const batchResults = await Promise.allSettled(
      batch.map(async (sport) => {
        const oddsUrl = `${BASE_URL}/sports/${sport.key}/odds?apiKey=${apiKey}&regions=${encodeURIComponent(regions)}&markets=${encodeURIComponent(markets)}&oddsFormat=decimal&dateFormat=iso&commenceTimeFrom=${encodeURIComponent(commenceTimeFrom)}&commenceTimeTo=${encodeURIComponent(commenceTimeTo)}`;
        const events = await fetchJson(oddsUrl);
        return { sport, events };
      })
    );

    oddsResponses.push(...batchResults);

    // The Odds API can reject bursts with EXCEEDED_FREQ_LIMIT. Small batches + pause are safer on Vercel.
    if (index + requestConcurrency < selectedSports.length) {
      await delay(requestDelayMs);
    }
  }

  const matches = [];
  const eventStats = [];

  for (const result of oddsResponses) {
    if (result.status !== 'fulfilled') continue;
    const { sport, events } = result.value;
    const sportName = detectSport(sport);
    const insideWindowEvents = (events || []).filter((event) => isEventInsideWindow(event, timeWindow.from, timeWindow.to));
    let usableEvents = 0;

    for (const event of insideWindowEvents) {
      const matchPayload = buildMatchPayload({ event, sport, sportName, timeWindow });
      if (!matchPayload) continue;
      usableEvents += 1;
      matches.push(matchPayload);
    }

    eventStats.push({
      key: sport.key,
      title: sport.title,
      group: sport.group,
      rawEvents: Array.isArray(events) ? events.length : 0,
      insideWindowEvents: insideWindowEvents.length,
      usableEvents
    });
  }

  matches.sort((a, b) => {
    const aTime = new Date(a.commenceTimeUtc || 0).getTime();
    const bTime = new Date(b.commenceTimeUtc || 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    const bBest = b.markets?.[0]?.probability || 0;
    const aBest = a.markets?.[0]?.probability || 0;
    return bBest - aBest;
  });

  const settledErrors = oddsResponses
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason?.message || String(result.reason))
    .slice(0, 12);

  return {
    matches,
    eventStats,
    settledErrors,
    requestMeta: {
      commenceTimeFrom,
      commenceTimeTo,
      requestConcurrency,
      requestDelayMs,
      selectedSportsRequested: selectedSports.length
    }
  };
}

export async function GET(request) {
  const apiKey = process.env.ODDS_API_KEY;

  if (!apiKey || apiKey.includes('PASTE_YOUR') || apiKey === 'mock') {
    return NextResponse.json(
      { error: 'Missing ODDS_API_KEY. Add a real The Odds API key to Vercel environment variables and redeploy.' },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const timeWindow = buildTimeWindow(searchParams);
  const requestedSports = (searchParams.get('sports') || process.env.ODDS_SPORTS || 'all')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  const regions = process.env.ODDS_REGIONS || 'us,uk,eu,au';
  const markets = process.env.ODDS_MARKETS || 'h2h,spreads,totals';
  const requestedMaxSports = Number(process.env.MAX_SPORTS || 18);
  const maxSportsHardLimit = Number(process.env.MAX_SPORTS_HARD_LIMIT || 24);
  const maxSports = Math.max(1, Math.min(requestedMaxSports, maxSportsHardLimit));

  try {
    const sportsUrl = `${BASE_URL}/sports/?apiKey=${apiKey}`;
    const sports = await fetchJson(sportsUrl);

    let fallbackUsed = false;
    let selectedSports = selectSports(sports, requestedSports, maxSports);

    if (!selectedSports.length) {
      selectedSports = selectSports(sports, ['all'], maxSports);
      fallbackUsed = true;
    }

    let { matches, eventStats, settledErrors, requestMeta } = await fetchOddsForSelectedSports({
      selectedSports,
      apiKey,
      regions,
      markets,
      timeWindow
    });

    // If the user's chosen sport set returns nothing, do one broader pass across all active sports.
    // This prevents a valid key from looking broken when cricket/tennis/soccer have no available odds in the selected window.
    if (!matches.length && !requestedSports.includes('all')) {
      fallbackUsed = true;
      const fallbackSports = selectSports(sports, ['all'], maxSports);
      const fallbackResult = await fetchOddsForSelectedSports({
        selectedSports: fallbackSports,
        apiKey,
        regions,
        markets,
        timeWindow
      });
      selectedSports = fallbackSports;
      matches = fallbackResult.matches;
      eventStats = fallbackResult.eventStats;
      requestMeta = fallbackResult.requestMeta;
      settledErrors = [...settledErrors, ...fallbackResult.settledErrors].slice(0, 12);
    }

    return NextResponse.json({
      source: `The Odds API live odds feed + Cricket Live Model Lab • next ${timeWindow.daysAhead} day${timeWindow.daysAhead === 1 ? '' : 's'}`,
      threshold: SAFE_THRESHOLD,
      window: {
        from: timeWindow.from.toISOString(),
        to: timeWindow.to.toISOString(),
        daysAhead: timeWindow.daysAhead,
        hoursBack: timeWindow.hoursBack
      },
      fetchedAt: new Date().toISOString(),
      diagnostics: {
        keyStatus: 'accepted',
        requestedSports,
        fallbackUsed,
        regions,
        markets,
        maxSports,
        requestedMaxSports,
        maxSportsHardLimit,
        requestMeta,
        selectedSports: selectedSports.map((sport) => ({ key: sport.key, title: sport.title, group: sport.group })),
        selectedSportsCount: selectedSports.length,
        eventStats: eventStats.slice(0, 40),
        matchesReturned: matches.length,
        ignoredSportErrors: settledErrors,
        hint: matches.length
          ? 'Live matches loaded.'
          : 'API key is accepted, but no events with bookmaker odds were found inside this time window. The date format is now fixed to the required YYYY-MM-DDTHH:MM:SSZ format. If empty, try daysAhead=14 or daysAhead=30. Keep MAX_SPORTS around 18 to avoid frequency limits.'
      },
      matches
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
