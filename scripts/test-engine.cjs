const path = require('path');
global.window = global;
const js = path.resolve(__dirname, '../app/src/main/assets/www/js');
require(path.join(js, 'data.js'));
require(path.join(js, 'trained_profiles.js'));
require(path.join(js, 'trained_teams.js'));
require(path.join(js, 'trained_models.js'));
require(path.join(js, 'trained_validation.js'));
require(path.join(js, 'models.js'));
require(path.join(js, 'services.js'));
require(path.join(js, 'audit.js'));

const profiles = Object.keys(global.CQ_DATA.PLAYER_PROFILES || {});
if (profiles.length < 800) throw new Error(`Perfiles entrenados insuficientes: ${profiles.length}`);
if (!global.CQ_DATA.TRAINED_PLAYER_MODELS?.targets?.points) throw new Error('Falta el modelo Ridge entrenado');
const tests = global.CQ_AUDIT.runAutomatedSuite();
const failed = tests.filter(test => !test.pass);
for (const test of tests) {
  process.stdout.write(`${test.pass ? 'PASS' : 'FAIL'} ${test.name}\n`);
}
if (failed.length) {
  process.stderr.write(`${failed.length} pruebas fallaron.\n`);
  process.exit(1);
}
process.stdout.write(`OK: ${tests.length} pruebas; ${profiles.length} perfiles disponibles.\n`);
