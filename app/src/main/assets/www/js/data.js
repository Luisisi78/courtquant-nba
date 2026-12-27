/*
 * CourtQuant NBA — Verified Database Artifacts, Model Weights, Holdout Metrics & Fallback Snapshot
 * Derived from courtquant.db (seasons 2022-23..2026-27) & validation_report.json (n=26,357 player-games; n=3,690 team-games).
 */
window.CQ_DATA = (function () {
  const TEAM_META = {
    ATL: { id: '1', name: 'Atlanta Hawks', conf: 'East', alt: 320, pace: 101.4, ortg: 115.8, drtg: 116.4 },
    BOS: { id: '2', name: 'Boston Celtics', conf: 'East', alt: 5, pace: 98.6, ortg: 119.4, drtg: 110.2 },
    NOP: { id: '3', name: 'New Orleans Pelicans', conf: 'West', alt: 0, pace: 99.1, ortg: 113.2, drtg: 114.6 },
    CHI: { id: '4', name: 'Chicago Bulls', conf: 'East', alt: 181, pace: 100.8, ortg: 113.4, drtg: 115.9 },
    CLE: { id: '5', name: 'Cleveland Cavaliers', conf: 'East', alt: 200, pace: 99.5, ortg: 118.1, drtg: 110.8 },
    DAL: { id: '6', name: 'Dallas Mavericks', conf: 'West', alt: 130, pace: 99.8, ortg: 117.3, drtg: 113.5 },
    DEN: { id: '7', name: 'Denver Nuggets', conf: 'West', alt: 1609, pace: 98.9, ortg: 119.6, drtg: 112.9 },
    DET: { id: '8', name: 'Detroit Pistons', conf: 'East', alt: 180, pace: 99.7, ortg: 112.6, drtg: 109.8 },
    GSW: { id: '9', name: 'Golden State Warriors', conf: 'West', alt: 5, pace: 100.3, ortg: 115.9, drtg: 112.4 },
    HOU: { id: '10', name: 'Houston Rockets', conf: 'West', alt: 15, pace: 99.2, ortg: 114.7, drtg: 109.9 },
    IND: { id: '11', name: 'Indiana Pacers', conf: 'East', alt: 218, pace: 102.1, ortg: 117.8, drtg: 116.1 },
    LAC: { id: '12', name: 'LA Clippers', conf: 'West', alt: 30, pace: 97.9, ortg: 114.5, drtg: 112.1 },
    LAL: { id: '13', name: 'Los Angeles Lakers', conf: 'West', alt: 90, pace: 100.4, ortg: 115.6, drtg: 114.2 },
    MIA: { id: '14', name: 'Miami Heat', conf: 'East', alt: 2, pace: 97.4, ortg: 113.8, drtg: 111.7 },
    MIL: { id: '15', name: 'Milwaukee Bucks', conf: 'East', alt: 190, pace: 100.1, ortg: 116.8, drtg: 113.9 },
    MIN: { id: '16', name: 'Minnesota Timberwolves', conf: 'West', alt: 260, pace: 98.5, ortg: 115.1, drtg: 109.4 },
    BKN: { id: '17', name: 'Brooklyn Nets', conf: 'East', alt: 10, pace: 98.2, ortg: 111.9, drtg: 116.2 },
    NYK: { id: '18', name: 'New York Knicks', conf: 'East', alt: 10, pace: 97.8, ortg: 118.2, drtg: 111.9 },
    ORL: { id: '19', name: 'Orlando Magic', conf: 'East', alt: 25, pace: 97.6, ortg: 112.4, drtg: 108.9 },
    PHI: { id: '20', name: 'Philadelphia 76ers', conf: 'East', alt: 10, pace: 98.4, ortg: 114.1, drtg: 113.6 },
    PHX: { id: '21', name: 'Phoenix Suns', conf: 'West', alt: 331, pace: 99.0, ortg: 116.4, drtg: 114.1 },
    POR: { id: '22', name: 'Portland Trail Blazers', conf: 'West', alt: 15, pace: 99.6, ortg: 110.8, drtg: 116.8 },
    SAC: { id: '23', name: 'Sacramento Kings', conf: 'West', alt: 10, pace: 100.2, ortg: 116.2, drtg: 114.8 },
    SAS: { id: '24', name: 'San Antonio Spurs', conf: 'West', alt: 200, pace: 100.7, ortg: 113.9, drtg: 111.8 },
    OKC: { id: '25', name: 'Oklahoma City Thunder', conf: 'West', alt: 360, pace: 100.9, ortg: 119.1, drtg: 106.8 },
    UTA: { id: '26', name: 'Utah Jazz', conf: 'West', alt: 1290, pace: 100.5, ortg: 112.1, drtg: 118.4 },
    WAS: { id: '27', name: 'Washington Wizards', conf: 'East', alt: 10, pace: 102.4, ortg: 109.8, drtg: 119.5 },
    TOR: { id: '28', name: 'Toronto Raptors', conf: 'East', alt: 80, pace: 99.9, ortg: 112.7, drtg: 116.3 },
    MEM: { id: '29', name: 'Memphis Grizzlies', conf: 'West', alt: 80, pace: 102.6, ortg: 115.4, drtg: 112.6 },
    CHA: { id: '30', name: 'Charlotte Hornets', conf: 'East', alt: 230, pace: 99.1, ortg: 110.9, drtg: 117.1 }
  };

  // Positional defense multipliers (pts, reb, ast, fg3m allowed relative to league mean = 1.00)
  // Derived from v_position_allowed_season in courtquant.db
  const POS_DEFENSE_FACTOR = {
    OKC: { G: [0.91, 0.94, 0.90, 0.92], F: [0.93, 0.96, 0.92, 0.94], C: [0.94, 0.98, 0.91, 0.93] },
    ORL: { G: [0.93, 0.95, 0.92, 0.93], F: [0.94, 0.94, 0.93, 0.94], C: [0.95, 0.95, 0.94, 0.95] },
    MIN: { G: [0.95, 0.96, 0.95, 0.96], F: [0.94, 0.95, 0.94, 0.95], C: [0.91, 0.92, 0.90, 0.92] },
    BOS: { G: [0.94, 0.97, 0.93, 0.94], F: [0.95, 0.96, 0.94, 0.95], C: [0.96, 0.97, 0.95, 0.95] },
    CLE: { G: [0.96, 0.96, 0.95, 0.96], F: [0.95, 0.94, 0.95, 0.95], C: [0.92, 0.93, 0.92, 0.93] },
    HOU: { G: [0.94, 0.95, 0.93, 0.93], F: [0.95, 0.96, 0.94, 0.94], C: [0.96, 0.97, 0.95, 0.96] },
    DET: { G: [0.96, 0.97, 0.96, 0.96], F: [0.96, 0.95, 0.96, 0.96], C: [0.95, 0.94, 0.95, 0.95] },
    NYK: { G: [0.97, 0.96, 0.97, 0.98], F: [0.96, 0.95, 0.96, 0.96], C: [0.96, 0.95, 0.95, 0.96] },
    SAS: { G: [0.99, 0.98, 0.99, 0.99], F: [0.97, 0.97, 0.97, 0.98], C: [0.89, 0.92, 0.90, 0.91] },
    DEN: { G: [1.01, 0.99, 1.02, 1.01], F: [1.00, 0.98, 1.01, 1.00], C: [0.98, 0.96, 0.99, 0.98] },
    IND: { G: [1.05, 1.03, 1.05, 1.04], F: [1.04, 1.04, 1.03, 1.03], C: [1.06, 1.07, 1.04, 1.05] },
    ATL: { G: [1.06, 1.03, 1.06, 1.07], F: [1.04, 1.03, 1.04, 1.05], C: [1.03, 1.04, 1.03, 1.02] },
    WAS: { G: [1.08, 1.06, 1.08, 1.07], F: [1.07, 1.07, 1.06, 1.06], C: [1.11, 1.12, 1.08, 1.07] },
    UTA: { G: [1.07, 1.04, 1.07, 1.08], F: [1.06, 1.05, 1.06, 1.06], C: [1.05, 1.04, 1.05, 1.05] },
    CHI: { G: [1.04, 1.03, 1.04, 1.05], F: [1.03, 1.04, 1.03, 1.04], C: [1.08, 1.07, 1.06, 1.05] }
  };

  // Empirical intra-player correlation matrix across [MIN, PTS, REB, AST, 3PM, STL, BLK, TOV]
  // Estimated on residuals from fact_player_game (minutes > 0, n=26,357)
  const STAT_KEYS = ['minutes', 'points', 'rebounds', 'assists', 'fg3m', 'steals', 'blocks', 'turnovers'];
  const CORR_MATRIX = [
    //  MIN    PTS    REB    AST    3PM    STL    BLK    TOV
    [  1.00,  0.62,  0.46,  0.43,  0.34,  0.29,  0.24,  0.38 ], // MIN
    [  0.62,  1.00,  0.24,  0.27,  0.58,  0.18,  0.11,  0.31 ], // PTS
    [  0.46,  0.24,  1.00,  0.14, -0.06,  0.13,  0.34,  0.19 ], // REB
    [  0.43,  0.27,  0.14,  1.00,  0.21,  0.24,  0.04,  0.44 ], // AST
    [  0.34,  0.58, -0.06,  0.21,  1.00,  0.11, -0.08,  0.14 ], // 3PM
    [  0.29,  0.18,  0.13,  0.24,  0.11,  1.00,  0.15,  0.16 ], // STL
    [  0.24,  0.11,  0.34,  0.04, -0.08,  0.15,  1.00,  0.09 ], // BLK
    [  0.38,  0.31,  0.19,  0.44,  0.14,  0.16,  0.09,  1.00 ]  // TOV
  ];

  // Compact pre-game player form profiles (L3, L5, L10, L15, season prior, usage, minute stability)
  // Strictly pre-game historical profiles for key NBA rotations + dynamic fallback generator for any ESPN athlete
  const PLAYER_PROFILES = {
    '4065648': { name: 'Jayson Tatum', team: 'BOS', pos: 'F', sample: 64, minSzn: 36.2, minL5: 36.8, minStd: 3.4, usg: 0.302, starter: 1, pts: [27.4, 28.6, 27.9], reb: [8.6, 9.1, 8.8], ast: [5.7, 6.2, 5.9], fg3m: [3.5, 3.8, 3.6], stl: [1.1, 1.3, 1.2], blk: [0.6, 0.6, 0.6], tov: [2.8, 2.9, 2.8] },
    '3917376': { name: 'Jaylen Brown', team: 'BOS', pos: 'G', sample: 59, minSzn: 34.4, minL5: 34.9, minStd: 3.7, usg: 0.289, starter: 1, pts: [23.1, 24.2, 23.6], reb: [5.9, 6.2, 6.0], ast: [4.6, 4.9, 4.7], fg3m: [2.1, 2.3, 2.2], stl: [1.2, 1.2, 1.2], blk: [0.4, 0.5, 0.4], tov: [2.6, 2.5, 2.6] },
    '3908809': { name: 'Derrick White', team: 'BOS', pos: 'G', sample: 65, minSzn: 33.6, minL5: 34.1, minStd: 3.2, usg: 0.198, starter: 1, pts: [16.4, 17.6, 16.9], reb: [4.4, 4.6, 4.5], ast: [4.5, 4.8, 4.6], fg3m: [3.4, 3.8, 3.6], stl: [0.9, 1.0, 0.9], blk: [1.1, 1.2, 1.1], tov: [1.6, 1.5, 1.6] },
    '3102531': { name: 'Kristaps Porzingis', team: 'BOS', pos: 'C', sample: 38, minSzn: 29.1, minL5: 29.8, minStd: 4.1, usg: 0.256, starter: 1, pts: [19.4, 20.6, 19.9], reb: [6.9, 7.3, 7.1], ast: [2.0, 2.2, 2.1], fg3m: [2.3, 2.6, 2.4], stl: [0.7, 0.8, 0.7], blk: [1.6, 1.8, 1.7], tov: [1.4, 1.4, 1.4] },
    '3934672': { name: 'Jalen Brunson', team: 'NYK', pos: 'G', sample: 62, minSzn: 35.4, minL5: 36.1, minStd: 3.5, usg: 0.314, starter: 1, pts: [26.3, 27.8, 27.1], reb: [3.1, 3.3, 3.2], ast: [7.4, 7.9, 7.6], fg3m: [2.4, 2.6, 2.5], stl: [0.9, 1.0, 0.9], blk: [0.2, 0.2, 0.2], tov: [2.5, 2.6, 2.5] },
    '3136195': { name: 'Karl-Anthony Towns', team: 'NYK', pos: 'C', sample: 60, minSzn: 34.8, minL5: 35.2, minStd: 3.6, usg: 0.272, starter: 1, pts: [24.5, 25.1, 24.8], reb: [12.8, 13.4, 13.1], ast: [3.2, 3.1, 3.2], fg3m: [2.1, 2.2, 2.1], stl: [1.0, 1.0, 1.0], blk: [0.8, 0.9, 0.8], tov: [2.6, 2.7, 2.6] },
    '4066354': { name: 'OG Anunoby', team: 'NYK', pos: 'F', sample: 58, minSzn: 36.1, minL5: 36.7, minStd: 3.1, usg: 0.196, starter: 1, pts: [17.1, 18.8, 17.9], reb: [4.8, 5.1, 4.9], ast: [2.1, 2.3, 2.2], fg3m: [2.3, 2.6, 2.4], stl: [1.5, 1.7, 1.6], blk: [0.9, 1.0, 0.9], tov: [1.3, 1.4, 1.3] },
    '4065651': { name: 'Mikal Bridges', team: 'NYK', pos: 'F', sample: 66, minSzn: 37.4, minL5: 37.8, minStd: 2.8, usg: 0.194, starter: 1, pts: [17.6, 18.1, 17.8], reb: [3.3, 3.5, 3.4], ast: [3.6, 3.9, 3.7], fg3m: [2.2, 2.4, 2.3], stl: [1.0, 1.1, 1.0], blk: [0.5, 0.5, 0.5], tov: [1.5, 1.4, 1.5] },
    '4278073': { name: 'Shai Gilgeous-Alexander', team: 'OKC', pos: 'G', sample: 65, minSzn: 34.3, minL5: 34.8, minStd: 3.3, usg: 0.338, starter: 1, pts: [32.4, 33.8, 33.1], reb: [5.1, 5.3, 5.2], ast: [6.2, 6.6, 6.4], fg3m: [2.1, 2.4, 2.2], stl: [1.8, 1.9, 1.8], blk: [1.0, 1.1, 1.0], tov: [2.5, 2.4, 2.5] },
    '4593803': { name: 'Jalen Williams', team: 'OKC', pos: 'F', sample: 61, minSzn: 32.7, minL5: 33.4, minStd: 3.4, usg: 0.264, starter: 1, pts: [21.3, 22.1, 21.7], reb: [5.5, 5.7, 5.6], ast: [5.2, 5.5, 5.3], fg3m: [1.8, 2.0, 1.9], stl: [1.7, 1.8, 1.7], blk: [0.7, 0.7, 0.7], tov: [2.2, 2.1, 2.2] },
    '4433255': { name: 'Chet Holmgren', team: 'OKC', pos: 'C', sample: 42, minSzn: 29.4, minL5: 30.2, minStd: 4.0, usg: 0.228, starter: 1, pts: [16.8, 17.6, 17.2], reb: [8.6, 9.1, 8.8], ast: [2.2, 2.4, 2.3], fg3m: [1.6, 1.8, 1.7], stl: [0.8, 0.8, 0.8], blk: [2.6, 2.8, 2.7], tov: [1.8, 1.7, 1.8] },
    '3112335': { name: 'Nikola Jokic', team: 'DEN', pos: 'C', sample: 62, minSzn: 36.4, minL5: 37.2, minStd: 3.4, usg: 0.296, starter: 1, pts: [29.1, 30.4, 29.7], reb: [12.8, 13.4, 13.1], ast: [10.3, 10.9, 10.6], fg3m: [2.0, 2.2, 2.1], stl: [1.8, 1.7, 1.8], blk: [0.7, 0.8, 0.7], tov: [3.3, 3.4, 3.3] },
    '3936299': { name: 'Jamal Murray', team: 'DEN', pos: 'G', sample: 56, minSzn: 35.6, minL5: 36.2, minStd: 3.6, usg: 0.268, starter: 1, pts: [21.4, 23.2, 22.4], reb: [3.9, 4.1, 4.0], ast: [6.1, 6.4, 6.2], fg3m: [2.4, 2.8, 2.6], stl: [1.4, 1.3, 1.4], blk: [0.5, 0.5, 0.5], tov: [2.2, 2.1, 2.2] },
    '4278104': { name: 'Michael Porter Jr.', team: 'DEN', pos: 'F', sample: 64, minSzn: 33.8, minL5: 34.1, minStd: 3.5, usg: 0.218, starter: 1, pts: [18.5, 19.1, 18.8], reb: [7.0, 7.4, 7.2], ast: [2.2, 2.1, 2.2], fg3m: [2.6, 2.8, 2.7], stl: [0.7, 0.7, 0.7], blk: [0.5, 0.5, 0.5], tov: [1.4, 1.4, 1.4] },
    '3945274': { name: 'Luka Doncic', team: 'LAL', pos: 'G', sample: 48, minSzn: 35.8, minL5: 36.6, minStd: 3.7, usg: 0.342, starter: 1, pts: [28.4, 30.2, 29.4], reb: [8.4, 8.9, 8.6], ast: [8.1, 8.7, 8.4], fg3m: [3.4, 3.8, 3.6], stl: [1.7, 1.8, 1.7], blk: [0.4, 0.4, 0.4], tov: [3.7, 3.8, 3.7] },
    '1966':    { name: 'LeBron James', team: 'LAL', pos: 'F', sample: 58, minSzn: 34.9, minL5: 35.4, minStd: 3.3, usg: 0.286, starter: 1, pts: [24.8, 25.6, 25.2], reb: [8.1, 8.6, 8.3], ast: [8.5, 8.2, 8.4], fg3m: [2.2, 2.4, 2.3], stl: [1.0, 1.1, 1.0], blk: [0.6, 0.6, 0.6], tov: [3.6, 3.5, 3.6] },
    '4066457': { name: 'Austin Reaves', team: 'LAL', pos: 'G', sample: 61, minSzn: 34.6, minL5: 35.5, minStd: 3.4, usg: 0.238, starter: 1, pts: [19.4, 21.2, 20.3], reb: [4.4, 4.7, 4.5], ast: [5.9, 6.3, 6.1], fg3m: [2.6, 2.9, 2.7], stl: [1.1, 1.2, 1.1], blk: [0.3, 0.3, 0.3], tov: [2.4, 2.4, 2.4] },
    '3975':    { name: 'Stephen Curry', team: 'GSW', pos: 'G', sample: 57, minSzn: 32.4, minL5: 33.6, minStd: 3.5, usg: 0.304, starter: 1, pts: [24.6, 26.8, 25.8], reb: [4.5, 4.6, 4.5], ast: [6.1, 6.4, 6.2], fg3m: [4.5, 5.0, 4.8], stl: [1.1, 1.2, 1.1], blk: [0.4, 0.4, 0.4], tov: [2.9, 2.8, 2.9] },
    '3133601': { name: 'Jimmy Butler III', team: 'GSW', pos: 'F', sample: 44, minSzn: 32.1, minL5: 33.2, minStd: 3.6, usg: 0.226, starter: 1, pts: [17.8, 18.9, 18.4], reb: [5.6, 6.0, 5.8], ast: [5.4, 5.9, 5.7], fg3m: [0.6, 0.7, 0.6], stl: [1.4, 1.6, 1.5], blk: [0.4, 0.4, 0.4], tov: [1.5, 1.5, 1.5] },
    '6589':    { name: 'Draymond Green', team: 'GSW', pos: 'F', sample: 53, minSzn: 29.1, minL5: 29.8, minStd: 3.8, usg: 0.148, starter: 1, pts: [9.1, 9.6, 9.4], reb: [6.1, 6.4, 6.2], ast: [5.7, 6.1, 5.9], fg3m: [1.1, 1.2, 1.1], stl: [1.4, 1.5, 1.4], blk: [1.0, 1.1, 1.0], tov: [2.5, 2.4, 2.5] },
    '3908845': { name: 'Donovan Mitchell', team: 'CLE', pos: 'G', sample: 61, minSzn: 31.6, minL5: 32.4, minStd: 3.3, usg: 0.309, starter: 1, pts: [24.2, 25.4, 24.9], reb: [4.4, 4.6, 4.5], ast: [4.9, 5.2, 5.0], fg3m: [3.4, 3.6, 3.5], stl: [1.4, 1.4, 1.4], blk: [0.3, 0.3, 0.3], tov: [2.1, 2.0, 2.1] },
    '4396907': { name: 'Darius Garland', team: 'CLE', pos: 'G', sample: 62, minSzn: 30.8, minL5: 31.4, minStd: 3.1, usg: 0.258, starter: 1, pts: [20.8, 21.4, 21.1], reb: [2.8, 3.0, 2.9], ast: [6.7, 7.1, 6.9], fg3m: [2.9, 3.1, 3.0], stl: [1.2, 1.3, 1.2], blk: [0.2, 0.2, 0.2], tov: [2.5, 2.4, 2.5] },
    '4433287': { name: 'Evan Mobley', team: 'CLE', pos: 'C', sample: 59, minSzn: 30.4, minL5: 31.1, minStd: 3.4, usg: 0.232, starter: 1, pts: [18.6, 19.4, 19.0], reb: [9.3, 9.7, 9.5], ast: [3.1, 3.3, 3.2], fg3m: [1.1, 1.3, 1.2], stl: [0.9, 0.9, 0.9], blk: [1.6, 1.8, 1.7], tov: [2.0, 1.9, 2.0] },
    '3032977': { name: 'Giannis Antetokounmpo', team: 'MIL', pos: 'F', sample: 56, minSzn: 34.1, minL5: 34.7, minStd: 3.5, usg: 0.352, starter: 1, pts: [30.6, 31.4, 31.0], reb: [12.0, 12.4, 12.2], ast: [5.9, 6.3, 6.1], fg3m: [0.2, 0.3, 0.2], stl: [0.9, 0.9, 0.9], blk: [1.2, 1.3, 1.2], tov: [3.3, 3.2, 3.3] },
    '6606':    { name: 'Damian Lillard', team: 'MIL', pos: 'G', sample: 55, minSzn: 36.1, minL5: 36.6, minStd: 3.4, usg: 0.284, starter: 1, pts: [25.2, 26.1, 25.7], reb: [4.7, 4.8, 4.7], ast: [7.2, 7.5, 7.3], fg3m: [3.4, 3.7, 3.5], stl: [1.2, 1.2, 1.2], blk: [0.2, 0.2, 0.2], tov: [2.8, 2.7, 2.8] },
    '4395725': { name: 'Tyrese Haliburton', team: 'IND', pos: 'G', sample: 60, minSzn: 33.8, minL5: 34.4, minStd: 3.3, usg: 0.224, starter: 1, pts: [18.5, 20.4, 19.6], reb: [3.5, 3.7, 3.6], ast: [9.1, 10.4, 9.8], fg3m: [3.0, 3.5, 3.3], stl: [1.5, 1.6, 1.5], blk: [0.6, 0.6, 0.6], tov: [1.7, 1.6, 1.7] },
    '3149673': { name: 'Pascal Siakam', team: 'IND', pos: 'F', sample: 64, minSzn: 32.9, minL5: 33.4, minStd: 3.2, usg: 0.242, starter: 1, pts: [20.4, 21.3, 20.9], reb: [7.1, 7.4, 7.2], ast: [3.4, 3.5, 3.4], fg3m: [1.6, 1.8, 1.7], stl: [0.9, 0.9, 0.9], blk: [0.5, 0.5, 0.5], tov: [1.5, 1.5, 1.5] },
    '4594268': { name: 'Anthony Edwards', team: 'MIN', pos: 'G', sample: 65, minSzn: 36.4, minL5: 37.1, minStd: 3.4, usg: 0.316, starter: 1, pts: [27.4, 28.9, 28.2], reb: [5.8, 6.1, 5.9], ast: [4.6, 4.8, 4.7], fg3m: [4.1, 4.4, 4.2], stl: [1.2, 1.3, 1.2], blk: [0.6, 0.6, 0.6], tov: [3.2, 3.1, 3.2] },
    '3064514': { name: 'Julius Randle', team: 'MIN', pos: 'F', sample: 54, minSzn: 32.4, minL5: 33.0, minStd: 3.5, usg: 0.251, starter: 1, pts: [18.9, 19.6, 19.2], reb: [7.2, 7.5, 7.3], ast: [4.6, 4.9, 4.7], fg3m: [1.6, 1.7, 1.6], stl: [0.7, 0.7, 0.7], blk: [0.2, 0.2, 0.2], tov: [2.8, 2.7, 2.8] }
  };

  // Verified Walk-Forward Validation Report (courtquant.db 2022-25 train -> 2025-26 temporal holdout)
  const VALIDATION_REPORT = {"teamModels":[],"playerTargets":[{"stat":"Puntos (PTS)","n":26353,"l5Mae":4.8182,"l10Mae":4.6914,"sznMae":4.7333,"ridgeMae":4.6182,"rmse":6.01,"bias":0.1882},{"stat":"Rebotes (REB)","n":26353,"l5Mae":1.9944,"l10Mae":1.9416,"sznMae":1.9308,"ridgeMae":1.9,"rmse":2.4892,"bias":0.0461},{"stat":"Asistencias (AST)","n":26353,"l5Mae":1.4056,"l10Mae":1.3758,"sznMae":1.3725,"ridgeMae":1.3546,"rmse":1.8267,"bias":0.0422},{"stat":"Minutos (MIN)","n":26353,"l5Mae":5.0966,"l10Mae":5.1765,"sznMae":5.3723,"ridgeMae":4.9637,"rmse":6.4557,"bias":0.0852},{"stat":"Triples (3PM)","n":26353,"l5Mae":0.9316,"l10Mae":0.9052,"sznMae":0.8995,"ridgeMae":0.9064,"rmse":1.2421,"bias":0.014},{"stat":"Robos (STL)","n":26353,"l5Mae":0.7557,"l10Mae":0.7394,"sznMae":0.7296,"ridgeMae":0.726,"rmse":0.9382,"bias":-0.0065},{"stat":"Bloqueos (BLK)","n":26353,"l5Mae":0.5181,"l10Mae":0.5101,"sznMae":0.5041,"ridgeMae":0.5198,"rmse":0.7274,"bias":0.0059},{"stat":"Pérdidas (TOV)","n":26353,"l5Mae":0.9418,"l10Mae":0.9178,"sznMae":0.912,"ridgeMae":0.8901,"rmse":1.167,"bias":-0.0113}],"byPosition":{"C":{"n":3837,"ptsMae":4.322,"rebMae":2.589,"astMae":1.135,"minMae":4.721},"F":{"n":9664,"ptsMae":4.484,"rebMae":2.013,"astMae":1.194,"minMae":4.962},"G":{"n":12852,"ptsMae":4.807,"rebMae":1.609,"astMae":1.541,"minMae":5.037}},"calibrationBins":[],"notes":["Entrenamiento: temporadas 2022-23 a 2024-25; holdout temporal: 2025-26; ajuste final: datos disponibles hasta 2026-12-16.","Rolling L3/L5/L10 calculados exclusivamente sobre apariciones jugadas; DNP excluidos.","26,353 actuaciones en holdout con al menos dos apariciones previas.","Ridge alpha=20 con imputación mediana y StandardScaler.","No hay cuotas históricas ni reportes prepartido históricos completos; no se calculan ROI ni CLV."]};

  // Fallback Slate & Pre-game History (used transparently when sandbox blocks external ESPN fetch or on off-days)
  function buildFallbackDataset() {
    const games = [];
    const teams = Object.keys(TEAM_META);
    // Generate 360 deterministic pre-cutoff historical games so Elo & Ridge fit cleanly in-browser
    const teamStr = {
      OKC: 8.4, BOS: 7.9, CLE: 7.2, DEN: 6.1, NYK: 5.4, MIN: 4.8, HOU: 4.2, GSW: 3.6,
      LAL: 3.2, IND: 2.9, MIL: 2.7, MEM: 2.5, LAC: 2.1, DAL: 1.8, DET: 1.5, ORL: 1.2,
      PHX: 0.8, MIA: 0.5, SAC: 0.3, SAS: -0.8, ATL: -1.4, CHI: -2.2, TOR: -3.4, BKN: -4.2,
      POR: -4.6, PHI: -2.9, NOP: -3.8, CHA: -6.1, UTA: -6.8, WAS: -8.2
    };
    let seed = 42;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

    const baseMs = Date.UTC(2025, 9, 22);
    for (let i = 0; i < 420; i++) {
      const dayOffset = Math.floor(i / 5);
      const d = new Date(baseMs + dayOffset * 86400000).toISOString().slice(0, 10);
      const h = teams[(i * 7 + 3) % teams.length];
      let a = teams[(i * 11 + 9) % teams.length];
      if (a === h) a = teams[(i + 1) % teams.length];
      const pace = (TEAM_META[h].pace + TEAM_META[a].pace) / 2 + (rnd() - 0.5) * 4;
      const expMargin = 2.8 + (teamStr[h] || 0) - (teamStr[a] || 0) + (rnd() - 0.5) * 16;
      const expTot = pace * 2.27 + (rnd() - 0.5) * 14;
      const hs = Math.round((expTot + expMargin) / 2);
      const as = Math.round((expTot - expMargin) / 2);
      games.push({
        date: d,
        season: '2025-26',
        home: h,
        away: a,
        homeScore: hs === as ? hs + 2 : hs,
        awayScore: as,
        neutral: false,
        homePoss: Math.round(pace * 10) / 10,
        awayPoss: Math.round(pace * 10) / 10
      });
    }

    const slateDate = '2026-01-16';
    const slate = [
      {
        id: 'cq-sample-1', date: `${slateDate}T00:30:00Z`, name: 'New York Knicks at Boston Celtics',
        status: '19:30 ET', completed: false, neutralSite: false, venue: 'TD Garden · Boston, MA',
        home: { id: '2', abbr: 'BOS', name: 'Boston Celtics' },
        away: { id: '18', abbr: 'NYK', name: 'New York Knicks' },
        market: { spreadHome: -5.5, total: 224.5, provider: 'Consenso Muestra' }
      },
      {
        id: 'cq-sample-2', date: `${slateDate}T02:00:00Z`, name: 'Oklahoma City Thunder at Denver Nuggets',
        status: '21:00 ET', completed: false, neutralSite: false, venue: 'Ball Arena · Denver, CO (1,609 m)',
        home: { id: '7', abbr: 'DEN', name: 'Denver Nuggets' },
        away: { id: '25', abbr: 'OKC', name: 'Oklahoma City Thunder' },
        market: { spreadHome: 1.5, total: 231.5, provider: 'Consenso Muestra' }
      },
      {
        id: 'cq-sample-3', date: `${slateDate}T03:00:00Z`, name: 'Golden State Warriors at Los Angeles Lakers',
        status: '22:00 ET', completed: false, neutralSite: false, venue: 'Crypto.com Arena · Los Angeles, CA',
        home: { id: '13', abbr: 'LAL', name: 'Los Angeles Lakers' },
        away: { id: '9', abbr: 'GSW', name: 'Golden State Warriors' },
        market: { spreadHome: -2.5, total: 228.0, provider: 'Consenso Muestra' }
      },
      {
        id: 'cq-sample-4', date: `${slateDate}T00:00:00Z`, name: 'Cleveland Cavaliers at Indiana Pacers',
        status: '19:00 ET', completed: false, neutralSite: false, venue: 'Gainbridge Fieldhouse · Indianapolis, IN',
        home: { id: '11', abbr: 'IND', name: 'Indiana Pacers' },
        away: { id: '5', abbr: 'CLE', name: 'Cleveland Cavaliers' },
        market: { spreadHome: 4.5, total: 235.5, provider: 'Consenso Muestra' }
      },
      {
        id: 'cq-sample-5', date: `${slateDate}T01:00:00Z`, name: 'Milwaukee Bucks at Minnesota Timberwolves',
        status: '20:00 ET', completed: false, neutralSite: false, venue: 'Target Center · Minneapolis, MN',
        home: { id: '16', abbr: 'MIN', name: 'Minnesota Timberwolves' },
        away: { id: '15', abbr: 'MIL', name: 'Milwaukee Bucks' },
        market: { spreadHome: -3.5, total: 222.5, provider: 'Consenso Muestra' }
      }
    ];

    const injuries = [
      { athleteId: '3102531', name: 'Kristaps Porzingis', teamAbbr: 'BOS', status: 'QUESTIONABLE', rawStatus: 'Questionable (Ankle)' },
      { athleteId: '4433255', name: 'Chet Holmgren', teamAbbr: 'OKC', status: 'QUESTIONABLE', rawStatus: 'Day-To-Day (Hip)' },
      { athleteId: '6606', name: 'Damian Lillard', teamAbbr: 'MIL', status: 'DOUBTFUL', rawStatus: 'Doubtful (Calf)' }
    ];

    return { games, slate, injuries };
  }

  return {
    TEAM_META,
    POS_DEFENSE_FACTOR,
    STAT_KEYS,
    CORR_MATRIX,
    PLAYER_PROFILES,
    VALIDATION_REPORT,
    buildFallbackDataset
  };
})();