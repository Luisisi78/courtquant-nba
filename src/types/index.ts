export interface TeamRef { id: string; abbr: string; name: string; logo?: string; }

export interface MatchInfo {
  id: string; date: string; name: string; status: string; completed: boolean;
  home: TeamRef; away: TeamRef; homeScore?: number; awayScore?: number;
  neutralSite: boolean; venue?: string;
}

export interface HistGame {
  date: string; season: string; home: string; away: string;
  homeScore: number; awayScore: number; neutral: boolean;
  // posesiones aprox. por equipo (FGA + 0.44*FTA - ORB + TOV), si la fuente las trae
  homePoss?: number; awayPoss?: number;
}

export type InjuryStatus = 'OUT' | 'DOUBTFUL' | 'QUESTIONABLE' | 'ACTIVE';

export interface PlayerInjury {
  athleteId: string; name: string; teamAbbr: string;
  status: InjuryStatus; rawStatus: string; comment?: string;
}

export interface TeamSeasonStats {
  gamesPlayed: number; avgPoints: number; avgFieldGoalsAttempted: number;
  avgFreeThrowsAttempted: number; avgOffensiveRebounds: number; avgTurnovers: number;
  threePointPct: number; avgRebounds: number; avgAssists: number;
  // derivados
  pace: number; // posesiones aprox. por partido
  offRating: number; // pts por 100 posesiones aprox.
}

export interface LeaderLine {
  athleteId: string; name: string; teamAbbr: string;
  pointsPerGame?: number; reboundsPerGame?: number; assistsPerGame?: number;
}

export interface MarketLine { spreadHome?: number; total?: number; provider?: string; }

export interface Prediction {
  homeWinProb: number; margin: number; total: number;
  homePoints: number; awayPoints: number;
  fairSpreadHome: number; fairTotal: number;
  eloHome: number; eloAway: number; eloMargin: number;
  ridgeHomePoints: number; ridgeAwayPoints: number; pace: number;
  injuryAdjHome: number; injuryAdjAway: number;
  restHome: number | null; restAway: number | null;
  notes: string[];
}
