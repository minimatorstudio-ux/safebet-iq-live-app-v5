export const SAFE_THRESHOLD = 70;

export const VENUE_PROFILES = {
  'basin reserve': {
    label: 'Basin Reserve, Wellington',
    scoring: 'Low-scoring / seam-friendly',
    scoringFactor: -0.55,
    notes: 'Cooler Wellington conditions and seam movement often make sustained acceleration harder.'
  },
  'gaddafi': {
    label: 'Gaddafi Stadium, Lahore',
    scoring: 'Batting-friendly / dew risk',
    scoringFactor: 0.45,
    notes: 'Good batting surface. Evening dew can help chasing and make death overs quicker.'
  },
  'karachi': {
    label: 'National Stadium, Karachi',
    scoring: 'Balanced to batting-friendly',
    scoringFactor: 0.2,
    notes: 'Often rewards set batters. New-ball grip and evening dew can change totals quickly.'
  },
  'rawalpindi': {
    label: 'Rawalpindi Cricket Stadium',
    scoring: 'High-scoring',
    scoringFactor: 0.65,
    notes: 'Usually one of the better batting venues in Pakistan. Totals can move fast after a platform.'
  },
  'lords': {
    label: "Lord's, London",
    scoring: 'Balanced / overhead-dependent',
    scoringFactor: -0.15,
    notes: 'Overhead conditions can help seam. Batting gets easier if the new ball is survived.'
  },
  'mcg': {
    label: 'Melbourne Cricket Ground',
    scoring: 'Large boundaries / controlled scoring',
    scoringFactor: -0.25,
    notes: 'Big square boundaries can reduce death-over six hitting and support unders.'
  }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function detectFormat(text = '') {
  const lower = String(text).toLowerCase();
  if (lower.includes('t20') || lower.includes('ipl') || lower.includes('psl') || lower.includes('bbl')) {
    return { format: 'T20', maxOvers: 20 };
  }
  if (lower.includes('odi') || lower.includes('one day') || lower.includes('world cup')) {
    return { format: 'ODI', maxOvers: 50 };
  }
  if (lower.includes('hundred')) return { format: 'The Hundred', maxOvers: 16.4 };
  return { format: 'ODI', maxOvers: 50 };
}

export function parseOversToBalls(oversInput) {
  if (oversInput === null || oversInput === undefined || oversInput === '') return 0;
  const text = String(oversInput).trim();
  const [whole, decimal = '0'] = text.split('.');
  const overs = Number(whole || 0);
  const balls = Number(decimal.slice(0, 1) || 0);
  return Math.max(0, overs * 6 + clamp(balls, 0, 5));
}

export function ballsToOvers(ballsInput) {
  const balls = Math.max(0, Math.round(Number(ballsInput) || 0));
  const overs = Math.floor(balls / 6);
  const rem = balls % 6;
  return `${overs}.${rem}`;
}

export function oversNumberFromBalls(balls) {
  return (Number(balls) || 0) / 6;
}

export function getVenueProfile(venue = '') {
  const lower = String(venue || '').toLowerCase();
  const key = Object.keys(VENUE_PROFILES).find((item) => lower.includes(item));
  return key
    ? VENUE_PROFILES[key]
    : {
        label: venue || 'Unknown venue',
        scoring: 'Neutral / unknown',
        scoringFactor: 0,
        notes: 'No venue profile found. Treat the projection as conservative until pitch and weather data are added.'
      };
}

function phaseBoost(maxOvers, ballsBowled) {
  const overs = oversNumberFromBalls(ballsBowled);
  const phase = maxOvers ? overs / maxOvers : 0;
  if (maxOvers <= 20) {
    if (phase >= 0.85) return 1.42;
    if (phase >= 0.65) return 1.25;
    if (phase >= 0.35) return 1.02;
    return 0.92;
  }
  if (phase >= 0.9) return 1.35;
  if (phase >= 0.8) return 1.25;
  if (phase >= 0.6) return 1.12;
  if (phase >= 0.25) return 1.0;
  return 0.88;
}

function wicketsAdjustment(wickets, maxOvers) {
  const w = Number(wickets) || 0;
  if (maxOvers <= 20) {
    if (w <= 1) return 0.75;
    if (w <= 3) return 0.25;
    if (w <= 5) return -0.45;
    return -1.15;
  }
  if (w <= 1) return 0.55;
  if (w <= 3) return 0.2;
  if (w <= 5) return -0.25;
  if (w <= 7) return -0.85;
  return -1.45;
}

function formatFloorRpo(maxOvers) {
  return maxOvers <= 20 ? 5.4 : 3.4;
}

function formatCeilingRpo(maxOvers) {
  return maxOvers <= 20 ? 14.5 : 11.5;
}

export function calculateCricketProjection(input = {}) {
  const score = Number(input.score || 0);
  const wickets = Number(input.wickets || 0);
  const line = Number(input.line || 0);
  const outcomeType = input.outcomeType || 'Under';
  const formatInfo = input.formatInfo || detectFormat(`${input.format || ''} ${input.league || ''} ${input.match || ''}`);
  const maxOvers = Number(input.maxOvers || formatInfo.maxOvers || 50);
  const maxBalls = Math.round(maxOvers * 6);
  const ballsBowled = clamp(parseOversToBalls(input.overs), 0, maxBalls);
  const ballsLeft = Math.max(maxBalls - ballsBowled, 0);
  const oversBowled = oversNumberFromBalls(ballsBowled);
  const oversLeft = oversNumberFromBalls(ballsLeft);
  const currentRunRate = oversBowled > 0 ? score / oversBowled : 0;
  const venueProfile = getVenueProfile(input.venue);
  const recentRpo = input.recentRpo ? Number(input.recentRpo) : null;

  const baseRpo = recentRpo || currentRunRate || (maxOvers <= 20 ? 7.4 : 4.9);
  const phase = phaseBoost(maxOvers, ballsBowled);
  const wicketAdj = wicketsAdjustment(wickets, maxOvers);
  const venueAdj = venueProfile.scoringFactor || 0;
  const deathRisk = maxOvers <= 20 ? 0.35 : 0.2;
  const adjustedRemainingRpo = clamp(baseRpo * phase + wicketAdj + venueAdj + deathRisk, formatFloorRpo(maxOvers), formatCeilingRpo(maxOvers));
  const projectedScore = Math.round(score + adjustedRemainingRpo * oversLeft);
  const requiredRunsToLine = Math.max(line + 1 - score, 0);
  const requiredRateToBeatLine = oversLeft > 0 ? requiredRunsToLine / oversLeft : 0;
  const oversToReachLine = adjustedRemainingRpo > 0 ? Math.max((line + 1 - score) / adjustedRemainingRpo, 0) : null;
  const projectedLineCrossOver = oversToReachLine !== null ? ballsToOvers(ballsBowled + oversToReachLine * 6) : 'N/A';

  const distance = outcomeType === 'Under' ? line - projectedScore : projectedScore - line;
  let modelProbability;
  if (!line || ballsLeft === 0) {
    modelProbability = 50;
  } else if (distance >= 35) {
    modelProbability = 84;
  } else if (distance >= 24) {
    modelProbability = 79;
  } else if (distance >= 14) {
    modelProbability = 73;
  } else if (distance >= 6) {
    modelProbability = 68;
  } else if (distance >= -5) {
    modelProbability = 61;
  } else if (distance >= -15) {
    modelProbability = 52;
  } else {
    modelProbability = 42;
  }

  if (outcomeType === 'Under' && wickets >= 6) modelProbability += 4;
  if (outcomeType === 'Under' && wickets <= 2 && oversLeft <= Math.max(5, maxOvers * 0.18)) modelProbability -= 5;
  if (outcomeType === 'Over' && wickets <= 3 && oversLeft <= Math.max(5, maxOvers * 0.18)) modelProbability += 4;
  if (requiredRateToBeatLine > adjustedRemainingRpo + 1.25 && outcomeType === 'Under') modelProbability += 4;
  if (requiredRateToBeatLine < adjustedRemainingRpo - 1.25 && outcomeType === 'Under') modelProbability -= 6;

  const probability = Math.round(clamp(modelProbability, 5, 95));
  const status = probability >= 70 ? 'Still Safe' : probability >= 65 ? 'Borderline' : probability >= 55 ? 'Getting Dangerous' : 'Likely Loss';

  const milestones = [];
  const candidateOvers = maxOvers <= 20 ? [5, 10, 15, 18, 20] : [10, 20, 30, 40, 45, 50];
  for (const targetOver of candidateOvers) {
    const targetBalls = Math.round(targetOver * 6);
    if (targetBalls <= ballsBowled || targetBalls > maxBalls) continue;
    const extraOvers = oversNumberFromBalls(targetBalls - ballsBowled);
    milestones.push({
      over: ballsToOvers(targetBalls),
      projectedScore: Math.round(score + adjustedRemainingRpo * extraOvers)
    });
  }

  const dangerSignals = [];
  if (outcomeType === 'Under' && requiredRateToBeatLine <= adjustedRemainingRpo) {
    dangerSignals.push('Required rate to beat the line is now lower than the modelled remaining run rate. Under is under pressure.');
  }
  if (outcomeType === 'Under' && wickets <= 3 && oversLeft <= Math.max(5, maxOvers * 0.18)) {
    dangerSignals.push('Set batters plus death overs can cause fast late probability decay.');
  }
  if (outcomeType === 'Under' && wickets >= 6) {
    dangerSignals.push('Wickets lost support the under because batting resources are reduced.');
  }
  if (outcomeType === 'Over' && wickets >= 6) {
    dangerSignals.push('High wickets lost can slow the chase toward the over line.');
  }

  return {
    format: formatInfo.format || input.format || 'Cricket',
    maxOvers,
    score,
    wickets,
    overs: ballsToOvers(ballsBowled),
    oversLeft: Number(oversLeft.toFixed(1)),
    ballsLeft,
    line,
    outcomeType,
    currentRunRate: Number(currentRunRate.toFixed(2)),
    adjustedRemainingRpo: Number(adjustedRemainingRpo.toFixed(2)),
    requiredRateToBeatLine: Number(requiredRateToBeatLine.toFixed(2)),
    projectedScore,
    projectedLineCrossOver,
    probability,
    status,
    safe: probability >= SAFE_THRESHOLD,
    milestones,
    venueProfile,
    dangerSignals,
    reasoning: buildCricketReasoning({
      outcomeType,
      probability,
      status,
      line,
      projectedScore,
      requiredRateToBeatLine,
      adjustedRemainingRpo,
      wickets,
      venueProfile
    })
  };
}

function buildCricketReasoning({ outcomeType, probability, status, line, projectedScore, requiredRateToBeatLine, adjustedRemainingRpo, wickets, venueProfile }) {
  const gap = outcomeType === 'Under' ? line - projectedScore : projectedScore - line;
  return `${outcomeType} ${line || 'line'} is ${status}. Projection is ${projectedScore}, gap to line is ${Math.round(gap)} runs, required rate to beat line is ${requiredRateToBeatLine.toFixed(2)} RPO, modelled remaining rate is ${adjustedRemainingRpo.toFixed(2)} RPO, wickets lost: ${wickets}. Venue profile: ${venueProfile.scoring}. Probability: ${probability}%.`;
}

export function buildDefaultCricketContext(match = {}) {
  const bestTotal = (match.markets || []).find((market) => String(market.market).toLowerCase().includes('total'));
  const formatInfo = detectFormat(`${match.league || ''} ${match.match || ''}`);
  const lineMatch = bestTotal?.outcome?.match(/(-?\d+(?:\.5)?)/);
  const line = Number(bestTotal?.point || lineMatch?.[1] || (formatInfo.maxOvers <= 20 ? 164.5 : 277.5));
  const outcomeType = String(bestTotal?.outcome || '').toLowerCase().includes('over') ? 'Over' : 'Under';

  return {
    score: formatInfo.maxOvers <= 20 ? 82 : 184,
    wickets: formatInfo.maxOvers <= 20 ? 3 : 4,
    overs: formatInfo.maxOvers <= 20 ? '10.0' : '36.0',
    line,
    outcomeType,
    format: formatInfo.format,
    maxOvers: formatInfo.maxOvers,
    venue: match.venue,
    league: match.league,
    match: match.match
  };
}
